# ParikshaHub

A recruitment-exam platform designed to keep payments, seats, answer sheets and results correct through retries and failures.

**Current status: foundation, applications, simulated payments and seat allocation implemented.** Scenario 1 passes locally through the containerised scenario runner: timeout, concurrent retries and duplicate/hour-late callbacks leave one charge and one ledger entry. The browser journey is verified. Scenario 2 also passes locally with 900,000 candidates, actual worker crash recovery and independent recomputation. Cards, scoring, other simulators and public deployment remain future work. See [payment walkthrough](docs/payments.md) and [scenario matrix](docs/scenarios.md).

## Scope

Seat allocation includes deterministic constrained matching, source-owned roster closure, exact paginated manifest receipt, resumable database snapshots/staging, atomic activation, and protected admin/candidate screens. Both reduced and 900,000-candidate live checks pass. See the local [allocation walkthrough](docs/allocation.md). Run `pnpm allocation:check --profile small --seed 42` for the algorithm demonstration.

First target: assessment scenarios **1, 2, 4, 7 and 10**, with an authenticated candidate journey from application to published result. Secure the minimum acceptance level before expanding to Strong. A plain, usable frontend is sufficient.

## Stack

- Frontend: React, Vite, TypeScript, React Router, TanStack Query.
- Backend: Node.js, Express, TypeScript, Zod validation.
- Persistence: PostgreSQL and Drizzle migrations; one database and credentials per service owner.
- Messaging: RabbitMQ durable queues and versioned events; transactional outbox/inbox.
- Cache and rate limiting: Redis. Files: SeaweedFS with S3-compatible APIs.
- Repository and runtime: pnpm workspaces, Docker Compose.
- Verification: Vitest, fast-check, Playwright, k6, seeded end-to-end scenario runner.

Node 24.14.0, pnpm 11.21.0 and exact direct dependencies are pinned; pnpm-lock.yaml is committed with the source when changes are committed. Playwright, fast-check and k6 remain planned for the workflow milestones that need them. SeaweedFS replaces unavailable MinIO images under [ADR 008](docs/decisions/008-foundation-runtime.md).

## Repository map

```text
apps/web/                     planned React frontend
services/applications/        applications, identity and money
services/exam-operations/     centres, allocation and admit cards
services/assessment/          sheets, attendance, keys, objections and scoring
services/results/             normalisation, ranking, publication and read model
services/delivery/            candidate and department delivery
packages/contracts/          API/event schemas and generated types
packages/platform/           small infrastructure helpers
packages/testkit/            deterministic fixtures and failure tools
simulators/                  payment, SMS, WhatsApp, scanning hub, department
tools/scenario-runner/       planned black-box failure verification
tools/load/                  planned k6 scripts
infra/                       planned containers and routing
docs/                        public design, decisions and evidence
.local-planning/              ignored local roadmap and progress tracker
```

Service, web, contracts, platform and foundation-check source directories now exist. The payment gateway simulator and scenario-1 runner now exist. Other simulators, testkit and load tooling remain planned.

## Running and verifying

