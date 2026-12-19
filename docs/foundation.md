# Foundation walkthrough

This page explains the first implementation slice. Exam workflows and assessment scenarios remain unimplemented. Verification results below must match actual runs.

## What each piece does

| Piece | Plain explanation | Location |
| --- | --- | --- |
| pnpm workspace | One repository, shared install/lockfile, separately built packages | package.json, pnpm-workspace.yaml |
| Contracts | Agree on the shape of a message before sending it | packages/contracts/src/index.ts |
| Five service owners | Each department has its own records and login credentials | services/ and compose.yaml |
| Bootstrap | Generates machine passwords/keys into private recipient volumes on first start | infra/bootstrap.mjs |
| Migration | Applies recorded database structure changes once | services/*/migrations and src/db/migrate.ts |
| Seed | Adds repeatable synthetic users without duplicating them on restart | services/applications/src/db/seed.ts |
| API | Accepts requests, validates input and checks permissions | services/*/src/api/main.ts |
| Outbox | Saves outgoing work alongside the state change | packages/platform/src/broker.ts |
| Worker | Sends saved events or processes received work independently | services/*/src/workers/main.ts |
| Inbox | Remembers handled event IDs in the same transaction as the effect | services/results/src/workers/consume.ts |
| React page | Shows actual API/database readiness and checks demo login | apps/web/src/main.tsx |
| Fault runner | Sends duplicates, kills a consumer and restarts the broker | tools/foundation-check/src/index.ts |

## Follow one diagnostic request

1. A board-admin logs in; applications signs a short-lived JWT. The private signing key is mounted only there. Other services verify with the public key.
2. POST /api/v1/admin/foundation/probes accepts a UUID probeId. It records the probe, its event and its history in one transaction.
3. Repeating that probeId returns the original eventId. It does not add another event.
4. The applications worker leases an unsent outbox record, publishes it and waits for a broker confirmation. It marks it sent afterward.
5. The results worker validates the schema, inserts its inbox receipt and applies the probe projection in one transaction, then acknowledges the broker message.
6. A repeated broker message finds the inbox receipt and skips the effect.
7. The results API serves the local projection. It never queries the applications database.

If a worker dies after publishing but before recording sent, it may publish again. If a consumer dies after committing but before acknowledging, the broker sends again. Both are expected: inbox/domain uniqueness keeps effects controlled. A database transaction cannot include the broker itself.

## Credentials and local access

Open http://localhost:8080 after successful Compose startup. Demo emails: candidate@demo.local, board-admin@demo.local, finance@demo.local, reviewer@demo.local, department@demo.local. Demo-only password for all: DemoOnly!2026. These accounts contain no real data and must not be reused for a real deployment.

Passwords are scrypt-hashed. Tokens expire after 15 minutes and are not stored in localStorage. The current login screen verifies a token via /me and discards it; persistent navigation/session UX comes with real candidate routes. Login attempts are limited per email/minute in PostgreSQL so multiple API replicas share the counter. Upstream per-IP throttling is still deployment work.

Private service credentials and signing keys are generated once into named volumes. Restart preserves them. There are no host-published database, broker, object-store or Redis ports. Only web is bound to 127.0.0.1:8080. This is a local development environment, not a public deployment.

## Commands

```sh
docker compose up --build --wait --wait-timeout 180
docker compose --profile checks build tests foundation-check
docker compose --profile checks run --rm tests
docker compose --profile checks run --rm foundation-check
docker compose up -d --scale applications-worker=2
docker compose logs --tail 50 applications-worker results-worker
docker compose down
```

Use one applications worker and one results worker for the fault suite; its isolation checks intentionally reject ambiguous replicas. Return scaled workers to one before running that suite. The opt-in checker has Docker socket access so it can kill real containers; it must only be used against the isolated local/CI test project.

Host development, if Node 24.14+ (24.x) and pnpm 11.21.0 are installed: pnpm install --frozen-lockfile, then pnpm build and pnpm check. Building first resolves workspace package exports on a cold install. Container setup does this automatically.

## Scope and limitations

- Five APIs/workers exist; only applications and results currently have diagnostic business-independent work. Other services expose health endpoints and an idle outbox relay. This does not fulfil assessment service/workflow acceptance by itself.
- Redis and S3 storage start as infrastructure; application-level cache, bucket ownership and resumable uploads come later.
- The diagnostic retry queue waits 5 seconds and quarantines after five transient attempts. Full per-job exponential retry policies remain future work.
- Broker disconnect currently exits the worker for container restart; it does not silently acknowledge pending work.
- The outbox lease can cause duplicate publications; inbox transactions address that. Publisher routing is bootstrapped durably before work starts.
- Readiness checks API/database access; workers have a separate heartbeat and the fault suite checks transport behavior.
- Runtime users own only their own database; DML-only runtime roles separate from migration owners are deferred hardening.
- The default environment has no gateway/vendor/scanning/department simulators, scenario runner or load test yet. Do not treat the foundation checker as the assessment scenario runner.

## Verification evidence

Verified locally on 2026-12-18 using Docker Desktop Linux engine 29.8.0, Compose 5.5.1 and the pinned Node 24.14.0 application image. No public deployment or load benchmark is implied. Git commits have not been created, so no commit ID is available; rerun after committing for submission evidence.

| Command / check | Observed outcome |
| --- | --- |
| pnpm check | ESLint, production builds, strict type checks and 3 unit tests passed |
| docker compose up --build --wait --wait-timeout 180 | Started from newly created project volumes; 15 long-running services healthy; bootstrap/assets/migration jobs exited 0 |
| pnpm test:foundation | Real duplicate, malformed-message, worker-kill, broker-restart, authorization and DB-isolation checks passed |
| docker compose --profile checks build tests foundation-check | Both container verification images built |
| docker compose --profile checks run --rm tests | Same lint/build/typecheck/3-test suite passed inside Linux container |
| docker compose --profile checks run --rm foundation-check | Same real-fault suite passed using only the container runtime and opt-in Docker socket |
| Scale applications-worker to 2 with --no-deps --wait, then back to 1 | Both replicas healthy; returned to one replica after check |
| docker compose run --rm --no-deps applications-migrate | Existing migration history and idempotent synthetic seed reran successfully |
| Documentation links / OpenAPI structure / Git ignore | Local links resolve, YAML parses with path parameters, private plans ignored |

The fault suite sends five concurrent requests for one probe, republishes its original event three times, injects an unsupported schema, kills a test consumer after commit while RabbitMQ reports one unacknowledged message, restarts the normal consumer, stops the applications relay, submits a new probe and restarts RabbitMQ. It asserts effectCount=1 and verifies applications credentials cannot connect to the results database. These are foundation checks, not assessment scenarios.

The React bundle is built and served over HTTP; browser interaction/visual automation has not been run. Vite reports ignored dependency-level "use client" directives during this client-only build; the build succeeds. CI is configured but has not been remotely executed. A true fresh Git clone has not been exercised because the repository has no commits yet; the initial empty-volume Compose startup is the evidence currently available.
