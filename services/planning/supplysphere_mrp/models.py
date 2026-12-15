from dataclasses import dataclass, field
from typing import Literal


LotSizingPolicy = Literal["LFL", "FIXED", "MULTIPLE"]
SupplyType = Literal["make", "buy"]


@dataclass(frozen=True)
class Item:
    item_id: str
    description: str
    supply_type: SupplyType
    lead_time_days: int = 0
    safety_stock: float = 0
    lot_sizing: LotSizingPolicy = "LFL"
    fixed_lot_size: float = 0
    order_multiple: float = 0
    minimum_order_qty: float = 0

    def __post_init__(self):
        if not self.item_id.strip():
            raise ValueError("item_id is required")
        if self.supply_type not in ("make", "buy"):
            raise ValueError("supply_type must be make or buy")
        if self.lead_time_days < 0:
            raise ValueError("lead_time_days cannot be negative")
        if self.safety_stock < 0:
            raise ValueError("safety_stock cannot be negative")
        if self.lot_sizing not in ("LFL", "FIXED", "MULTIPLE"):
            raise ValueError("Unsupported lot sizing policy")
        if self.fixed_lot_size < 0 or self.order_multiple < 0:
            raise ValueError("Lot sizing values cannot be negative")
        if self.minimum_order_qty < 0:
            raise ValueError("minimum_order_qty cannot be negative")
        if self.lot_sizing == "FIXED" and self.fixed_lot_size <= 0:
            raise ValueError("FIXED policy requires fixed_lot_size > 0")
        if self.lot_sizing == "MULTIPLE" and self.order_multiple <= 0:
            raise ValueError("MULTIPLE policy requires order_multiple > 0")


@dataclass(frozen=True)
class BOMComponent:
    parent_item_id: str
    component_item_id: str
    quantity_per: float
    scrap_rate: float = 0

    def __post_init__(self):
        if self.quantity_per <= 0:
            raise ValueError("quantity_per must be greater than zero")
        if not 0 <= self.scrap_rate < 1:
            raise ValueError("scrap_rate must be >= 0 and < 1")
        if self.parent_item_id == self.component_item_id:
            raise ValueError("An item cannot directly contain itself")


@dataclass(frozen=True)
class ScheduledReceipt:
    quantity: float
    available_day: int
    reference: str = ""

    def __post_init__(self):
        if self.quantity <= 0:
            raise ValueError("Scheduled receipt quantity must be positive")
        if self.available_day < 0:
            raise ValueError("available_day cannot be negative")


@dataclass(frozen=True)
class InventoryRecord:
    item_id: str
    on_hand: float
    allocated: float = 0
    scheduled_receipts: tuple[ScheduledReceipt, ...] = field(default_factory=tuple)

    def __post_init__(self):
        if self.on_hand < 0 or self.allocated < 0:
            raise ValueError("Inventory quantities cannot be negative")
        if self.allocated > self.on_hand:
            raise ValueError("Allocated inventory cannot exceed on-hand inventory")


@dataclass(frozen=True)
class Demand:
    order_id: str
    item_id: str
    quantity: float
    due_day: int
    priority: int = 0

    def __post_init__(self):
        if not self.order_id.strip():
            raise ValueError("order_id is required")
        if self.quantity <= 0:
            raise ValueError("Demand quantity must be positive")
        if self.due_day < 0:
            raise ValueError("due_day cannot be negative")


@dataclass(frozen=True)
class PlanningInput:
    items: tuple[Item, ...]
    bom: tuple[BOMComponent, ...]
    inventory: tuple[InventoryRecord, ...]
    demands: tuple[Demand, ...]