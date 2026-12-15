from datetime import date
from pydantic import BaseModel, ConfigDict, Field, model_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ProductionOrder(StrictModel):
    order_id: str = Field(min_length=1, max_length=80)
    status: str = Field(min_length=1, max_length=40)
    planned_quantity: float = Field(ge=0)
    completed_quantity: float = Field(ge=0)
    due_date: date

    @model_validator(mode="after")
    def validate_quantities(self):
        if self.completed_quantity > self.planned_quantity:
            raise ValueError("completed_quantity cannot exceed planned_quantity")
        return self


class ProductionSummaryRequest(StrictModel):
    orders: list[ProductionOrder] = Field(min_length=1, max_length=10000)
    as_of_date: date


class InventoryItem(StrictModel):
    item_id: str = Field(min_length=1, max_length=80)
    on_hand: float = Field(ge=0)
    reserved: float = Field(ge=0)
    reorder_point: float = Field(ge=0)
    daily_usage: float = Field(ge=0)
    lead_time_days: int = Field(ge=0, le=3650)

    @model_validator(mode="after")
    def validate_reservations(self):
        if self.reserved > self.on_hand:
            raise ValueError("reserved cannot exceed on_hand")
        return self


class InventoryRiskRequest(StrictModel):
    items: list[InventoryItem] = Field(min_length=1, max_length=10000)


class QualityInspection(StrictModel):
    inspection_id: str = Field(min_length=1, max_length=80)
    inspected_quantity: float = Field(gt=0)
    passed_quantity: float = Field(ge=0)
    failed_quantity: float = Field(ge=0)

    @model_validator(mode="after")
    def validate_inspection_totals(self):
        if abs(
            self.passed_quantity + self.failed_quantity
            - self.inspected_quantity
        ) > 0.000001:
            raise ValueError(
                "passed_quantity plus failed_quantity must equal inspected_quantity"
            )
        return self


class QualityYieldRequest(StrictModel):
    inspections: list[QualityInspection] = Field(min_length=1, max_length=10000)


class SupplierDelivery(StrictModel):
    delivery_id: str = Field(min_length=1, max_length=80)
    ordered_quantity: float = Field(gt=0)
    received_quantity: float = Field(ge=0)
    on_time: bool


class SupplierPerformanceRequest(StrictModel):
    deliveries: list[SupplierDelivery] = Field(min_length=1, max_length=10000)


class CapacityRecord(StrictModel):
    work_center_id: str = Field(min_length=1, max_length=80)
    available_hours: float = Field(gt=0)
    scheduled_hours: float = Field(ge=0)


class CapacityUtilizationRequest(StrictModel):
    work_centers: list[CapacityRecord] = Field(min_length=1, max_length=10000)