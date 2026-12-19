# ADR 012: Sealed source rosters and resumable bulk allocation

Status: implemented and verified locally at assessment scale; see scenario 2 evidence. Extends ADR 011, whose projection-only path remains a bounded integration compatibility interface.

## Context

An operations projection count cannot prove that every eligible source application arrived. A single transaction or JSON request containing 900,000 domain objects also gives poor restart behavior. Broker order and delivery count cannot establish completeness.

## Decision

Applications owns explicit, irreversible exam roster closure. A board administrator closes submissions and new payment initiation under a transaction advisory lock also taken by database write guards. Closure refuses unresolved payment intents and unfinished local fixture jobs. Recorded eligibility is frozen; unpaid applications without an intent are excluded. A closed roster cannot be reopened through the current API. This is our initial policy, not an assessment-specified deadline workflow.

Source-owned keyset jobs publish immutable pages of at most 1,000 members and a final manifest. Each page covers application/candidate identity, UTC application time, ordered preferences and accessibility needs. A canonical SHA-256 digest covers those facts; the manifest covers ordered page digests and counts. Every publication and source checkpoint shares its outbox transaction. Invalid source facts fail the closed roster visibly and cannot silently skip a page or block unrelated exams.

Operations receives pages using a transactional inbox and unique member/page constraints. It accepts out-of-order pages/seals, detects conflicting contents, and waits for exact contiguous page identities, total members and manifest digest. A seal message alone never grants readiness. Normal operation never reads the applications database directly.

A bulk request pins roster, capacity and policy versions. A caller request UUID provides retry identity; a different UUID requests a genuine recomputation. The worker snapshots 10,000 members per transaction, loads compact matching inputs in bounded queries, stages 5,000 assignments per fenced transaction, and verifies the digest of the actual persisted plan. Matching itself retains compact metadata in worker memory; it is not a streaming constant-memory algorithm. A 60-second lease is renewed at batch boundaries; synchronous computation must fit that lease or lose its fence. Retry delay is 35 seconds and may require another delivery before a crashed lease expires.

Only a complete validated run can atomically set the active pointer and committed event. Identical independent recomputation records its own result but preserves the first active revision. Different active input/output requires the future explicit reallocation workflow. The candidate API resolves only the active pointer. Bulk completion records the job inbox receipt before acknowledgement.

Protected local fixture jobs create synthetic users and waiver-eligible source applications in batches of 5,000. They use deterministic version-8 UUID-shaped identifiers, fixed seeded application times and independently balanced district/accessibility data. This bypasses per-request ingress for fixture creation, not the source sealing, event delivery, matching or seat constraints. It measures neither 900,000 concurrent browser submissions nor payment throughput.

## Alternatives and consequences

A projected count without a source seal can silently omit delayed applicants. One giant HTTP payload/transaction makes recovery and memory worse. An object-storage manifest would also work but introduces retrieval/reconciliation that bounded broker pages avoid for this metadata-only cohort. Page copies and retained event history consume extra disk. New services/dependencies are unnecessary.

The old <=5,000 projection API remains for existing integration checks, is absent from the admin UI, and refuses new projection-based runs after a sealed roster is received. It cannot prove source completeness. The official admin path uses sealed rosters. Capacity edits remain blocked once a plan is active.

## Verification

Unit digest tests reject altered facts/missing or reordered pages. The reduced live profile passed with 3,000 candidates before final crash assertions were added. Full live evidence and limitations belong in docs/scenarios.md; this decision alone is not a passing scenario claim. Failed early synthetic fixtures are retained with failed roster status rather than repaired into a fabricated success.

The legacy projection-only allocation interface is enabled only by LOCAL_DEMO_CONTROLS=true on the operations API for compatibility checks. Disable local controls on both applications and operations before public deployment; normal allocation requires a sealed roster.
