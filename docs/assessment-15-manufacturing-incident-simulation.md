# Assessment 15 — Manufacturing Incident Simulation

## Incident

Simulated upstream service availability failure.

## Impact

A dependent health check cannot reach the upstream service while the
service is unavailable. Requests depending on that upstream may fail.

This is an isolated local simulation, not a production outage.

## Detection

The simulator probes an HTTP health endpoint. It verifies:

1. Baseline service returns HTTP 200.
2. The upstream process is stopped.
3. The health probe detects the outage.
4. The upstream service is restarted.
5. The health probe confirms recovery.

## Root cause

The injected failure is an unavailable upstream process. The health
probe correctly identifies connection failure instead of reporting
a healthy state.

## Recovery

Restore the upstream process, verify its health endpoint, and confirm
dependent services can reach it. Inspect application and gateway logs
before declaring the incident resolved.

## Regression coverage

The incident regression tests cover baseline availability, outage
detection, recovery and rejection of unknown health paths.

## Production incident response procedure

1. Record incident start time and affected service.
2. Capture request IDs, service health and relevant logs.
3. Check container state, resource pressure and dependency health.
4. Identify whether failure is application, network, database or broker related.
5. Apply the smallest safe recovery action.
6. Verify readiness and dependent service connectivity.
7. Add a regression test for the confirmed root cause.
8. Document prevention and monitoring improvements.

## Scope limitations

This assessment uses an isolated Node.js HTTP test server. It does not
simulate a real PostgreSQL outage, Redis failure, production traffic,
distributed worker failure or cloud infrastructure incident.

No existing Docker container, database, volume or production resource
is stopped or modified by the simulation.