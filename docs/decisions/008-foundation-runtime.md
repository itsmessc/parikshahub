# ADR 008: Executable foundation and available S3 storage

Status: accepted; foundation implemented and locally verified. Supersedes ADR 002's MinIO choice only. See foundation.md for evidence and limitations.

Context: Node 24.14.0 and pnpm 11.21.0 are available locally. Direct pulls of minio/minio:RELEASE.2025-04-22T22-12-26Z failed with repository access denied; the equivalent quay.io image returned 401 Unauthorized. Public cold-clone startup cannot depend on either image.

Decision: use SeaweedFS 3.85 as the single-container local S3-compatible store, configured with generated credentials and no anonymous identity. Keep S3 adapters independent of the implementation. This satisfies the assessment's choice of any local S3-compatible storage. No additional storage service is introduced. API storage integration and owner-scoped bucket credentials will be added with the first file slice; an infrastructure health check does not prove uploads work.

Pin Node 24.14.0, pnpm 11.21.0, TypeScript 5.9.3 and compatible exact direct dependencies, with a frozen lockfile. Allow the esbuild install script explicitly. Five databases and RabbitMQ users have separate credentials generated into recipient-specific named volumes; no generated credentials enter Git. Only applications mounts the JWT private key; other APIs mount its public key. Local synthetic logins have a documented demo-only password.

The first vertical slice is an admin-only diagnostic probe from applications through its outbox to results' inbox/read model. It is not an exam feature or a passing assessment scenario. Worker process death, redelivery, invalid-message quarantine and broker restart are tested on the real Compose environment. No business orchestration enters shared helpers.

Alternatives: building historical MinIO from source adds a large first-start toolchain/build dependency; a random third-party image weakens provenance. SeaweedFS has an upstream public image and documented S3 identity configuration. A pinned older available release is a demo baseline, not a current security certification; revisit version compatibility before public deployment.

Consequences: design docs now use SeaweedFS; assessment workflows still use the S3 API. Runtime DB users are owners of their own database for the foundation's migrations and queries; splitting owner/migrator and DML-only runtime credentials is future hardening, not a claim currently made. No cross-owner connection is allowed. Docker socket access belongs only to the opt-in foundation test container and grants host control; it is not mounted into the platform.

Verification: image pull, Compose startup, migrations, API/worker readiness, login roles, duplicate/crash recovery, blocked cross-database access. Record actual results in docs/foundation.md.

References: [upstream S3 configuration](https://github.com/seaweedfs/seaweedfs/blob/master/docker/compose/s3.json), [RabbitMQ confirms and acknowledgements](https://www.rabbitmq.com/docs/confirms), [Drizzle migrations](https://orm.drizzle.team/docs/migrations), [Node 24 LTS](https://nodejs.org/en/blog/release/v24.11.0).
