from collections import Counter


def production_summary(orders, as_of_date):
    planned = sum(order.planned_quantity for order in orders)
    completed = sum(order.completed_quantity for order in orders)
    remaining = planned - completed

    overdue = [
        order for order in orders
        if order.due_date < as_of_date
        and order.completed_quantity < order.planned_quantity
    ]

    status_counts = Counter(order.status for order in orders)

    return {
        "order_count": len(orders),
        "planned_quantity": round(planned, 4),
        "completed_quantity": round(completed, 4),
        "remaining_quantity": round(remaining, 4),
        "completion_percentage": round(
            completed / planned * 100, 2
        ) if planned else 100.0,
        "overdue_order_count": len(overdue),
        "overdue_order_ids": [order.order_id for order in overdue],
        "status_counts": dict(sorted(status_counts.items())),
        "as_of_date": as_of_date.isoformat()
    }


def inventory_risk(items):
    results = []

    for item in items:
        available = item.on_hand - item.reserved
        days_of_supply = (
            round(available / item.daily_usage, 2)
            if item.daily_usage > 0 else None
        )

        below_reorder = available <= item.reorder_point
        stockout_before_replenishment = (
            item.daily_usage > 0
            and days_of_supply < item.lead_time_days
        )

        if available <= 0 and item.daily_usage > 0:
            risk = "critical"
        elif stockout_before_replenishment:
            risk = "high"
        elif below_reorder:
            risk = "medium"
        else:
            risk = "low"

        results.append({
            "item_id": item.item_id,
            "available_quantity": round(available, 4),
            "reorder_point": item.reorder_point,
            "days_of_supply": days_of_supply,
            "lead_time_days": item.lead_time_days,
            "below_reorder_point": below_reorder,
            "stockout_before_replenishment": stockout_before_replenishment,
            "risk_level": risk
        })

    counts = Counter(item["risk_level"] for item in results)

    return {
        "item_count": len(results),
        "risk_counts": {
            level: counts.get(level, 0)
            for level in ("critical", "high", "medium", "low")
        },
        "items": results
    }


def quality_yield(inspections):
    inspected = sum(item.inspected_quantity for item in inspections)
    passed = sum(item.passed_quantity for item in inspections)
    failed = sum(item.failed_quantity for item in inspections)

    return {
        "inspection_count": len(inspections),
        "inspected_quantity": round(inspected, 4),
        "passed_quantity": round(passed, 4),
        "failed_quantity": round(failed, 4),
        "first_pass_yield_percentage": round(
            passed / inspected * 100, 2
        ) if inspected else 0.0,
        "defect_rate_percentage": round(
            failed / inspected * 100, 2
        ) if inspected else 0.0
    }


def supplier_performance(deliveries):
    ordered = sum(item.ordered_quantity for item in deliveries)
    received = sum(item.received_quantity for item in deliveries)
    on_time_count = sum(1 for item in deliveries if item.on_time)

    return {
        "delivery_count": len(deliveries),
        "ordered_quantity": round(ordered, 4),
        "received_quantity": round(received, 4),
        "short_quantity": round(max(ordered - received, 0), 4),
        "fill_rate_percentage": round(
            min(received / ordered * 100, 100), 2
        ) if ordered else 0.0,
        "on_time_delivery_percentage": round(
            on_time_count / len(deliveries) * 100, 2
        ) if deliveries else 0.0
    }


def capacity_utilization(work_centers):
    available = sum(item.available_hours for item in work_centers)
    scheduled = sum(item.scheduled_hours for item in work_centers)

    overloaded = [
        item.work_center_id for item in work_centers
        if item.scheduled_hours > item.available_hours
    ]

    overloaded_hours = sum(
        max(item.scheduled_hours - item.available_hours, 0)
        for item in work_centers
    )

    unused_hours = sum(
        max(item.available_hours - item.scheduled_hours, 0)
        for item in work_centers
    )

    return {
        "work_center_count": len(work_centers),
        "available_hours": round(available, 4),
        "scheduled_hours": round(scheduled, 4),
        "unused_hours": round(unused_hours, 4),
        "overloaded_hours": round(overloaded_hours, 4),
        "utilization_percentage": round(
            scheduled / available * 100, 2
        ) if available else 0.0,
        "overloaded_work_centers": overloaded
    }