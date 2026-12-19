# Engineering rules

These rules apply to humans and agents. They are design constraints until code exists.

## Contracts and ownership

1. Each business table has exactly one service owner. Migration credentials must not imply runtime superuser access.
2. Validate inputs at HTTP, broker and simulator boundaries. Shared TypeScript types alone do not validate runtime payloads.
3. Contract changes update OpenAPI/events, examples, tests and compatibility policy together. Keep old consumers working during additive changes.
4. All time comparisons use a Clock interface; production uses real UTC time and tests use a controlled clock. No publicly accessible clock override.
5. Pin dependencies and runtime versions in the implementation milestone; commit the lockfile and use frozen installs in containers/CI.

## Durable processing

- Use database constraints as the final concurrency defence, not only prior SELECT checks.
- Use outbox + inbox transactions and stable business keys. Broker delivery tags are not business identities.
- Use broker publisher confirms and manual acknowledgements. Queue durability does not replace a persisted workflow manifest.
- Retries have bounded exponential backoff with jitter, attempt metadata and operator-visible terminal handling. Retry transient failures; quarantine invalid data.
- Never hold a database transaction while rendering a PDF, uploading an object, or calling a vendor.
- Jobs use leases where necessary; progress and expected item identities survive process death. Recover expired claims explicitly.
- Queue depth zero is not proof of completion. Compare manifests, terminal records, projection versions and checksums.
- Large loops use bounded batches/streams; no loading 900,000 images or complete domain objects into API memory.
- Publish revisions atomically. Cache keys include versions; stale caches cannot authorise release or credential validity.

## Security and access

Role permissions: candidate owns their application/card/sheet/result; board admin manages exams; finance manages money exceptions; reviewer resolves assigned sheets; department sees only its selections. Service/simulator credentials are scoped separately. Administration and simulator failure switches are not anonymous public APIs.

Private buckets, signed short-lived file access, upload size/type validation, checksums, password hashing with a maintained library, login throttling, request limits and parameterised ORM queries are baseline. Use synthetic data. Commit no working private keys or production credentials; .env.example contains placeholders only.

## Evidence and scope

Tests must assert domain state, not only HTTP 200. Concurrency tests use independent connections/processes and barriers where needed. Crash tests kill real containers/workers; calling a mock failure callback does not prove crash recovery.

Local plans may track tasks, but public scenario evidence must remain in docs/scenarios.md. If a claimed acceptance condition fails, mark it failing/partial and retain the evidence. Do not present large-scale design estimates as measured throughput.
