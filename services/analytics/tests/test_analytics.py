from datetime import date

from fastapi.testclient import TestClient

from analytics_service.main import app

client = TestClient(app)


def test_health_and_readiness():
    assert client.get("/health").json()["data"]["status"] == "healthy"
    assert client.get("/ready").json()["data"]["status"] == "ready"


def test_production_summary():
    response = client.post(
        "/api/v1/analytics/production-summary",
        json={
            "as_of_date": "2026-12-15",
            "orders": [
                {
                    "order_id": "WO-1",
                    "status": "in_progress",
                    "planned_quantity": 100,
                    "completed_quantity": 60,
                    "due_date": "2026-12-14"
                },
                {
                    "order_id": "WO-2",
                    "status": "released",
                    "planned_quantity": 50,
                    "completed_quantity": 0,
                    "due_date": "2026-12-20"
                }
            ]
        }
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["planned_quantity"] == 150
    assert data["completed_quantity"] == 60
    assert data["completion_percentage"] == 40
    assert data["overdue_order_count"] == 1
    assert data["overdue_order_ids"] == ["WO-1"]


def test_production_rejects_completed_quantity_above_plan():
    response = client.post(
        "/api/v1/analytics/production-summary",
        json={
            "as_of_date": "2026-12-15",
            "orders": [{
                "order_id": "WO-1",
                "status": "completed",
                "planned_quantity": 10,
                "completed_quantity": 11,
                "due_date": "2026-12-15"
            }]
        }
    )
    assert response.status_code == 422


def test_inventory_risk_accounts_for_reservations():
    response = client.post(
        "/api/v1/analytics/inventory-risk",
        json={
            "items": [
                {
                    "item_id": "RAW-1",
                    "on_hand": 100,
                    "reserved": 80,
                    "reorder_point": 30,
                    "daily_usage": 10,
                    "lead_time_days": 5
                },
                {
                    "item_id": "RAW-2",
                    "on_hand": 0,
                    "reserved": 0,
                    "reorder_point": 20,
                    "daily_usage": 5,
                    "lead_time_days": 4
                }
            ]
        }
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["items"][0]["available_quantity"] == 20
    assert data["items"][0]["risk_level"] == "high"
    assert data["items"][1]["risk_level"] == "critical"


def test_inventory_rejects_over_reservation():
    response = client.post(
        "/api/v1/analytics/inventory-risk",
        json={
            "items": [{
                "item_id": "RAW-1",
                "on_hand": 10,
                "reserved": 11,
                "reorder_point": 2,
                "daily_usage": 1,
                "lead_time_days": 2
            }]
        }
    )
    assert response.status_code == 422


def test_quality_yield():
    response = client.post(
        "/api/v1/analytics/quality-yield",
        json={
            "inspections": [
                {
                    "inspection_id": "QI-1",
                    "inspected_quantity": 100,
                    "passed_quantity": 95,
                    "failed_quantity": 5
                },
                {
                    "inspection_id": "QI-2",
                    "inspected_quantity": 50,
                    "passed_quantity": 45,
                    "failed_quantity": 5
                }
            ]
        }
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["inspected_quantity"] == 150
    assert data["passed_quantity"] == 140
    assert data["failed_quantity"] == 10
    assert data["first_pass_yield_percentage"] == 93.33
    assert data["defect_rate_percentage"] == 6.67


def test_quality_rejects_inconsistent_inspection_totals():
    response = client.post(
        "/api/v1/analytics/quality-yield",
        json={
            "inspections": [{
                "inspection_id": "QI-1",
                "inspected_quantity": 100,
                "passed_quantity": 90,
                "failed_quantity": 5
            }]
        }
    )
    assert response.status_code == 422


def test_supplier_performance():
    response = client.post(
        "/api/v1/analytics/supplier-performance",
        json={
            "deliveries": [
                {
                    "delivery_id": "D-1",
                    "ordered_quantity": 100,
                    "received_quantity": 100,
                    "on_time": True
                },
                {
                    "delivery_id": "D-2",
                    "ordered_quantity": 100,
                    "received_quantity": 80,
                    "on_time": False
                }
            ]
        }
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["fill_rate_percentage"] == 90
    assert data["on_time_delivery_percentage"] == 50
    assert data["short_quantity"] == 20


def test_supplier_overdelivery_does_not_exceed_full_fill_rate():
    response = client.post(
        "/api/v1/analytics/supplier-performance",
        json={
            "deliveries": [{
                "delivery_id": "D-1",
                "ordered_quantity": 100,
                "received_quantity": 120,
                "on_time": True
            }]
        }
    )
    assert response.status_code == 200
    assert response.json()["data"]["fill_rate_percentage"] == 100


def test_capacity_utilization_and_overload():
    response = client.post(
        "/api/v1/analytics/capacity-utilization",
        json={
            "work_centers": [
                {
                    "work_center_id": "WC-1",
                    "available_hours": 100,
                    "scheduled_hours": 80
                },
                {
                    "work_center_id": "WC-2",
                    "available_hours": 50,
                    "scheduled_hours": 60
                }
            ]
        }
    )

    assert response.status_code == 200
    data = response.json()["data"]
    assert data["available_hours"] == 150
    assert data["scheduled_hours"] == 140
    assert data["utilization_percentage"] == 93.33
    assert data["overloaded_hours"] == 10
    assert data["overloaded_work_centers"] == ["WC-2"]


def test_unknown_route_returns_404():
    assert client.get("/api/v1/analytics/not-real").status_code == 404