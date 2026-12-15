from .models import (
    BOMComponent,
    Demand,
    InventoryRecord,
    Item,
    PlanningInput,
    ScheduledReceipt,
)
from .engine import MRPPlanner


def build_sample():
    items = (
        Item("FG-100", "Industrial pump", "make", lead_time_days=3),
        Item("SUB-100", "Pump housing assembly", "make", lead_time_days=2),
        Item("RAW-100", "Steel casting", "buy", lead_time_days=4,
             safety_stock=2, lot_sizing="MULTIPLE", order_multiple=5),
        Item("RAW-200", "Fastener pack", "buy", lead_time_days=1),
    )

    bom = (
        BOMComponent("FG-100", "SUB-100", 1),
        BOMComponent("SUB-100", "RAW-100", 2, scrap_rate=0.05),
        BOMComponent("SUB-100", "RAW-200", 4),
    )

    inventory = (
        InventoryRecord("FG-100", 1),
        InventoryRecord("SUB-100", 0),
        InventoryRecord("RAW-100", 15, allocated=3,
                        scheduled_receipts=(
                            ScheduledReceipt(5, 2, "PO-OPEN-100"),
                        )),
        InventoryRecord("RAW-200", 10),
    )

    demands = (
        Demand("WO-1001", "FG-100", 4, due_day=10, priority=10),
        Demand("WO-1002", "FG-100", 3, due_day=12, priority=5),
    )

    return PlanningInput(items, bom, inventory, demands)


if __name__ == "__main__":
    import json
    result = MRPPlanner().plan(build_sample())
    print(json.dumps(result, indent=2))