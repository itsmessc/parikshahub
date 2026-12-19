# ADR 001: One monorepo with five service owners

Status: accepted for planning; unimplemented.

Context: assessment requires independently controlled services/workers with private data ownership, while the user wants a single repository and must understand all submitted code.

Decision: pnpm workspace with applications, exam-operations, assessment, results and delivery service owners, one web app, shared contracts/platform/test helpers, simulators and container tooling. API and worker entrypoints share owner code but deploy separately. Locally use separate databases/roles on one PostgreSQL server.

Alternatives: a single backend would not meet the service architecture requirement. A service for every noun increases operational overhead. Three services are permitted but would mix result serving or delivery with fault-prone processing; five boundaries make those isolation goals explicit.

Consequences: more migrations and event contracts, but clear ownership and failure isolation. No service may import another's domain repositories. No extra service is added without a revised decision.

Verification: independent container stops/scaling; restricted DB credentials; result lookup during assessment shutdown; code/dependency-boundary review.
