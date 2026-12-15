# Express API Route Inventory

Generated: 2026-12-15T04:41:16.094Z

Discovered route declarations: **23**

This inventory is generated from route declarations in `backend/src/routes/`.
Paths are module-local declarations, not guaranteed fully mounted URLs.
Review the Express application/router mounting configuration before treating
a module-local path as a complete public URL.

| Method | Module-local path | Source |
|---|---|---|
| GET | `/${path}` | `backend/src/routes/api.js:80` |
| GET | `/${path}/:id` | `backend/src/routes/api.js:86` |
| POST | `/${path}` | `backend/src/routes/api.js:91` |
| GET | `/purchase-orders` | `backend/src/routes/api.js:140` |
| GET | `/purchase-orders/:id` | `backend/src/routes/api.js:145` |
| POST | `/purchase-orders` | `backend/src/routes/api.js:149` |
| POST | `/purchase-orders/:id/submit` | `backend/src/routes/api.js:175` |
| GET | `/goods-receipts` | `backend/src/routes/api.js:188` |
| POST | `/goods-receipts` | `backend/src/routes/api.js:193` |
| GET | `/inventory` | `backend/src/routes/api.js:274` |
| GET | `/inventory/:id` | `backend/src/routes/api.js:289` |
| POST | `/inventory/:id/adjust` | `backend/src/routes/api.js:293` |
| GET | `/work-orders` | `backend/src/routes/api.js:322` |
| POST | `/work-orders` | `backend/src/routes/api.js:327` |
| POST | `/work-orders/:id/status` | `backend/src/routes/api.js:345` |
| GET | `/quality-inspections` | `backend/src/routes/api.js:370` |
| POST | `/quality-inspections` | `backend/src/routes/api.js:375` |
| GET | `/dispatches` | `backend/src/routes/api.js:394` |
| POST | `/dispatches` | `backend/src/routes/api.js:399` |
| POST | `/login` | `backend/src/routes/auth.js:62` |
| POST | `/refresh` | `backend/src/routes/auth.js:188` |
| POST | `/logout` | `backend/src/routes/auth.js:287` |
| GET | `/me` | `backend/src/routes/auth.js:322` |

## Extraction limitations

- Static extraction does not infer request or response schemas.
- Middleware authorization must be checked in the implementation.
- Dynamically constructed routes may not appear in this inventory.
- This file is not an OpenAPI contract for the Express backend.
