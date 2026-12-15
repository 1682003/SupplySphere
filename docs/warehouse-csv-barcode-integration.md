# Warehouse CSV and Barcode Integration

Implemented:
- CSV parsing with quoted fields, commas and escaped quotes.
- Inventory import preview and validation.
- Required field and positive quantity validation.
- Duplicate lot detection within an import.
- Tenant-scoped deterministic barcode identifiers.
- Idempotent import IDs with conflicting-payload rejection.
- Tenant-filtered inventory ledger CSV export.

Verification:
`node --test tests/integrations/warehouse-data.test.cjs`

Limitations:
- Barcode identifiers are printable identifiers, not generated barcode images.
- No physical scanner or QR device integration is included.
- Import idempotency is in-memory and process-local.
- Multi-row import is not a PostgreSQL transaction. A failure during registration
  can leave earlier rows applied. Durable imports require a database transaction.
- This service is not mounted as an HTTP route.