# Assessment 11 — Manufacturing CI/CD Pipeline

## Workflow

GitHub Actions workflow: `.github/workflows/ci.yml`.

Triggers:
- Push to main
- Pull request targeting main
- Manual workflow dispatch

## Jobs

1. Backend: Node.js 22, npm ci, lint and automated tests.
2. Frontend: Node.js 22, npm ci, ESLint and Next.js production build.
3. Planning: Python 3.12 unit tests and compilation.
4. Analytics: Python 3.12 pytest and compilation.
5. Docker: builds all four service images without publishing them.

## Security

- Repository contents permission is read-only.
- CI JWT secret is synthetic and must never be reused in production.
- No production credentials are embedded.
- No registry publishing or cloud deployment is configured.
- No production database is accessed by CI.

## Database integration limitation

The database-backed authentication integration test is conditional on
bootstrap environment variables. This workflow does not provision and
migrate PostgreSQL or seed a test identity. Therefore, that test is skipped
in GitHub Actions when those variables are absent. A skipped integration
test is not a successful database integration test.

The business API remains in-memory demo storage. Database migrations and
RLS verification are separate from this initial CI workflow.

## Docker limitations

The Docker job builds images only. It does not start the full stack,
validate cross-service runtime connectivity, publish images, or deploy.

The planning container currently runs a basic Python HTTP server rather
than a production planning API. Redis is provisioned in Compose but a
durable background worker is not yet connected.

## CI database correction

The backend CI job provisions an isolated PostgreSQL 16 service container for each workflow run. It applies the repository migrations and creates a synthetic tenant administrator before running the backend suite. The credentials are test-only values scoped to the ephemeral GitHub Actions job; they are not production credentials and are not used by the local database. The database service is discarded with the runner after the job.

The backend test job validates the database-backed login, refresh-token rotation, logout and access-revocation integration test. No external database, real customer data, or production secrets are required.

## PostgreSQL migration failure correction

The first GitHub Actions run exposed an ordering defect: migration 003 enabled tenant isolation but assumed the `supplysphere-demo` tenant already existed. A fresh CI database did not contain that tenant. Migration 003 now creates or reactivates the baseline tenant idempotently before applying row-level security. The migration runner can therefore initialize a fresh database without relying on an undocumented manual seed step.
