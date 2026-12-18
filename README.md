# ParikshaHub

A recruitment-exam platform designed to keep payments, seats, answer sheets and results correct through retries and failures.

**Current status: local foundation implemented and verified.** Five service/API/worker skeletons, isolated databases, demo authentication, a React status page and diagnostic event transport run locally. Duplicate delivery, a real worker kill, broker restart and database isolation checks pass, including the container-only checker. Exam workflows, assessment scenarios, simulators, load testing and public deployment are not implemented. See [foundation scope and verification](docs/foundation.md).

## Scope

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

Service, web, contracts, platform and foundation-check source directories now exist. Simulators, testkit, scenario runner and load tooling remain planned.

## Running and verifying

Start the local foundation and open [localhost:8080](http://localhost:8080):

```sh
docker compose up --build --wait --wait-timeout 180
docker compose --profile checks build tests foundation-check
docker compose --profile checks run --rm tests
docker compose --profile checks run --rm foundation-check
docker compose up -d --scale applications-worker=2
docker compose down
```

The checker requires one applications worker and one results worker; restore replicas to one before running it. It uses an opt-in Docker socket mount to kill real local containers. Normal platform containers do not have Docker access. The foundation has no assessment scenario runner/load commands yet; do not substitute this checker for those deliverables.

Startup includes generated credentials, owner migrations, synthetic demo users, APIs/workers, stores, broker and the web page. Only a container runtime with Compose is required. Data persists in named volumes after docker compose down. See [foundation walkthrough](docs/foundation.md) and [operations](docs/operations.md).

Host checks, after installing pinned Node/pnpm: pnpm install --frozen-lockfile, then pnpm check. No host toolchain is required for the container commands.

## Demo and submission

| Item | Status |
| --- | --- |
| Public deployment | Not deployed |
| Candidate, board admin, finance, reviewer, department demo accounts | Seeded by startup; credentials below |
| Walkthrough video, maximum 3 minutes | Not recorded |
| Automated scenario evidence | None; [coverage matrix](docs/scenarios.md) |

Use synthetic data only. Before submission, replace this status section with verified URLs, safe demo credentials and working commands. Check access in a private browser window.

Local demo emails: candidate@demo.local, board-admin@demo.local, finance@demo.local, reviewer@demo.local, department@demo.local. Password: **DemoOnly!2026**. These are synthetic local accounts, not production credentials. The current login page only verifies login; role-specific exam screens are future work.

## Documentation

The docs/ directory is temporarily Git-ignored by request. The links below work in the local workspace; these documents are not included in this commit.

- [Requirements and unresolved policies](docs/requirements.md)
- [Foundation walkthrough and actual verification](docs/foundation.md)
- [Architecture and repository boundaries](docs/architecture.md)
- [Backend workflows and data rules](docs/backend.md)
- [Frontend routes and behavior](docs/frontend.md)
- [Engineering rules](docs/engineering-rules.md)
- [Scenario coverage and verification](docs/scenarios.md)
- [Solution document](docs/solution.md)
- [OpenAPI contract](docs/openapi.yaml)
- [Event and queue catalogue](docs/events.md)
- [Operations and deployment](docs/operations.md)
- [Decision records](docs/decisions/README.md)

AI agents must follow [AGENTS.md](AGENTS.md). Local working plans are intentionally ignored by Git; public requirements, decisions and evidence belong in docs/.
