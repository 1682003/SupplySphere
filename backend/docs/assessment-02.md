# Assessment 02 — Manufacturing Backend APIs

Implemented Express 5 REST API with versioned routes under /api/v1.

Domains:
- Suppliers
- Purchase orders
- Goods receipts
- Warehouses
- Inventory
- Bills of materials
- Work orders
- Quality inspections
- Dispatches

Engineering:
- Zod input validation
- Request correlation IDs
- Standard JSON success and error responses
- Pagination metadata
- Health and readiness endpoints
- Work order state transition checks
- Inventory adjustment validation
- Automated Supertest tests

Limitations:
Storage is in-memory and not persistent. PostgreSQL persistence and database transactions are deferred to Assessment 03. Authentication, RBAC and tenant isolation are not yet implemented.

Verification must be performed using npm install, npm test and npm run lint from the backend directory. Do not mark the assessment complete unless the commands pass.