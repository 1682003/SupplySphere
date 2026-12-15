# Assessment 02 — Manufacturing Backend APIs

## Implemented
- Express 5 REST API
- Versioned API routes under /api/v1
- Supplier management
- Purchase order creation and submission
- Goods receipt processing
- Warehouse management
- Inventory lookup and adjustment
- Bills of materials
- Work order creation and status transitions
- Quality inspection records
- Dispatch preparation

## Engineering controls
- Zod request validation
- Request correlation IDs
- Consistent JSON response and error structures
- HTTP status codes for validation and business conflicts
- Pagination metadata
- Health and readiness endpoints
- Graceful server shutdown
- Automated API tests with Node.js test runner and Supertest

## Limitations
Storage currently uses in-memory demo data. Records are not persistent across restarts. PostgreSQL persistence and transactional inventory operations are deferred to Assessment 03.

Authentication, RBAC, tenant isolation, and resource-level authorization are not yet implemented. This API is not production-ready.

## Verification
Execute npm install, npm test, and npm run lint from the backend directory. Record actual results before marking this assessment complete.