# Manufacturing Execution and Batch Traceability

## Implemented
- Tenant-scoped stock lots and work orders.
- BOM material reservation with pre-validation before mutation.
- Competing order over-allocation prevention within one engine instance.
- Material consumption and append-only in-memory ledger events.
- Finished production batch creation with source material lot references.
- Quality hold, pass and reject decisions.
- Finished goods become dispatchable only after quality release.
- Partial dispatch and remaining batch quantity.
- Work-order optimistic version checks and idempotency keys.
- Tenant-scoped batch and ledger reads.

## Verification
Run from backend:
`node --test tests/manufacturing/manufacturing-execution.test.cjs`

## Important limitations
This is an in-memory domain engine and is not mounted as an Express API.
It does not provide durable stock ledger persistence or cross-process locking.
JavaScript execution serializes synchronous mutations only within this process.
Production use requires PostgreSQL transactions, row-level locks or atomic
conditional updates, unique idempotency constraints, durable batch records,
and transactionally consistent stock ledger writes.

The engine is a domain implementation and regression-test artifact,
not a claim of production-grade distributed inventory control.