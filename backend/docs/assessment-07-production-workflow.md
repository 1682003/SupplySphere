# Assessment 07 - Production Workflow Engine

## Implemented domain capabilities

- Explicit work-order state machine
- Role-based transition authorization
- Optimistic concurrency using work-order versions
- Idempotency-key replay protection
- Tenant-scoped work-order and material access
- Material reservation availability checks
- Pre-validation of all requested materials before reservation
- Cancellation and completion release of unused reservations
- Quality inspection approval and rework handling
- Append-only in-process workflow event history

## Work-order lifecycle

Draft -> Planned -> Materials Reserved -> Released -> In Progress -> Quality Pending -> Completed

Alternative transitions include:

- Planned, Materials Reserved, Released, and In Progress can be blocked where permitted.
- Quality Pending can enter Rework after a failed inspection.
- Rework can return to In Progress.
- Draft, Planned, Materials Reserved, Released, and Blocked can be cancelled where permitted.

## Roles

- production_planner
- warehouse_operator
- production_operator
- quality_inspector
- tenant_admin

## Verification

Run:

    node --test tests/workflows/production-workflow.test.cjs

The tests cover competing work orders, material over-reservation, failed reservation atomicity, role permissions, state transitions, optimistic concurrency, idempotency, tenant isolation, quality approval and event history.

## Persistence limitation

This assessment implements a domain engine with in-memory state. It is not a durable database transaction system and is not mounted as an HTTP endpoint. Production deployment must persist workflow state and events in PostgreSQL and perform material reservation updates inside database transactions with row locking or equivalent concurrency control.