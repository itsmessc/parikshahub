# Events and queues

Status: foundation and application/payment events below are implemented. Other exam events remain planned. Schemas in packages/contracts validate the implemented producer/consumer boundaries; future catalogue entries are not evidence of working features.

## Implemented application/payment events

application.submitted, application.eligibility-changed, payment.requested and payment.confirmed are v1 contracts in packages/contracts/src/application-events.ts. Producers validate before transactionally inserting history/outbox. The applications.payments.v1 consumer validates payment.requested, commits inbox plus a reconciliation task, then acknowledges. Payment confirmation has one unique ledger effect and one confirmation event. Operations events are durably queued in exam-operations.events.v1; the operations consumer is a later milestone.

applications.work.v1 is the owner-scoped direct retry/dead exchange: route payments -> applications.payments.v1; retry -> applications.payments.v1.retry (5s TTL -> payments); dead -> applications.payments.v1.dead. results.work.v1 binds retry to the existing results retry queue. These avoid granting broad default-exchange publishing permissions. Reconciliation tasks use persisted leases and capped backoff; uncertain money obligations remain pending rather than being discarded at a transport retry budget.

## Implemented foundation event

foundation.probe-requested v1: applications -> results.foundation.v1. The strict Zod envelope includes aggregateType=foundation-probe, UUID aggregate/event/trace/correlation/causation IDs, aggregateVersion=1, producer=applications, UTC occurredAt and payload { probeId: UUID }. See packages/contracts/src/index.ts. Its consumer commits inbox + projection + retained history before acknowledging. Broker startup definitions declare its binding and dead/retry queues before producers run. The diagnostic retry queue uses 5-second delay and five retries; malformed schemas go directly to the dead queue. Full exam backoff policy below is still planned.

## Common envelope

```json
{
  "eventId": "uuid",
  "type": "assessment.answer-key-finalised",
  "schemaVersion": 1,
  "aggregateType": "answer-key",
  "aggregateId": "opaque-id",
  "aggregateVersion": 2,
  "occurredAt": "2026-12-05T10:00:00Z",
  "traceId": "trace-id",
  "correlationId": "workflow-id",
  "causationId": "parent-event-or-request-id",
  "producer": "assessment",
  "payload": {}
}
```

eventId remains unchanged across retries; a business retry is not a new event. Payloads contain IDs and necessary facts, not images, tokens or entire applicant profiles. Internal personally identifying facts are minimised and never exposed on public diagnostics.

## Event catalogue

All version 1 initially. Required payload facts below supplement the common envelope. Use separate named notification intents rather than relying on every consumer to reconstruct policy.

| Type | Producer -> consumers | Payload facts |
| --- | --- | --- |
| application.submitted | applications -> operations, assessment | examId, candidateId, appliedAt, preferences, needs, eligibilityVersion |
| application.eligibility-changed | applications -> operations, assessment | examId, candidateId, eligible, reason, version |
| application.photo-change-requested | applications -> operations | changeId, candidateId, requestedPhotoVersion |
| admit-card.photo-change-authorised | operations -> applications | changeId, candidateId, requestedPhotoVersion, revokedCredentialVersion |
| application.photo-changed | applications -> operations | candidateId, photoVersion, private object reference/digest |
| payment.confirmed | applications -> assessment/operations as needed | paymentId, purpose, referenceId, amountPaise, currency |
| objection.refund-completed | applications -> assessment | objectionId, refundId, amountPaise |
| allocation.committed | operations -> assessment, delivery | examId, runId, manifest reference/digest, inputVersion |
| allocation.candidate-assigned | operations -> assessment | candidateId, sessionId, assignmentVersion, rosterVersion |
| admit-card.ready | operations -> delivery | candidateId, cardVersion, assignmentVersion, notificationPurpose |
| attendance.finalised | assessment -> results | candidateId, sessionId, attendanceVersion, disposition |
| sheet.resolved | assessment -> results | sheetId, candidateId, revision, imageDigest, disposition |
| answer-key.finalised | assessment -> results | examId, sessionId, keyVersion, policyVersion, expectedRunId |
| objection.upheld | assessment -> applications | objectionId, paymentId, amountPaise, decisionVersion |
| score.computed | assessment -> results | candidateId, sheetRevision, keyVersion, policyVersion, rawQuarterUnits, wrongCount, provenanceRef |
| scoring.run-completed | assessment -> results | runId, rosterVersion, keyVersionSet, expectedCount, terminalCount, manifestDigest |
| result.revision-prepared | results -> audit consumers | examId, revision, inputDigest, readyCount |
| result.published | results -> delivery | examId, revision, predecessor, releaseAt, reason, candidate manifest reference |
| selection.changed | results -> delivery | departmentId, revision, predecessor, changes reference/digest |
| notification.requested | owner -> delivery | intentId, recipientId, purpose, businessVersion, templateVersion, deadline |
| delivery.status-changed | delivery -> owner status projections | intentId, channel, status, receiptVersion |

Large manifests use immutable object references and checksums, with scoped owner-mediated retrieval. Consumers validate manifests and persist per-item receipts; a manifest is not proof every item has been applied. DOB/eligibility facts needed for ranking are provided through a restricted roster projection contract, never cross-database reads.

## Queue topology

