# Assessment 08 — Supply Chain Integrations

## Scope

This assessment introduces a sandbox integration domain for:

- ERP systems
- Manufacturing Execution Systems (MES)
- Warehouse Management Systems (WMS)
- Supplier systems

## Implemented capabilities

- Tenant-scoped provider registration.
- Provider adapter contract using an asynchronous `send()` function.
- Outbound event queue.
- Inbound event acceptance with HMAC-SHA256 signature verification.
- Constant-time signature comparison.
- Payload validation and a 1 MB payload limit.
- Inbound and outbound idempotency.
- Idempotency conflict detection.
- Retry scheduling with exponential backoff and a configurable maximum.
- Dead-letter queue after retry exhaustion.
- Manual dead-letter retry.
- Tenant-scoped message retrieval and filtering.
- Integration audit history.
- Processing and health summaries.

## Event examples

Outbound:
- purchase_order.created
- work_order.released
- inventory.adjusted

Inbound:
- goods_receipt.confirmed
- supplier.acknowledgement
- inventory.updated
- production.batch.completed

The current engine validates and transports generic JSON event payloads. It does not yet implement production-specific ERP/MES/WMS field mapping or schema version negotiation.

## Sandbox provider contract

A provider adapter implements:

`send({ messageId, tenantId, eventType, payload, attempt })`

The adapter returns a successful result or throws an error.

The included tests use simulated adapters. No external provider credentials, real supplier endpoints, ERP accounts, or MES/WMS systems are configured.

## Security

- Provider secrets are registered per tenant and provider.
- Inbound signatures are HMAC-SHA256 over the exact JSON serialization of the payload.
- Invalid signatures are rejected.
- Idempotency is scoped by tenant and direction.
- Message and audit queries are tenant-scoped.
- Provider responses and payloads are held in process memory.

Production webhook integrations should additionally use timestamped signatures, replay windows, key rotation, TLS, rate limiting, secret storage, and strict provider-specific schemas.

## Persistence and operational limitations

This assessment is an in-memory domain engine. It is not a durable message broker or persistent integration platform.

It does not provide:
- PostgreSQL-backed message persistence.
- Redis/BullMQ worker execution.
- Cross-process distributed locks.
- Guaranteed exactly-once external delivery.
- Durable dead-letter storage.
- Real ERP, MES, WMS, or supplier connectivity.
- A mounted HTTP webhook or integration API.

Production deployment must persist message and idempotency state, use transactional outbox/inbox patterns, and implement worker leases or equivalent concurrency control.

External delivery is generally at-least-once; downstream consumers must also support idempotency.