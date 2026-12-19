# ADR 003: At-least-once messages, idempotent effects

Status: accepted for planning; unimplemented.

Context: messages repeat, arrive late, reorder, and race process crashes. State and announced events cannot disagree.

Decision: transactionally store state + outbox; publish with confirms; consumers atomically write inbox + domain transition + outgoing outbox, then acknowledge. Enforce stable business uniqueness independently of event IDs. Workflow manifests and leased tasks make run recovery explicit. Retain append-only owner history and immutable versioned inputs for audit/replay.

Alternatives: publishing after commit can lose events; publishing before commit can announce nonexistent state. A distributed transaction across broker/database/vendors is unsuitable. Pure full-domain event sourcing is unnecessary complexity for the minimum submission.

Consequences: duplicate transport is expected; exactly-once business outcomes need correct keys and provider support. Inbox/history storage and replay policy require management. Unsupported event shapes quarantine rather than disappearing.

Verification: crash before/after commit and publication/ack; redeliver messages; retry task creation; rebuild projections without triggering money/messages again.
