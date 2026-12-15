# SupplySphere Operations Analytics

Assessment 06 - FastAPI Operations Analytics.

## Responsibilities

This service provides stateless, read-only analytics over validated snapshots.

- Production order completion and overdue-order summary
- Inventory availability, reorder and stockout risk
- Quality first-pass yield and defect rate
- Supplier fill rate and on-time delivery performance
- Work-center capacity utilization and overload detection

The Express backend remains the primary business API. PostgreSQL remains the system of record. This service does not independently persist or mutate operational records.

## Run locally

Create and activate a Python virtual environment, install `requirements.txt`, then run:

    uvicorn analytics_service.main:app --host 0.0.0.0 --port 18020

Health:

    GET /health

Readiness:

    GET /ready

Interactive OpenAPI documentation:

    /docs

## Tests

    python -m pytest -v

## API endpoints

- POST /api/v1/analytics/production-summary
- POST /api/v1/analytics/inventory-risk
- POST /api/v1/analytics/quality-yield
- POST /api/v1/analytics/supplier-performance
- POST /api/v1/analytics/capacity-utilization

## Important calculation notes

Inventory risk uses on-hand minus reserved quantity. A zero-usage item has an undefined days-of-supply value rather than an artificial infinite value.

Supplier fill rate is capped at 100 percent. Over-delivery does not inflate the metric.

Quality yield is calculated from passed quantity divided by inspected quantity. The input schema requires passed plus failed quantity to equal inspected quantity.

Capacity utilization may exceed 100 percent when scheduled hours exceed available hours. Overloaded work centers are reported explicitly.