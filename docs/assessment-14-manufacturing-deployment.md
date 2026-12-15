# Assessment 14 — Manufacturing Deployment

## Deployment artifacts

- `docker-compose.yml` — development/manufacturing service stack.
- `docker-compose.production.yml` — production-oriented gateway override.
- `deployment/gateway/Dockerfile` — Nginx reverse-proxy image.
- `deployment/gateway/nginx.conf` — frontend, backend and analytics routing.
- `deployment/.env.production.example` — configuration template.
- `deployment/.gitignore` — excludes deployment secrets and certificates.

## Deployment topology

The Nginx gateway listens on container port 80 and is published only on
host loopback port 8080.

Routes:

- `/` → frontend.
- `/api/` → Express backend.
- `/analytics/` → FastAPI analytics service.
- `/gateway-health` → gateway health response.

The backend, frontend and analytics ports are exposed internally through
the Compose network. PostgreSQL and Redis are not published by this
production override.

## Configuration validation

Validate the merged Compose configuration:

`docker compose -f docker-compose.yml -f docker-compose.production.yml config`

Build the gateway:

`docker compose -f docker-compose.yml -f docker-compose.production.yml build gateway`

Start the deployment only after reviewing production secrets, database
credentials, host firewall rules, resource limits and backup procedures:

`docker compose -f docker-compose.yml -f docker-compose.production.yml up -d`

Inspect service status:

`docker compose -f docker-compose.yml -f docker-compose.production.yml ps`

Inspect logs:

`docker compose -f docker-compose.yml -f docker-compose.production.yml logs --tail=100`

## TLS and domain

The gateway binds to localhost. A production host must provide a TLS
terminating reverse proxy or load balancer, valid certificates, DNS,
HTTPS redirects and appropriate security headers.

The supplied Nginx configuration is HTTP inside the Docker network.
It does not itself provision certificates or configure public DNS.

## Secrets

Never commit `.env.production`, private keys, certificates or real
credentials. Use the hosting platform's secret manager. Replace every
placeholder in the example file before deployment.

Use distinct high-entropy JWT secrets. Rotate credentials through a
controlled deployment process.

## Database migrations and backups

Review pending migrations before deployment. Use the restricted
application database role at runtime and a separately controlled
administrative role for migrations.

Example PostgreSQL backup command:

`docker compose exec -T postgres pg_dump -U POSTGRES_USER -d POSTGRES_DB -Fc > supplysphere-backup.dump`

Restore only into a verified target database after confirming the
backup and maintenance window:

`pg_restore --clean --if-exists --no-owner -d TARGET_DATABASE supplysphere-backup.dump`

The backup commands are examples. Confirm actual container database
users, names, permissions and retention policy before use.

## Rollback

1. Record the currently deployed image tags and commit.
2. Keep the previous known-good images available.
3. Stop rollout if readiness or smoke tests fail.
4. Restore the previous application image versions.
5. Do not automatically roll back schema migrations.
6. Restore a database backup only under an approved recovery procedure.

## Current limitations

This assessment produces deployment configuration and validates its
structure. It does not prove a public cloud deployment, DNS ownership,
TLS issuance, production secrets, live backup restoration, monitoring
integration or disaster recovery.

The backend business API still uses in-memory business storage.
PostgreSQL schema verification does not establish API-level durable
persistence. The planning container remains a basic HTTP server rather
than an integrated planning API. Redis is provisioned but no production
worker is established by this assessment.