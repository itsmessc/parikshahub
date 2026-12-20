# ParikshaHub architecture and technical decisions

## Problem and current state

ParikshaHub must preserve money, seat, sheet and result correctness when components fail, repeat work or receive events out of order. A small provably correct submission takes priority over a broad incomplete platform.

Current state: scenarios 1 and 2 passed locally, including 900,000 synthetic candidates with an actual allocation worker crash and deterministic rerun. Scenarios 4, 7 and 10 also passed the documented reduced-scale live checks: 3,000 cards with restart, resumed/deduplicated scans, and a complete revised-key result on four candidates and two shifts. A bounded warm result lookup smoke is measured; no production or saturation benchmark is claimed. Recruiter email waived deployment; use the local Docker environment.

## Requirements and conflicts

See [requirements](requirements.md) for explicit facts, all ten invariants, derived policies, and unresolved questions. Key conflicts include SMS throughput versus the deadline, accessibility versus unconstrained chronological allocation, publication timing versus incomplete scoring, and silent vendor drops versus delivery guarantees.

Adopted policies are labelled assumptions. Especially important: final publication blocks on unresolved required inputs; selection is an explicitly limited open-merit demo because complete recruitment policy is absent.

## Architecture and decisions

See [architecture diagram and boundaries](architecture.md), [backend](backend.md), [frontend](frontend.md), and [decision records](decisions/README.md). Five data-owning services use RabbitMQ, PostgreSQL transactions/outbox/inbox, private object storage and isolated workers. The first deliverable is the minimum five-scenario path, not every proposed screen.

### How the system fits together

```mermaid
flowchart LR
    Web[React portal] --> Proxy[Nginx gateway]
    Proxy --> Applications[Applications and payment]
    Proxy --> Exams[Exam operations and admit cards]
    Proxy --> Assessment[Sheet ingestion and scoring]
    Proxy --> Results[Results and release]
    Proxy --> Delivery[Delivery service]
    Applications --> Broker[RabbitMQ]
    Exams --> Broker
    Assessment --> Broker
    Broker --> Exams
    Broker --> Results
    Exams --> Store[Private object storage]
    Assessment --> Store
    Applications --> Gateway[Local payment simulator]
    Delivery -. demo endpoints .-> Providers[Local delivery simulators]
```

Each service owns its PostgreSQL data. Durable business effects are not inferred from a browser view or a broker acknowledgement: the database is the source of truth. The gateway and provider shortcuts are local demo facilities, not production connections.

### Decisions and trade-offs

| Decision | Why it matters |
| --- | --- |
| Own state by service; exchange complete, versioned events | No cross-service table writes. Outbox/inbox boundaries make replays and crashes recoverable. |
| Freeze roster before assigning seats | Retry from a stable input, validate capacity/accessibility, and activate only a complete plan. |
| Make document jobs restartable and use private checksum-verified files | A crash between object write and ready metadata can repeat the write without issuing a second logical credential. |
| Separate upload-session ownership, content digest and sheet identity | Safe resume, cross-hub deduplication and quarantine when conflicting bytes target the same sheet. |
| Preserve score revisions and gate reads at the result owner | A corrected key cannot overwrite the prior revision or become visible before release. |
| Prefer measured local evidence over production extrapolation | Large allocation was tested separately; card, ingestion and scoring evidence reports its actual smaller scale. |

## Interfaces, tests and operations

- [OpenAPI](openapi.yaml): planned contract starter; expand alongside each implemented API.
- [Events](events.md): proposed envelope, catalogue, queues, retry and compatibility policy.
- [Scenario matrix](scenarios.md): all 18 scenarios, current status and evidence requirements.
- [Operations](operations.md): failure handling, scaling assumptions and measurements still needed.

## Known limitations

- Foundation/unit checks are not assessment scenario passes. Refer to the scenario matrix; unfinished minimum scenarios are not claimed.
- Simulator image recognition is not production optical mark recognition.
- Provider idempotency/receipt contracts are needed for external duplicate-effect guarantees.
- Single-host demo infrastructure is not highly available.
- Exact simultaneous receipt by all clients is not physically guaranteed; the server enforces a common release boundary.
- Full category/reservation/post-selection policy is unspecified and excluded from the initial demo.
- All planned numerical capacity claims require actual tests.

