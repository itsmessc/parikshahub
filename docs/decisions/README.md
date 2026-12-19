# Decision records

These records express project choices, not requirements stated by Algohire. Foundation portions of 001–003, 006–008 are implemented; exam workflow portions remain planned. See [foundation evidence](../foundation.md) and the public scenario matrix rather than interpreting an accepted design as a passing feature.

| Record | Decision |
| --- | --- |
| [001](001-monorepo-and-service-boundaries.md) | One repository, five data owners, separate workers |
| [002](002-storage-and-messaging.md) | PostgreSQL/Drizzle, RabbitMQ, Redis, MinIO |
| [003](003-reliable-processing.md) | Outbox/inbox, stable identities, explicit run state machines |
| [004](004-allocation-policy.md) | Frozen inputs, accessibility policy, complete atomic activation |
| [005](005-scoring-and-publication.md) | Immutable scoring inputs, consistent cohorts, release gate, revisions |
| [006](006-external-effects-and-security.md) | Honest provider guarantees, privacy and credential verification |
| [007](007-frontend-and-testing.md) | Simple frontend, real scenario faults, measured performance |
| [008](008-foundation-runtime.md) | Foundation runtime, generated credentials and SeaweedFS replacing inaccessible MinIO images |
| [009](009-applications-and-payments.md) | Stable fee intent, server-assessed waiver, signed gateway evidence and reconciliation |
| [010](010-allocation-core.md) | Deterministic matching core, feasibility repair and explicit resource assumptions |
| [011](011-live-allocation.md) | Event projection, frozen small snapshots and atomic activation; small live check passed |

| [012](012-sealed-bulk-allocation.md) | Source closure, exact manifests and resumable bulk allocation |

| [013](013-human-readable-interface.md) | Named exam selection and a focused user-facing portal |

Add a new numbered record for a material change; link the superseded decision rather than silently rewriting history. A record must describe context, decision, alternatives, consequences and verification. Small clarifications can amend a record with a dated note.
