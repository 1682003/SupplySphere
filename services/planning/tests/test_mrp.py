import unittest

from supplysphere_mrp import (
    BOMComponent,
    Demand,
    InventoryRecord,
    Item,
    MRPError,
    MRPPlanner,
    PlanningInput,
    ScheduledReceipt,
)


class MRPPlannerTests(unittest.TestCase):
    def setUp(self):
        self.planner = MRPPlanner()

    def make_input(self, items, demands, bom=(), inventory=()):
        return PlanningInput(
            items=tuple(items),
            bom=tuple(bom),
            inventory=tuple(inventory),
            demands=tuple(demands),
        )

    def test_competing_orders_cannot_over_allocate_shared_inventory(self):
        request = self.make_input(
            [Item("RAW", "Raw material", "buy", lead_time_days=2)],
            [
                Demand("WO-1", "RAW", 8, 5, priority=10),
                Demand("WO-2", "RAW", 8, 5, priority=5),
            ],
            inventory=[InventoryRecord("RAW", 10)],
        )

        result = self.planner.plan(request)
        allocated = sum(
            row["quantity"]
            for row in result["allocations"]
            if row["item_id"] == "RAW"
        )
        orders = result["planned_orders"]

        self.assertAlmostEqual(allocated, 10)
        self.assertEqual(len(orders), 1)
        self.assertEqual(orders[0]["source_order_id"], "WO-2")
        self.assertAlmostEqual(orders[0]["net_shortage"], 6)

    def test_existing_reservations_are_not_available(self):
        request = self.make_input(
            [Item("RAW", "Raw material", "buy")],
            [Demand("WO-1", "RAW", 8, 3)],
            inventory=[InventoryRecord("RAW", 10, allocated=7)],
        )

        result = self.planner.plan(request)
        self.assertAlmostEqual(result["allocations"][0]["quantity"], 3)
        self.assertAlmostEqual(result["planned_orders"][0]["net_shortage"], 5)

    def test_multilevel_bom_explosion(self):
        request = self.make_input(
            [
                Item("FG", "Finished good", "make", lead_time_days=3),
                Item("SUB", "Subassembly", "make", lead_time_days=2),
                Item("RAW", "Raw material", "buy", lead_time_days=4),
            ],
            [Demand("WO-1", "FG", 2, 10)],
            bom=[
                BOMComponent("FG", "SUB", 2),
                BOMComponent("SUB", "RAW", 3),
            ],
        )

        result = self.planner.plan(request)
        planned = {row["item_id"]: row for row in result["planned_orders"]}

        self.assertAlmostEqual(planned["FG"]["quantity"], 2)
        self.assertAlmostEqual(planned["SUB"]["quantity"], 4)
        self.assertAlmostEqual(planned["RAW"]["quantity"], 12)
        self.assertEqual(planned["FG"]["release_day"], 7)
        self.assertEqual(planned["SUB"]["release_day"], 5)

    def test_safety_stock_is_added_once_per_item(self):
        request = self.make_input(
            [Item("RAW", "Raw material", "buy", safety_stock=3)],
            [
                Demand("WO-1", "RAW", 4, 5),
                Demand("WO-2", "RAW", 4, 6),
            ],
        )

        result = self.planner.plan(request)
        total = sum(row["quantity"] for row in result["planned_orders"])
        self.assertAlmostEqual(total, 11)
        self.assertEqual(
            sum(row["safety_stock_added"] for row in result["requirements"]),
            3,
        )

    def test_multiple_lot_sizing_rounds_up(self):
        request = self.make_input(
            [
                Item(
                    "RAW", "Raw material", "buy",
                    lot_sizing="MULTIPLE", order_multiple=5,
                )
            ],
            [Demand("WO-1", "RAW", 7, 10)],
        )

        result = self.planner.plan(request)
        self.assertAlmostEqual(result["planned_orders"][0]["quantity"], 10)
        self.assertAlmostEqual(
            result["planned_orders"][0]["surplus_quantity"], 3
        )

    def test_scheduled_receipt_is_only_used_after_available_day(self):
        request = self.make_input(
            [Item("RAW", "Raw material", "buy")],
            [
                Demand("WO-EARLY", "RAW", 5, 2, priority=10),
                Demand("WO-LATE", "RAW", 5, 5, priority=1),
            ],
            inventory=[
                InventoryRecord(
                    "RAW",
                    0,
                    scheduled_receipts=(
                        ScheduledReceipt(5, 4, "PO-100"),
                    ),
                )
            ],
        )

        result = self.planner.plan(request)
        self.assertEqual(len(result["planned_orders"]), 1)
        self.assertEqual(
            result["planned_orders"][0]["source_order_id"], "WO-EARLY"
        )
        self.assertEqual(
            result["allocations"][0]["source_order_id"], "WO-LATE"
        )

    def test_circular_bom_is_rejected(self):
        request = self.make_input(
            [
                Item("A", "Assembly A", "make"),
                Item("B", "Assembly B", "make"),
            ],
            [Demand("WO-1", "A", 1, 5)],
            bom=[
                BOMComponent("A", "B", 1),
                BOMComponent("B", "A", 1),
            ],
        )

        with self.assertRaisesRegex(MRPError, "Circular BOM"):
            self.planner.plan(request)

    def test_unknown_demand_item_is_rejected(self):
        request = self.make_input(
            [Item("RAW", "Raw material", "buy")],
            [Demand("WO-1", "UNKNOWN", 1, 5)],
        )

        with self.assertRaisesRegex(MRPError, "unknown item"):
            self.planner.plan(request)

    def test_late_planned_order_is_reported(self):
        request = self.make_input(
            [Item("RAW", "Raw material", "buy", lead_time_days=8)],
            [Demand("WO-1", "RAW", 5, 3)],
        )

        result = self.planner.plan(request)
        self.assertEqual(result["status"], "completed_with_exceptions")
        self.assertEqual(len(result["late_orders"]), 1)
        self.assertEqual(result["late_orders"][0]["days_late"], 5)

    def test_duplicate_inventory_record_is_rejected(self):
        request = self.make_input(
            [Item("RAW", "Raw material", "buy")],
            [Demand("WO-1", "RAW", 1, 2)],
            inventory=[
                InventoryRecord("RAW", 2),
                InventoryRecord("RAW", 3),
            ],
        )

        with self.assertRaisesRegex(MRPError, "Duplicate inventory"):
            self.planner.plan(request)


if __name__ == "__main__":
    unittest.main()