# ADR 002: Persistence and messaging baseline

Status: accepted for planning; unimplemented.

Context: required PostgreSQL and Redis, durable asynchronous work, local S3 storage, and one-command container setup.

Decision: Drizzle for explicit typed SQL and migrations; RabbitMQ for durable routing, work queues, publisher confirms and acknowledgements; Redis for disposable caches and shared rate quotas; MinIO for private versioned artifacts. One broker technology handles events and jobs initially.

Alternatives: Prisma is valid but Drizzle keeps concurrency and bulk SQL visible. Kafka introduces a separate work-dispatch pattern and more operational concepts for this scope. BullMQ alone would require demonstrating the required event broker semantics on Redis; a second queue system would duplicate operational work. A dedicated workflow engine is deferred.

Consequences: RabbitMQ is not the long-term audit store. Single-host durable classic queues survive process restart but not host/disk loss. Redis failure must not corrupt domain state. Object writes require reconciliation across the DB boundary.

Verification: restart broker/Redis/object store during work; verify durable backlog, DB fallback or safe pause; check database constraints/migrations from an empty environment.
