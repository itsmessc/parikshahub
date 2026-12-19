# Architecture

Status: foundation implemented and locally verified: service/API/worker boundaries, owner databases, broker and diagnostic applications-to-results flow run. Applications, simulated payments and sealed bulk allocation are implemented; other exam workflows and most data tables below remain proposed. See [foundation walkthrough](foundation.md) for exact implemented scope and evidence.

## Design priorities

Correctness under failure, a reproducible minimum submission, then independent scaling. A monorepo shares tooling and contracts, not ownership of business data. Keep the number of moving parts small enough for the candidate to explain.

```mermaid
flowchart TD
  Web[React frontend] --> Edge[Same-origin reverse proxy]
  Edge --> Apps[Applications API]
  Edge --> Ops[Exam operations API]
  Edge --> Assessment[Assessment API]
  Edge --> Results[Results API / read model]
  Edge --> Delivery[Delivery API]
  Apps <--> Broker[RabbitMQ]
  Ops <--> Broker
  Assessment <--> Broker
  Results <--> Broker
  Delivery <--> Broker
  Broker --> Workers[Separately deployed owner-specific workers]
  Workers --> Broker
  Ops --> Objects[Private SeaweedFS buckets]
  Assessment --> Objects
  Apps --> Objects
  Results --> Cache[Redis cache]
  Delivery --> Cache
  Delivery --> Vendors[SMS / WhatsApp / department simulators]
  Apps --> Gateway[Payment simulator]
```

Every service and its workers have an isolated PostgreSQL database. Databases are omitted from the diagram for clarity. Diagram arrows to the broker represent events and jobs, never shared-database access.

## Runtime boundaries

| Owner | APIs and authoritative data | Worker processes |
| --- | --- | --- |
| applications | Login/roles, applications, photo versions, fee waivers, payment/refund ledger | Outbox relay, payment reconciliation, refund execution |
| exam-operations | Centres, sessions, capacities, allocation snapshots, card versions and online validity | Allocation, bulk cards, urgent cards, outbox relay |
| assessment | Upload sessions, manifest, attendance, sheet/review versions, answer keys, objections, raw scores | Ingestion, scoring, review routing, outbox relay |
| results | Cohort runs, normalisation, merit, selection, immutable revisions, publication clock gate, result read model | Result coordination/building, publication activation, projection/replay, outbox relay |
| delivery | Notification intents, channel state, receipts, signed department deliveries | SMS, WhatsApp, department retry, outbox relay |

Each owner has a local inbox, outbox and append-only history. Workers are entrypoints of their owner, not additional data-owning services. API and worker images may share a build but have distinct commands and health checks.

## Repository boundaries

Each service contains src/api, src/domain, src/db, src/events and src/workers, with migrations and tests beside it. Domain functions do not import Express, RabbitMQ or another service's repositories.

packages/contracts holds versioned API/event schemas and types. packages/platform contains only clock, trace context, database/outbox and broker adapters with narrow interfaces. packages/testkit holds generators and test clients. Do not create a universal business-service framework.

The reverse proxy provides TLS termination, route forwarding and static frontend serving. It contains no domain orchestration. Browser access is same-origin. All API handlers validate authentication and authorization themselves.

## Data and integration

- One PostgreSQL server locally, five databases and restricted roles; separate instances are an operational option, not required for the demo.
- Cross-service facts arrive through events and are stored in local projections. Readiness is explicit when a required projection has not caught up.
- Candidate-facing screens call the owning APIs through the proxy; they never join databases.
- Redis is disposable. PostgreSQL and immutable object artifacts remain the source of truth.
- Photos, sheet images, card PDFs and large run artifacts are private objects with versioned keys and digests. Database rows store metadata and references.
- Signed object URLs have short expiry. Card retrieval checks current version; previously issued URLs cannot guarantee instantaneous byte-access revocation, so QR validity is always online and public claims are limited accordingly.
- External payments/refunds and messages go through dedicated adapters and reconciliation, never a database transaction held open over a vendor call.

## Failure and consistency model

Use at-least-once delivery with idempotent effects. State and outbox insertion share one transaction. Publisher confirms gate relay progress; crashes can cause redelivery. Inbox insertion, domain mutation and resulting outbox entries share a consumer transaction.

Events carry aggregate versions. Consumers do not discard all out-of-order messages indiscriminately: snapshot-style facts can reject stale versions; transition-style facts require gap detection/replay or deferred processing. Unknown incompatible schema versions quarantine with an alert.

Use explicit run state machines rather than a new workflow engine. A result run pins roster, key, sheet, policy and statistics inputs. Completion requires expected identities and successful terminal records, not only job counters or queue depth. Timeouts expose failed or stalled steps; restart resumes durable work.

## Read availability and release

Build an immutable result revision and its serving rows before publication. Atomically activate a revision only when it is ready and the configured release time has arrived. Every result-serving path checks the authoritative release gate; staged rows and objects have no public route.

The results API serves its own database/read model while assessment workers and APIs are stopped. Redis caches revision-addressed rows, never a stale publication or revocation authority. Disabling the cache must preserve correctness. Losing the results database can reduce availability; this design does not claim tolerance to every infrastructure outage.

Publication is a server-side access boundary, not a promise that every geographically distributed client receives a byte at the exact same instant. Production clock skew and activation lag must be measured.

## Security and traceability

Applications issues short-lived signed access tokens; APIs verify public keys and local role/ownership rules. Initial browser tokens live in memory, not localStorage; re-login on reload is acceptable for the demo. Machine clients use scoped credentials. No arbitrary browser-supplied candidate ID grants access.

Every request, outbox entry, event, job and vendor intent carries trace/correlation IDs plus causation ID. Use structured logs and a queryable job/run status view. No sensitive fields in logs.

## Deployment

Local Compose is the canonical reproducible environment. Initial public demo can use one Linux host with persistent volumes, TLS, protected simulator controls and separate API/worker containers. It demonstrates failure isolation, not production high availability. Production capacity and cost remain measured/design estimates until evidence exists.
