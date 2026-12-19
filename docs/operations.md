# Operations

Status: local foundation startup/recovery verified; public deployment and capacity sections remain planned. No public deployment, load measurements or monthly cost has been verified. See [actual foundation evidence](foundation.md).

## Local startup acceptance

docker compose up --build --wait must eventually start proxy/web, five APIs, independently scalable worker commands, PostgreSQL databases, RabbitMQ, Redis, SeaweedFS and all five simulator types. Migrations and idempotent synthetic seeding are container jobs with explicit dependency/readiness ordering. API liveness does not imply database/broker readiness.

The reviewer needs a container runtime with Compose only, not host Node, pnpm, Python or k6. Tests, scenario runner and load generator are container profiles/services. Default data is small; assessment-scale datasets are explicit and their host-resource requirements must be measured/documented.

No fixed container_name on scalable workers. SIGTERM stops taking work, allows a bounded drain, then exits; SIGKILL recovery relies on persisted state and redelivery. Every component can be stopped independently.

## Public demo topology

Proposed initial deployment: one Linux host, TLS reverse proxy, private container network, persistent database/broker/object volumes, off-host backups. Expose only HTTPS; broker/database/object administration remains private. Seed synthetic accounts for candidate, board admin, finance, reviewer and department. Protect destructive simulator controls and keep clock injection test-only.

This is a cost-conscious demo topology, not a production HA claim. Record chosen host/provider, region, resource limits, disk, backup retention and actual monthly estimate after deployment is authorised. No service account credentials enter Git or frontend bundles.

## Scaling and back-pressure

| Workload | Planned scaling | First likely constraint to measure |
| --- | --- | --- |
| Cards | Dedicated bulk and urgent workers; bounded rendering; direct object downloads | CPU per PDF, object writes, network bandwidth |
| Ingestion | Multipart uploads; bounded validators; independent review queue | Uplink, storage, image decoding/memory |
| Scoring | Batch jobs by immutable run; leased tasks and indexed commits | DB write throughput, outbox backlog |
| Result preparation | Background build and atomic revision activation | Statistics/sort memory and DB I/O |
| Result lookup | Indexed own read model, revision-keyed Redis, more API replicas | DB pool, cache misses, proxy/network |
| Notifications | Independent channel workers, shared vendor quota | Vendor limits, receipt latency, channel budget |

Queue drain estimate = backlog / sustained successful completions per second, with retry and arrival rates accounted for. A steady-state queue cannot drain if arrival rate >= completion capacity. Record actual sustained rates before choosing replica counts.

900k notifications/30m requires 500/s. SMS alone at 100/s takes 150 minutes. Choose a preplanned channel mix with sufficient WhatsApp quota and fallback headroom; price and verify that assumption before claiming compliance.

Result average load is about 556 lookups/s. Test higher bursts rather than treating the average as peak. Card downloads average about 5.2/s over 48 hours but release bursts and PDF bytes determine egress needs.

## Correctness and recovery

- Money: unique provider intents/refunds and reconciliation; alert on contradictory observations or old pending transactions.
- Seats: constraints and snapshot activation; never manually patch assignment rows to fix a test.
- Scores: immutable run inputs and manifests; coordinator recovery recreates missing tasks without duplicate outcomes.
- Results: staged immutable revisions; no early access, partial publication or in-place correction.
- Outbox/inbox: monitor lag and failed schema versions; replay is scoped to projection consumers and never repeats vendor effects.
- Broker outage: committed outbox waits; APIs return durable pending states or explicit unavailable responses where progress is impossible.
- Redis outage: result DB fallback; notification workers pause safely if quota authority is lost.
- Object outage: queued work waits/retries; no ready card/sheet state without verified object metadata.
- Revocation authority outage: QR verification returns unavailable, never stale valid.
- Poison message: quarantine, alert and continue unrelated work; retain evidence for operator retry.

## Observability and backup

Structured JSON logs include service, operation, traceId, correlationId, event/job/run IDs and safe error codes. Metrics: queue depth/oldest age, retry/DLQ counts, outbox lag, projection lag, unresolved roster items, run completion, vendor acceptance vs delivery, rate budget, HTTP latency/errors, DB pool waits and object failures.

Alert on capacity violation attempts, conflicting money observations, publication readiness risk, stale pending notifications, invalid credential served, poison images and department retries beyond SLA. Initial status endpoints/logs suffice; add a full telemetry backend only if it materially improves fault demonstrations.

Back up databases, retained event history, immutable input manifests and object files. Document and test a restore. Rebuilding a result projection is not equivalent to restoring lost source history or image bytes.

## Evidence to fill after implementation

