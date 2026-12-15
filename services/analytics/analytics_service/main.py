from fastapi import FastAPI
from fastapi.responses import JSONResponse

from . import analytics
from .schemas import (
    ProductionSummaryRequest,
    InventoryRiskRequest,
    QualityYieldRequest,
    SupplierPerformanceRequest,
    CapacityUtilizationRequest
)

app = FastAPI(
    title="SupplySphere Operations Analytics",
    description=(
        "Read-only manufacturing analytics for production, inventory, "
        "quality, supplier performance and work-center capacity. "
        "The service analyzes validated snapshots and does not own "
        "operational records."
    ),
    version="1.0.0"
)


@app.get("/health", tags=["Operations"])
def health():
    return {
        "success": True,
        "data": {
            "status": "healthy",
            "service": "supplysphere-analytics"
        }
    }


@app.get("/ready", tags=["Operations"])
def readiness():
    return {
        "success": True,
        "data": {
            "status": "ready",
            "mode": "stateless-analytics"
        }
    }


@app.post("/api/v1/analytics/production-summary", tags=["Production"])
def production_summary(payload: ProductionSummaryRequest):
    result = analytics.production_summary(
        payload.orders,
        payload.as_of_date
    )
    return {"success": True, "data": result}


@app.post("/api/v1/analytics/inventory-risk", tags=["Inventory"])
def inventory_risk(payload: InventoryRiskRequest):
    result = analytics.inventory_risk(payload.items)
    return {"success": True, "data": result}


@app.post("/api/v1/analytics/quality-yield", tags=["Quality"])
def quality_yield(payload: QualityYieldRequest):
    result = analytics.quality_yield(payload.inspections)
    return {"success": True, "data": result}


@app.post("/api/v1/analytics/supplier-performance", tags=["Procurement"])
def supplier_performance(payload: SupplierPerformanceRequest):
    result = analytics.supplier_performance(payload.deliveries)
    return {"success": True, "data": result}


@app.post("/api/v1/analytics/capacity-utilization", tags=["Production"])
def capacity_utilization(payload: CapacityUtilizationRequest):
    result = analytics.capacity_utilization(payload.work_centers)
    return {"success": True, "data": result}


@app.exception_handler(Exception)
async def unexpected_error_handler(request, exc):
    return JSONResponse(
        status_code=500,
        content={
            "success": False,
            "error": {
                "code": "ANALYTICS_INTERNAL_ERROR",
                "message": "The analytics request could not be completed."
            }
        }
    )