from collections import defaultdict
from dataclasses import asdict
from math import ceil, isclose
from typing import Any

from .models import (
    BOMComponent,
    Demand,
    InventoryRecord,
    Item,
    PlanningInput,
    ScheduledReceipt,
)


class MRPError(ValueError):
    pass


class MRPPlanner:
    """
    Deterministic multi-level material requirements planner.

    Inventory is consumed from one shared pool. Existing allocations are
    unavailable, scheduled receipts are available only on/after their date,
    and planned-order surplus becomes supply only on its receipt date.
    """

    def __init__(self, tolerance: float = 1e-9):
        self.tolerance = tolerance

    def plan(self, request: PlanningInput) -> dict[str, Any]:
        items = self._index_items(request.items)
        bom = self._index_bom(request.bom, items)
        inventory = self._index_inventory(request.inventory, items)
        self._validate_demands(request.demands, items)
        self._validate_bom_cycles(items, bom)

        requirements = []
        allocations = []
        planned_orders = []
        late_orders = []
        item_safety_applied = set()
        order_sequence = 0

        queue = [
            {
                "order_id": demand.order_id,
                "item_id": demand.item_id,
                "quantity": float(demand.quantity),
                "due_day": demand.due_day,
                "priority": demand.priority,
                "level": 0,
                "requirement_type": "independent_demand",
            }
            for demand in request.demands
        ]

        queue.sort(
            key=lambda row: (
                row["due_day"],
                -row["priority"],
                row["order_id"],
                row["item_id"],
            )
        )

        while queue:
            requirement = queue.pop(0)
            item_id = requirement["item_id"]
            item = items[item_id]
            gross_quantity = requirement["quantity"]

            safety_added = 0.0
            if item_id not in item_safety_applied:
                safety_added = float(item.safety_stock)
                item_safety_applied.add(item_id)

            required_quantity = gross_quantity + safety_added
            requirement["gross_quantity"] = gross_quantity
            requirement["safety_stock_added"] = safety_added
            requirement["required_quantity"] = required_quantity

            requirements.append(dict(requirement))

            consumed, remaining = self._consume_inventory(
                inventory[item_id],
                required_quantity,
                requirement["due_day"],
                requirement["order_id"],
                item_id,
                allocations,
            )

            if remaining <= self.tolerance:
                continue

            order_sequence += 1
            order_quantity = self._size_lot(item, remaining)
            release_day = max(0, requirement["due_day"] - item.lead_time_days)
            receipt_day = release_day + item.lead_time_days
            is_late = receipt_day > requirement["due_day"]

            planned_order = {
                "planned_order_id": f"MRP-{order_sequence:05d}",
                "source_order_id": requirement["order_id"],
                "item_id": item_id,
                "supply_type": item.supply_type,
                "quantity": order_quantity,
                "net_shortage": remaining,
                "surplus_quantity": max(0.0, order_quantity - remaining),
                "release_day": release_day,
                "receipt_day": receipt_day,
                "required_day": requirement["due_day"],
                "lead_time_days": item.lead_time_days,
                "late": is_late,
                "level": requirement["level"],
            }
            planned_orders.append(planned_order)

            if is_late:
                late_orders.append({
                    "planned_order_id": planned_order["planned_order_id"],
                    "item_id": item_id,
                    "source_order_id": requirement["order_id"],
                    "quantity": remaining,
                    "required_day": requirement["due_day"],
                    "receipt_day": receipt_day,
                    "days_late": receipt_day - requirement["due_day"],
                })

            surplus = order_quantity - remaining
            if surplus > self.tolerance:
                inventory[item_id]["receipts"].append({
                    "quantity": surplus,
                    "available_day": receipt_day,
                    "reference": planned_order["planned_order_id"],
                    "source": "planned_order_surplus",
                })
                inventory[item_id]["receipts"].sort(
                    key=lambda receipt: (
                        receipt["available_day"],
                        receipt["reference"],
                    )
                )

            if item.supply_type == "make":
                for component in bom.get(item_id, []):
                    component_quantity = (
                        order_quantity
                        * component.quantity_per
                        * (1 + component.scrap_rate)
                    )
                    queue.append({
                        "order_id": requirement["order_id"],
                        "item_id": component.component_item_id,
                        "quantity": component_quantity,
                        "due_day": release_day,
                        "priority": requirement["priority"],
                        "level": requirement["level"] + 1,
                        "requirement_type": "dependent_demand",
                        "parent_item_id": item_id,
                        "parent_planned_order_id": planned_order["planned_order_id"],
                    })

        self._validate_allocation_totals(allocations)

        total_planned = sum(order["quantity"] for order in planned_orders)
        total_late = sum(row["quantity"] for row in late_orders)

        return {
            "status": "completed_with_exceptions" if late_orders else "completed",
            "summary": {
                "independent_demands": len(request.demands),
                "requirements_processed": len(requirements),
                "planned_orders": len(planned_orders),
                "planned_order_quantity": round(total_planned, 6),
                "late_order_count": len(late_orders),
                "late_requirement_quantity": round(total_late, 6),
                "inventory_allocations": len(allocations),
            },
            "requirements": requirements,
            "allocations": allocations,
            "planned_orders": planned_orders,
            "late_orders": late_orders,
        }

    def _index_items(self, rows: tuple[Item, ...]) -> dict[str, Item]:
        result = {}
        for item in rows:
            if item.item_id in result:
                raise MRPError(f"Duplicate item: {item.item_id}")
            result[item.item_id] = item
        if not result:
            raise MRPError("At least one item is required")
        return result

    def _index_bom(
        self,
        rows: tuple[BOMComponent, ...],
        items: dict[str, Item],
    ) -> dict[str, list[BOMComponent]]:
        result = defaultdict(list)
        seen = set()

        for component in rows:
            if component.parent_item_id not in items:
                raise MRPError(
                    f"Unknown BOM parent item: {component.parent_item_id}"
                )
            if component.component_item_id not in items:
                raise MRPError(
                    f"Unknown BOM component: {component.component_item_id}"
                )
            if items[component.parent_item_id].supply_type != "make":
                raise MRPError(
                    f"BOM parent must be make item: {component.parent_item_id}"
                )

            key = (component.parent_item_id, component.component_item_id)
            if key in seen:
                raise MRPError(
                    f"Duplicate BOM relationship: {key[0]} -> {key[1]}"
                )
            seen.add(key)
            result[component.parent_item_id].append(component)

        return dict(result)

    def _index_inventory(
        self,
        rows: tuple[InventoryRecord, ...],
        items: dict[str, Item],
    ) -> dict[str, dict[str, Any]]:
        result = {
            item_id: {"on_hand": 0.0, "receipts": []}
            for item_id in items
        }

        seen = set()
        for row in rows:
            if row.item_id not in items:
                raise MRPError(f"Inventory references unknown item: {row.item_id}")
            if row.item_id in seen:
                raise MRPError(f"Duplicate inventory record: {row.item_id}")
            seen.add(row.item_id)

            result[row.item_id]["on_hand"] = float(row.on_hand - row.allocated)
            for receipt in row.scheduled_receipts:
                result[row.item_id]["receipts"].append({
                    "quantity": float(receipt.quantity),
                    "available_day": receipt.available_day,
                    "reference": receipt.reference,
                    "source": "scheduled_receipt",
                })

            result[row.item_id]["receipts"].sort(
                key=lambda entry: (entry["available_day"], entry["reference"])
            )

        return result

    def _validate_demands(
        self,
        demands: tuple[Demand, ...],
        items: dict[str, Item],
    ) -> None:
        for demand in demands:
            if demand.item_id not in items:
                raise MRPError(f"Demand references unknown item: {demand.item_id}")

    def _validate_bom_cycles(
        self,
        items: dict[str, Item],
        bom: dict[str, list[BOMComponent]],
    ) -> None:
        visiting = set()
        visited = set()

        def visit(item_id: str):
            if item_id in visiting:
                raise MRPError(f"Circular BOM detected at item: {item_id}")
            if item_id in visited:
                return

            visiting.add(item_id)
            for component in bom.get(item_id, []):
                visit(component.component_item_id)
            visiting.remove(item_id)
            visited.add(item_id)

        for item_id in items:
            visit(item_id)

    def _consume_inventory(
        self,
        position: dict[str, Any],
        required: float,
        due_day: int,
        source_order_id: str,
        item_id: str,
        allocations: list[dict[str, Any]],
    ) -> tuple[float, float]:
        remaining = float(required)
        consumed = 0.0

        on_hand_used = min(position["on_hand"], remaining)
        if on_hand_used > self.tolerance:
            position["on_hand"] -= on_hand_used
            remaining -= on_hand_used
            consumed += on_hand_used
            allocations.append({
                "source_order_id": source_order_id,
                "item_id": item_id,
                "quantity": round(on_hand_used, 6),
                "source": "available_on_hand",
                "available_day": 0,
            })

        for receipt in position["receipts"]:
            if remaining <= self.tolerance:
                break
            if receipt["quantity"] <= self.tolerance:
                continue
            if receipt["available_day"] > due_day:
                continue

            used = min(receipt["quantity"], remaining)
            receipt["quantity"] -= used
            remaining -= used
            consumed += used
            allocations.append({
                "source_order_id": source_order_id,
                "item_id": item_id,
                "quantity": round(used, 6),
                "source": receipt["source"],
                "reference": receipt["reference"],
                "available_day": receipt["available_day"],
            })

        return consumed, max(0.0, remaining)

    def _size_lot(self, item: Item, shortage: float) -> float:
        quantity = float(shortage)

        if item.lot_sizing == "FIXED":
            quantity = max(
                item.fixed_lot_size,
                ceil(quantity / item.fixed_lot_size) * item.fixed_lot_size,
            )
        elif item.lot_sizing == "MULTIPLE":
            quantity = ceil(quantity / item.order_multiple) * item.order_multiple

        if quantity < item.minimum_order_qty:
            if item.lot_sizing == "MULTIPLE":
                quantity = (
                    ceil(item.minimum_order_qty / item.order_multiple)
                    * item.order_multiple
                )
            else:
                quantity = item.minimum_order_qty

        return round(quantity, 6)

    def _validate_allocation_totals(
        self,
        allocations: list[dict[str, Any]],
    ) -> None:
        totals = defaultdict(float)
        for allocation in allocations:
            if allocation["quantity"] <= 0:
                raise MRPError("Invalid non-positive inventory allocation")
            totals[allocation["item_id"]] += allocation["quantity"]

        for item_id, quantity in totals.items():
            if not isclose(quantity, round(quantity, 6), abs_tol=self.tolerance):
                raise MRPError(f"Allocation precision error for {item_id}")