| Evidence | Status |
| --- | --- |
| Cold-clone one-command test | Initial empty-volume startup passed; actual fresh Git clone not tested because no commits exist |
| Host/resources and dependency versions | Local Docker Desktop/Linux engine 29.8.0; Node/pnpm/direct dependencies pinned; production host/resources not chosen |
| Full-scale allocation/card/scoring durations | Not measured |
| Result throughput, p95/p99 and saturation point | Not measured |
| Notification mix/quota/cost | Not verified |
| Queue drain after worker restart | Diagnostic recovery verified; assessment-scale drain rate not measured |
| Backup restore | Not run |
| Monthly compute/storage/egress/vendor cost | Not estimated; needs chosen provider and measurements |

## Sealed roster allocation operations

Close only when the exam application window is operationally finished and pending payment intents are reconciled. POST /admin/source-exams/:examId/roster-seal is board-admin-only and irreversible in this implementation. A failed roster remains closed and requires diagnosis; there is no unsafe reopen button. Source GET exposes building/sealed/failed and published counts. Operations GET /admin/exams/:examId/rosters/:rosterId exposes exact manifest readiness.

Run status phases are queued, snapshot, loading, computing, staging, validating, complete; terminal status can also be infeasible/stale/failed. Copied/staged counts are durable batch checkpoints; they are not publication gates. The worker renews a 60-second fence at batch boundaries. After SIGKILL, automatic transport retry may wait two 35-second retry deliveries before reclaim. On repeated processing errors the run becomes failed and the job dead-letters. A fresh request UUID is independent recomputation, not an automatic promise to repair bad inputs. Keep original run evidence.

The full scenario creates 900000 synthetic users/applications and two complete allocation snapshots/plans, plus retained page/event history. Allow disk space and several minutes. It runs one operations worker with a 3 GiB Node heap allowance; Docker environment/resources and actual timings must accompany results. Do not run the broker-restart foundation test concurrently. The local fixture is enabled only by LOCAL_DEMO_CONTROLS=true and requires board-admin authentication. Disable local demo controls before public deployment.

The legacy projection-only allocation interface is enabled only by LOCAL_DEMO_CONTROLS=true on the operations API for compatibility checks. Disable local controls on both applications and operations before public deployment; normal allocation requires a sealed roster.

### Admit card runtime and fault rehearsal

Compose starts the card worker with concurrency 4 and isolated exam-operations storage credentials. Persisted job leases protect retries; restarting a killed worker can legitimately take a lease-expiry interval before work resumes. The controlled scenario-4 rehearsal runs against an isolated local synthetic fixture; it must not target a deployed/non-demo stack. See scenarios.md for commands and evidence.

### Result lookup evidence and extrapolation

The scenario 10 fixture uses four synthetic candidates across two shifts, 150 questions each, a complete v1 key and a v2 correction (three changed answers, one drop). The runner captures a bounded warm smoke test with 8 concurrent clients and 160 authenticated reads. It does not model a release burst, load-test 2 million lookups, measure cache/DB saturation, or prove multi-node throughput. The initial first-hour target implies roughly 556 requests/second averaged across the hour; peak allocation must be measured independently. Add cold-cache and scoring-offline load phases at meaningful active candidate counts before planning production sizing.

### Synthetic internal delivery endpoints

Compose includes stand-alone SMS, WhatsApp and department simulator processes with private volumes. They accept only fixture-prefixed recipients and never contact real providers. Each supports idempotent receipt lookup and synthetic unavailable, delayed response and silent-drop modes. SMS also enforces a fixed-window 100 requests/second limit. These processes are not a claim that production notification fan-out, reconciliation, department catch-up or delivery SLA scenarios are implemented.

To verify behaviour from the running local project network on PowerShell:

    Get-Content -Raw infra/check-delivery-simulators.mjs | docker compose exec -T assessment-api node --input-type=module

Actual results are recorded separately from this command description.

### One-command clean-start evidence

On 2026-12-19 the first isolated fresh-volume start exposed a transient RabbitMQ readiness race (AMQP ECONNREFUSED). The broker setup now waits with a bounded retry only for transient connection failures. A second isolated project, verified to have no containers or volumes before startup, passed `docker compose -p algohire-clean-final up --build --wait --wait-timeout 210` with WEB_PORT=18089. Login returned HTTP 200 and the private SMS, WhatsApp and department checks passed idempotent acceptance and receipt, unavailable, timeout/reconciliation, and silent drop. The isolated project was stopped afterward; existing demo data and the main port were preserved. The browser connection approval did not complete; the final frontend bundle and API/Compose routes were verified without claiming a rendered-browser run.
