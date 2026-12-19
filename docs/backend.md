# Backend design

Status: foundation plus application/fee-payment slice are implemented; see [payment walkthrough](payments.md). Other exam workflows below remain proposed. Foundation login, owner migrations, outbox/inbox and a diagnostic probe flow exist; see [foundation walkthrough](foundation.md). Database names below are logical owner boundaries; future migrations must enforce the constraints described.

## API conventions

- /api/v1 prefix; JSON validation at the boundary; bounded pagination and upload sizes.
- Application mutations use Idempotency-Key where retries create external/business effects. Reusing a key with a different request digest returns 409.
- 202 means durably accepted work with a status URL, not completed work. 409 signals state/version conflict; 422 signals invalid policy input; 429 includes Retry-After. Structured error bodies include code and traceId.
- Candidate routes use /me; admin routes require explicit roles. IDs in URLs still require resource authorization.
- Webhook authentication, signature checking and replay handling precede business processing. Store durable receipt before responding successfully.
- No HTTP response promises cross-service completion before projections have applied the necessary events. Expose pending states.

## Applications and money

Tables: users, applications, profile_versions, fee_assessments, payment_intents, gateway_observations, refund_intents, ledger_entries, idempotency_requests, inbox, outbox, history.

Payment intent belongs to a unique application/fee purpose. Money uses integer paise and currency, never floating point. Gateway initiation uses the same stable provider key across network retries. Callback deduplication uses provider event identity plus domain payment constraints.

States include unpaid, pending, confirmed, reconciliation_required and waived. A timeout is pending, not proof of failure. Reconciliation queries the same transaction; contradictory evidence is retained for diagnosis. Confirmed evidence cannot be downgraded by a delayed pending response.

Assessment decides whether an objection is upheld; applications owns the refund effect. ObjectionUpheld produces a refund intent with a unique objection/payment reference. Gateway refund calls use a stable refund key and are reconciled after uncertain responses. Duplicate events cannot create a second refund.

## Allocation

Tables: centres, sessions, physical_seats, scribe_capacity, applicant_projection, allocation_runs, allocation_inputs, staged_assignments, active_assignments, cards, card_jobs, credential_status.

Freeze all input versions and an algorithm version. Do not allocate from a changing query. Use stable preference rounds, application timestamp and candidate ID. Process candidates requiring scarce accessibility/scribe resources under the documented policy before the unrestricted pass. A deterministic constrained matching/repair step must recover feasible assignments that a naive greedy pass misses. Property tests include adversarial accessibility cases; do not claim a greedy algorithm guarantees feasibility.

On infeasibility, emit diagnostics identifying capacity/preference/resource shortfalls and do not activate partial assignments. Large runs stage in batches, then atomically activate a validated complete run by pointer. Reader queries resolve that pointer consistently.

Database uniqueness prevents two assignments to a seat or candidate within the committed run; allocation activation is serialized per exam. Revalidate snapshot versions under the activation lock. Centre edits/cancellations cannot race activation unnoticed. Scribe constraints need equivalent transactional enforcement, not an unchecked counter.

Reallocation freezes unaffected assignments and solves only displaced candidates against available compatible seats. Stage new assignments and credential status; commit the pointer/version changes together. Projection lag can show pending, never declare a revoked credential valid.

## Admit cards

Card identity: candidate + allocation version + photo version + template version. Use a unique database constraint and deterministic object key. Workers render from pinned inputs, write the object, verify digest/existence, then commit ready metadata and outbox. A crash after object upload can leave an orphan, not a falsely ready card. Retrying converges on the same artifact/version. A recovery sweep reconciles abandoned work and orphan objects.

Photo/assignment changes revoke the prior credential at the authoritative verification store and enqueue urgent work. Public verification checks signature and current credential status synchronously; asynchronous projection lag must fail closed as unavailable/invalid rather than return stale valid. Generation checks current desired version before activating output so an old bulk job cannot overwrite a new urgent card.

For a photo change crossing service boundaries, return 202 with change_pending first. Applications records the requested new photo version and emits PhotoChangeRequested; operations revokes the old credential durably and emits PhotoChangeAuthorised; applications then activates the new profile version and emits application.photo-changed. Until the handshake completes, the UI shows the update as pending rather than completed. Operations retains the revocation if an intermediate step fails and reconciliation retries the handshake. This avoids claiming instantaneous revocation from an asynchronously delivered photo event. Allocation cancellation/reassignment and card revocation share the operations owner's activation transaction. Selection validity belongs to the results owner and is checked there.

Download states: queued, generating, ready, failed, superseded. Do not generate a PDF synchronously on a download request. Urgent and bulk workers have independent queue capacity.

## Upload and sheet processing

Tables: upload_sessions, batch_manifests, upload_parts, sheet_objects, sheet_versions, attendance_projection, review_tasks, ingestion_jobs.

Scanning simulator opens a resumable session and uploads parts directly to private S3-compatible storage using narrowly scoped URLs. Persist upload identity and confirmed parts; resume queries recorded storage state. Completion validates size and checksum before registering a durable sheet record. A completed manifest can be retried safely.

