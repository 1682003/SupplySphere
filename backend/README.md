# SupplySphere Backend

Express REST API for manufacturing and supply-chain operations.

Requirements: Node.js 20+ and npm.

Install dependencies with npm install.
Start development server with npm run dev.
Run tests with npm test.
Run syntax checks with npm run lint.

Default API port: 4000.
API base path: /api/v1.

Endpoints include suppliers, purchase orders, goods receipts, warehouses, inventory, bills of materials, work orders, quality inspections and dispatches.

Engineering features:
- Express 5 REST API
- Zod request validation
- Request IDs
- Standardized JSON errors
- Pagination
- Health and readiness endpoints
- Work order state transition validation
- Inventory adjustment validation
- Supertest API tests

Storage limitation:
The current implementation uses in-memory data. Data resets after server restart. PostgreSQL persistence, transaction-backed inventory updates, durable inventory ledger and concurrency protection are deferred to later assessments.

Security limitation:
Authentication, RBAC, tenant isolation and resource-level authorization are not implemented yet. Do not expose this API as a production service.