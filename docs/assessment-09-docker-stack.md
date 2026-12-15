# Assessment 09 — Docker Manufacturing Stack

## Services

| Service | Container | Purpose |
|---|---|---|
| Frontend | supplysphere-stack-frontend | Next.js application |
| Backend | supplysphere-stack-backend | Express REST API |
| PostgreSQL | supplysphere-stack-postgres | Database |
| Redis | supplysphere-stack-redis | Cache and future job infrastructure |
| Planning | supplysphere-stack-planning | Standalone planning engine container |
| Analytics | supplysphere-stack-analytics | FastAPI analytics service |

## Start

1. Copy `.env.docker.example` to `.env`.
2. Replace the database password with a strong local development value.
3. Start the stack:

`docker compose up --build -d`

4. Inspect service status:

`docker compose ps`

5. Inspect logs:

`docker compose logs --tail=100`

6. Stop the stack without deleting persistent volumes:

`docker compose down`

## Local endpoints

- Frontend: http://localhost:53001
- Backend: http://localhost:53000
- PostgreSQL: localhost:55433
- Redis: localhost:56379

Python planning and analytics services are internal to the Compose network.

## Persistence

The stack declares independent named volumes:

- `supplysphere_stack_pgdata`
- `supplysphere_stack_redisdata`

The existing `docker-compose.db.yml` and its database volume are not modified.

## Important implementation boundaries

- The planning assessment is a standalone Python domain engine. Its container currently exposes a basic Python HTTP server; it is not an HTTP planning API.
- Analytics is exposed through FastAPI.
- Redis is provisioned but no worker is started by this assessment.
- Backend database configuration is supplied through environment variables. This Compose file does not automatically apply migrations.
- The Compose development database uses the configured PostgreSQL administrator account for backend connectivity. Production must use a restricted runtime database role with least-privilege grants and tenant RLS.
- The integration and workflow domain engines remain in-memory unless separately connected to durable storage.
- No cloud deployment, TLS termination, production secrets management, backup schedule, or production monitoring is claimed.

## Security

The example environment file is a template, not a production secret.
Do not commit the real root `.env` file.
Bind development ports to loopback.
Use managed secrets, TLS, restricted database credentials, backups, and external monitoring before production deployment.