Object digest detects byte duplication; candidate/session/sheet identity detects cross-hub domain duplication. Conflicting bytes for the same domain version are quarantined, not overwritten. Database uniqueness and conditional transitions handle concurrent completion.

Sheets move through uploaded, validated, awaiting_attendance, awaiting_review, eligible, scored or quarantined. Corrupt objects have bounded retries, a recorded failure and an alert. Unknown/absent attendance prevents score acceptance. Other sheets can score while reviews are pending; final result readiness waits for the full frozen roster to be resolved.

## Keys, objections and scoring

Tables: question_papers, answer_key_versions, question_rules, objections, score_runs, score_tasks, sheet_scores, score_explanations.

Published/finalised key versions are immutable. Encode accepted options and dropped status as data. Use quarter-mark integer units for raw scoring, with counts of correct/wrong/blank/dropped answers. Score uniqueness is sheet revision + key version + scoring policy version. Preserve answers and per-question contributions or an equivalent reproducible explanation.

AnswerKeyFinalised creates a durable scoring run pinned to the expected cohort. A revised key creates a new run; it does not mutate old scores. Concurrent worker claims use leases/row locks with expiry and idempotent final commits. Reconciliation discovers missing jobs after a coordinator crash.

Start by rescoring the whole affected shift for clarity; optimise question-level dependency indexes only after correctness. Revised overall statistics can change all candidates' normalised marks. Results must rebuild from a consistent full cohort even when only some raw scores changed.

## Results and publication

Tables: roster_snapshots, score_projection, result_runs, normalisation_versions, cohort_statistics, result_rows, selection_rows, result_revisions, publication_schedule, publication_pointer, revision_changes, replay_checkpoints.

State machine: waiting_inputs -> scoring_complete -> normalising -> ranked -> prepared -> published; failed steps retain diagnostics and retry state. Each run pins the final key and all input versions. A later key/attendance change invalidates readiness until a new consistent run completes.

Compute stable statistics from a defined sorted cohort with deterministic numerical methods. Use decimal arithmetic for final transformation/rounding. Persist sample count, sums/statistics, formula version, rounding rule and input digest. Reject NaN/Infinity/empty/zero-SD cases explicitly.

Publish only after all per-candidate rows, rank data, provenance and selection output are durable and verified. The release gate reads authoritative revision state and injected time; do not depend solely on a scheduled worker waking up punctually. No partial-key or partial-cohort result may activate.

Corrections create a new revision with reason and a computed diff. Department events describe changes for that department and reference revision/predecessor. Candidate result history explains raw-score, normalisation and ranking changes separately.

Replay rebuilds results from retained owner history and immutable scoring/roster/key artifacts into shadow tables, compares a stable digest with the published revision, then switches only after verification. Broker retention is not the audit store. Do not call the entire platform event-sourced unless it actually is.

## Delivery

Tables: notification_intents, channel_deliveries, vendor_receipts, department_subscriptions, webhook_deliveries, retry_attempts.

Unique intent key includes candidate, business event/revision and purpose; channel deliveries are unique per intent/channel. Two different revisions are different notifications. Rate limit the SMS vendor globally across workers using Redis, with safe pause if quota authority is unavailable. PostgreSQL retains pending work.

Vendor acceptance is not delivery. Poll/query receipts and classify pending, delivered, failed or unknown. Unknown SMS may trigger WhatsApp without blindly resending SMS. Do not mark unreachable candidates delivered. Planned channel mix must satisfy 500/s and the assumed WhatsApp quota; include retry headroom.

Department payloads include event ID, revision and timestamp and are signed with HMAC-SHA256 over timestamp + exact raw body. Receivers verify signature in constant time, enforce a timestamp window for each attempt, and deduplicate event ID. Re-sign each retry with its current timestamp. Back off durably for multi-day downtime; acknowledge only after receiver persistence. Expose a scoped revision catch-up endpoint.

## Implemented sealed allocation extension

ADR 012 adds source-owned roster_seals/roster_pages and local demo_roster_jobs, plus operations received_rosters/received_roster_pages/roster_members and allocation-run batch checkpoints. The source closure lock also guards application writes and new payment intents. An exact received manifest replaces inference from a projection counter for official allocation. Compact matching is in worker memory; API requests never contain the full cohort. Persisted assignment digest verification precedes transactional active-pointer/event/inbox completion. Legacy projection-only allocation remains a <=5000-person integration interface, unavailable in the official UI.

### Reduced-scale sheet upload implementation

The local scanner simulator submits bounded chunks to the authenticated assessment/API proxy; it does not receive object-store credentials or depend on externally signed endpoints. The scanner hub maps to the authenticated board-admin or reviewer account in this synthetic demo, and resume reads are owner-scoped. Content-addressed private chunks and completed sheet objects are verified before durable metadata is recorded. A repeated upload key must preserve its exact manifest. Different hubs may complete the same candidate/exam/session/revision: one canonical sheet survives; identical repeats link to it and different bytes record a conflict without overwriting. Task interruption can leave orphan private blobs; automatic orphan garbage collection and real OMR are out of scope. Accepted uploads are not attendance decisions, and may not be treated as eligible for publication without roster and attendance reconciliation.