## AI usage and verification

AI assistance was used to analyse the supplied assessment, draft the design and implement the foundation code and verification tools. The PDF's full extracted text and rendered pages were inspected during analysis. Actual commands and outcomes are recorded in [foundation evidence](foundation.md); assessment scenario results remain in the scenario matrix.

As work proceeds, record which slices used AI, which contracts/algorithms were checked by the candidate, actual test commands/results and remaining risks. Do not replace verification with an assertion that AI output is reliable. The candidate must explain and change submitted implementation live.

### Local submission expectations

No hosted URL is required under the recruiter’s later instructions; the project must start locally. The form accepts one submission and expects the public repository, resume PDF, an accessible walkthrough link of at most three minutes and the candidate's own design answers. No assets, repo, links or form have been published by this work. Check every URL in a private browser, and explain or change the code before submitting. Check the scenario matrix for measured evidence; stretch requirements and unmet gates are not represented as passing.

### Scaled-down scope decisions

- Resumable scanning is illustrated with chunked synthetic PNG/answer envelopes and separate authenticated local hubs, not production OMR or externally distributed presigned uploads. Per-part size/checksum and an exact assembled checksum guard completion; conflicting domain identities do not overwrite.
- For the minimum scoring demo, an authorised board admin freezes a fixture-only roster with explicit presence and pinned sheet revision. Production attendance is not inferred from uploaded files. Work is bounded at 500 candidates per revision; a complete result snapshot crosses the service boundary through the broker instead of a database join. Missing present sheets, a missing shift key, answer length mismatch or zero variance stop scoring.
- The result owner stores immutable revisions and controls publication through the release timestamp. The candidate can see per-question differences and prior marks/rank without seeing another candidate's result.
- Published result lookup targets a prepared PostgreSQL read model; no production Redis hit rate or availability guarantee is claimed.

### Remaining stretch and production limits

The five minimum scenarios have live local evidence at documented scales. The result warm smoke is deliberately limited to four candidates; it does not prove the 2,000,000-read service target or cold-cache/scoring-offline load behaviour. The delivery endpoints are sandbox simulators, not a complete candidate-notification fan-out or department catch-up workflow. The scenario matrix marks strong, extended and outstanding branches unimplemented, including centre cancellation, urgent photo priority, sustained downloads, review backlog, paid objections/refunds, scoring worker crash at scale, delivery reconciliation, offline control, compatibility and rebuilding a destroyed merit model. The synthetic frozen-cohort setup is not a production attendance interface. A rendered browser regression after the final UI build was not verified; HTTP bundle and integrated API tests passed.

## Rubric-to-evidence checklist

| Review item | How to inspect | Scope / remaining work |
| --- | --- | --- |
| Reproducible reviewer start | README Docker-only commands, use a dedicated synthetic Compose project | No host Node/pnpm required; ISO local gateway only. |
| Local demonstrations/auth | README role credentials, scenario 10 journey prints an owned synthetic candidate | Demo-only identities; no candidate data or provider credentials required. |
| Five minimum fault scenarios | Scenario matrix, Docker runner for 1 / 2 / 4 / 7 / 10, foundation fault check | Allocation is 900k on the prior local full test; cards use 3k, scoring uses 4; scope is explicit. |
| Invariant/randomized checks | Docker tests, 250 seeded allocation cases against exhaustive oracle | Checks feasibility, uniqueness, capacity and accessibility on small inputs. |
| Result lookup smoke | Scenario 10; 160 authenticated reads / 8 clients, p50 / p95 / p99 and requests/sec | Pass requires every response to contain the correct released revision. This is a bounded warm test, not a production latency target or saturation ceiling. |
| Architecture/invariants and test evidence | Architecture, decisions, requirements, scenario matrix and operations | Stretch/non-implemented claims are marked; cold/scoring-offline and production load remain unverified. |
| API and event ownership | OpenAPI and event catalogue; see also implementation and tests | Planned endpoints are not presented as supported; workflow tests are the evidence. |
| Submission materials | Reviewer-facing tracked docs and local Git commit history | Candidate must review/explain code, publish the repo, record and verify a <=3 minute walkthrough link, upload the resume and submit the form once. Deployment is waived. |
