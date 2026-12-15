# Contributing to SupplySphere

## Project scope

SupplySphere is the procurement, warehouse, production planning and quality
management platform. Keep its implementation, documentation and evidence
separate from other Orion LMS projects.

## Development principles

- Use synthetic data only.
- Never commit credentials, tokens, private keys or local environment files.
- Disclose mocked integrations and in-memory implementations.
- Preserve tenant isolation and resource-level authorization.
- Validate input at API boundaries.
- Keep inventory ledger operations auditable.
- Prevent competing production orders from over-allocating shared materials.
- Add regression tests for every corrected defect.

## Branch naming

Use descriptive branch names:

- `feature/<area>-<description>`
- `fix/<area>-<description>`
- `test/<area>-<description>`
- `docs/<description>`
- `assessment/<number>-<description>`
- `hotfix/<description>`

## Commit conventions

Use conventional commit prefixes:

- `feat:` new functionality
- `fix:` defect correction
- `test:` tests and regression coverage
- `docs:` documentation
- `refactor:` behavior-preserving restructuring
- `build:` build and dependency configuration
- `ci:` continuous integration
- `security:` security improvements

Example:

`feat(inventory): prevent duplicate material reservations`

## Pull request requirements

1. Describe the business problem and implementation.
2. Identify affected services and assessments.
3. Include automated test results.
4. Document migrations and configuration changes.
5. Disclose mocks, stubs and in-memory behavior.
6. Include screenshots or evidence for user-facing changes.
7. Identify security, tenant isolation and data integrity implications.
8. Never include secrets in code, logs or screenshots.

## Testing expectations

Run the relevant frontend, backend and Python test suites.

Database changes must include migration and verification evidence.
Concurrency-sensitive inventory changes must include regression tests.

Do not claim a test passed unless its command completed successfully.

## Review

Changes affecting authentication, authorization, tenant isolation, migrations,
inventory reservations or production workflows require careful security and
data-integrity review.