Start the local foundation and open [localhost:8080](http://localhost:8080):

```sh
docker compose up --build --wait --wait-timeout 180
docker compose --profile checks build tests foundation-check
docker compose --profile checks run --rm tests
docker compose --profile checks run --rm foundation-check
docker compose --profile checks run --rm scenario-runner --scenario 1 --seed 42
docker compose --profile checks run --rm --entrypoint pnpm scenario-runner allocation:live-check

docker compose --profile checks run --rm scenario-runner --scenario 2 --profile small --seed 42

docker compose --profile checks run --rm scenario-runner --scenario 2 --profile assessment --seed 42
docker compose up -d --scale applications-worker=2
docker compose down
```

The checker requires one applications worker and one results worker; restore replicas to one before running it. It uses an opt-in Docker socket mount to kill real local containers. Normal platform containers do not have Docker access. Scenarios 1 and 2 are supported by the seeded scenario runner. Scenario 2 assessment profile creates 900,000 synthetic source waiver applications, kills the actual allocation worker during partial staging, audits persisted seats and independently recomputes the same frozen input. Allow several minutes and disk space. Do not run this concurrently with broker-restart foundation checks. Other scenarios and load testing are not implemented. The foundation checker remains a separate transport/failure suite.

Startup includes generated credentials, owner migrations, synthetic demo users, APIs/workers, stores, broker and the web page. Only a container runtime with Compose is required. Data persists in named volumes after docker compose down. See [foundation walkthrough](docs/foundation.md) and [operations](docs/operations.md).

Host checks, after installing pinned Node/pnpm: pnpm install --frozen-lockfile, then pnpm check. No host toolchain is required for the container commands.

## Demo and submission

| Item | Status |
| --- | --- |
| Public deployment | Not deployed |
| Candidate, board admin, finance, reviewer, department demo accounts | Seeded by startup; credentials below |
| Walkthrough video, maximum 3 minutes | Not recorded |
| Automated scenario evidence | Scenarios 1 and 2 pass locally; [coverage matrix](docs/scenarios.md) |

Use synthetic data only. Before submission, replace this status section with verified URLs, safe demo credentials and working commands. Check access in a private browser window.

Local demo emails: candidate@demo.local, board-admin@demo.local, finance@demo.local, reviewer@demo.local, department@demo.local. Password: **DemoOnly!2026**. These are synthetic local accounts, not production credentials. Candidate login opens the application form and simulated fee-status screen. The board admin can open /admin/allocation; candidates can open /candidate/seat. The portal provides named examination selection, readable seat summaries and role-specific navigation; system diagnostics are at /system for administrators. Other role screens are future work. Refreshing the page requires re-login because tokens stay in memory.

## Architecture and reviewers

The authored documents below are tracked and included in a clean clone. Private inputs, scratch notes and generated artifacts are excluded.

- [Requirements and unresolved policies](docs/requirements.md)
- [Foundation walkthrough and actual verification](docs/foundation.md)
- [Applications and payment walkthrough](docs/payments.md)
- [Architecture and repository boundaries](docs/architecture.md)
- [Backend workflows and data rules](docs/backend.md)
- [Frontend routes and behavior](docs/frontend.md)
- [Engineering rules](docs/engineering-rules.md)
- [Scenario coverage and verification](docs/scenarios.md)
- [Architecture and technical decisions](docs/solution.md) (main design document)
- [OpenAPI contract](docs/openapi.yaml)
- [Event and queue catalogue](docs/events.md)
- [Operations and deployment](docs/operations.md)
- [Decision records](docs/decisions/README.md)

AI agents must follow [AGENTS.md](AGENTS.md). Local working plans are intentionally ignored by Git; public requirements, decisions and evidence belong in docs/.

The local payment simulator stores its own records and exposes failure controls only on the private container network. LOCAL_DEMO_CONTROLS=true enables board-admin-only synthetic test-user creation locally; disable this flag before public deployment. No real money is taken.

The legacy projection-only allocation interface is enabled only by LOCAL_DEMO_CONTROLS=true on the operations API for compatibility checks. Disable local controls on both applications and operations before public deployment; normal allocation requires a sealed roster.

### Docker-only reviewer workflow

Run from the checkout with Docker Compose v2. Host Node or pnpm is not required. Start with a dedicated synthetic project, especially for the fault checks. Set WEB_PORT to a different port if 8080 is taken.

    docker compose up --build --wait --wait-timeout 210
    docker compose --profile checks build tests scenario-runner
    docker compose --profile checks run --rm tests
    docker compose --profile checks run --rm foundation-check
    docker compose --profile checks run --rm scenario-runner --scenario 1 --seed 42
    docker compose --profile checks run --rm scenario-runner --scenario 2 --profile small --seed 42
    docker compose --profile checks run --rm scenario-runner --scenario 4 --exam-id <exam-id-from-scenario-2>
    docker compose --profile checks run --rm scenario-runner --scenario 7
    docker compose --profile checks run --rm scenario-runner --scenario 10 --journey

Copy the examId printed by scenario 2 into scenario 4. Use a fresh exam for each card run. Fault runners mount the local Docker socket and deliberately stop or kill only predictable workers in their matching Compose project. Use these commands only for an isolated local demo that you control. A Docker socket grants broad daemon access; do not run the checks on shared or production hosts.

Scenario 10 prints the walkthrough candidate login and runs 160 authenticated warm result lookups with eight concurrent clients. This is the bounded result-lookup smoke, not a production-capacity threshold. See the scenario matrix for measured scales and limitations.

For a custom Compose project, insert the same -p <project-name> before every subcommand. The web gateway is at http://localhost:8080 unless overridden using WEB_PORT. Admin: Allocation, Admit cards, Results and System health. Candidate: Application, My seat, Admit card and My result.

For the optional scoring-offline smoke, run scenario 10 with `--scoring-offline` only in an isolated project named `algohire-review-*`. It stops that project's assessment API and worker, verifies result reads still return the released revision, and starts them again. It does not exercise a cold cache or the production traffic target.