RabbitMQ durable topic exchange: parikshahub.events.v1. Each consumer owns its durable queue, e.g. results.events.v1. Broker permissions prevent unrelated services consuming private event streams. Single-host demo uses durable classic queues; it tolerates process restart, not host/disk loss. A production multi-node deployment may choose quorum queues and must test their behavior.

| Work queue | Owner | Identity / priority |
| --- | --- | --- |
| operations.allocate | operations | runId; bounded single active coordinator per exam |
| operations.cards.bulk | operations | candidate + assignment/photo/template versions |
| operations.cards.urgent | operations | same identity; dedicated worker capacity |
| assessment.ingest | assessment | uploadSession + sheet revision |
| assessment.score | assessment | sheet revision + key/policy versions |
| results.build | results | run/revision ID |
| applications.reconcile | applications | payment/refund intent |
| delivery.sms | delivery | intent + channel; global 100/s token budget |
| delivery.whatsapp | delivery | intent + channel; configured vendor quota |
| delivery.department | delivery | department + event/revision |

Jobs have jobId, owner, runId, attempt, availableAt, trace context and a versioned payload. Stable business identity remains separate from retry attempt identity.

## Retry and replay policy

Initial transient retry schedule: 1s, 5s, 30s, 2m, 10m, with bounded jitter; tune from evidence. Use explicit retry queues or durable next-attempt scheduling, not an unacked sleep holding worker capacity. Exhausted poison jobs enter owner-specific dead-letter queues and create a failed-task record/alert. Money and department obligations remain unresolved and reconcile beyond short transport retry budgets; a department outage for a day must not discard its event.

Use publisher confirms and manual acknowledgement. Prefetch and concurrency are configurable per worker. Invalid schemas and unsupported major versions quarantine. Retry metrics include oldest pending age, attempt count and workflow deadline.

Additive optional fields may remain in v1 with tolerant readers. Renaming/removing required fields or semantic changes requires v2 and explicit upcasting/dual consumption. Preserve original payloads and stable event IDs. Inbox records include consumer identity; replay into a new projection uses a new consumer/rebuild namespace and must not re-trigger external effects.

## Department signature

Headers: X-Event-Id, X-Key-Id, X-Timestamp, X-Signature. Signature is hex HMAC-SHA256(secret, timestamp + "." + exact UTF-8 raw body). Reject invalid signature/time window, then deduplicate eventId in the receiver's transaction. Persist before 2xx. Each retry has a fresh timestamp/signature and the same eventId. Secrets are separately configured per department and support key rotation.

## Small live allocation integration (verified small profile)

Operations consumes application.submitted and application.eligibility-changed from exam-operations.events.v1 with a transactional inbox. Submission payload and monotonic eligibility version are separate; a delayed old submission cannot overwrite newer eligibility. payment.confirmed is not the eligibility authority; eligibility-changed is.

allocation.requested and allocation.committed v1 schemas are in packages/contracts/src/allocation-events.ts. The API freezes a versioned snapshot plus requested event; the run worker atomically activates a complete verified plan plus committed event. Requested jobs use exam-operations.allocate.v1; retries route through exam-operations.work.v1, with a 35s allocation retry queue; the lease is now 60s for the bulk path and expired claims may take two deliveries. Source projection retries use 5s and a bounded budget. Poison work goes to exam-operations.dead.v1, and repeated run failures become visible failed state. Broker setup is repeatable for existing volumes.

The isolated small live integration checker passes (run 6bf076e3-135d-40e0-ac62-0aac38ab91b2). This is not full scenario 2 or a sealed source-roster guarantee.

## Sealed bulk roster events (implemented)

`application.roster-page` and `application.roster-sealed` v1 are applications-owned roster aggregates, schemaVersion/aggregateVersion 1. Page payload: rosterId, examId, zero-based pageIndex, 1..1000 members and digest. A member contains application id, candidateId, appliedAt, ordered preferences, groundFloor and scribe. Seal payload: rosterId, examId, count, pageCount and ordered-page manifest digest. Runtime schemas: packages/contracts/src/roster.ts; canonical digest helper: packages/platform/src/roster-digest.ts.

Source page/checkpoint and outbox share a transaction. Operations applies inbox receipt, members and page receipt together; duplicates are harmless, conflicts fail, and page/seal reordering is supported. Exact contiguous page identities, member counts and manifest digest gate allocation. Members are private metadata and must never enter general request logs. This bounded metadata stream is the ADR 012 exception to the proposed object-reference manifest pattern above.

Bulk snapshots/staging use durable batch checkpoints and a 60s lease; retries wait 35s, so a crash can require two retry deliveries before the old lease expires. Broker acknowledgement follows durable terminal state. No exactly-once transport claim is made. The full assessment runner additionally kills the actual operations worker during partial staging; only observed results in scenarios.md count as evidence.

### Implemented scoring result projection

assessment publishes scoring.run-completed v1 using its database outbox. The reduced-scale event contains a bounded (max 500) complete cohort snapshot: immutable key rules, policy/revision IDs, whole-cohort and per-shift statistics, candidate-level marks/provenance and stable manifest digest. The results worker verifies schema, candidate cardinality and digest before one inbox transaction inserts the revision and all private candidate rows. It confirms delayed retry publication before acknowledging the original delivery; repeated event IDs have no extra effect, digest conflicts retry up to five times and then dead-letter. The API authorizes the candidate before reading their row and requires the recorded release timestamp, independent of event timing. At production scale, use paged score snapshots plus a manifest barrier rather than a single demo envelope.
