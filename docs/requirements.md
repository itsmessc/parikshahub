# Requirements and policy decisions

Status: planned. Assessment requirements are distinguished from proposed assumptions. Scenario numbers refer to the ten-page ParikshaHub assessment provided by the user. The source PDF is not copied into the public repository.

## Explicit constraints

- Around 900,000 applicants; 450 centres across 30 districts; 200–1,200 seats per centre; three shifts over two days. Represent explicit sessions; do not multiply three by two automatically.
- Three district preferences; allocation by preference then application time, while meeting accessibility and scribe needs.
- Exam fee INR 500 or full waiver. An objection costs INR 100 per question and is refunded if upheld.
- One card PDF per candidate, containing photo, centre, shift and a publicly checkable QR code.
- 150 questions per shift: +1 correct, -0.25 wrong, 0 blank, +1 for a dropped question; any accepted answer is correct for a multi-answer key.
- Normalised = (raw - shift mean) / shift standard deviation * overall standard deviation + overall mean; round to two decimal places.
- Merit order: normalised marks, then fewer wrong answers, then earlier date of birth.
- 2,000,000 lookups in first hour; 900,000 candidate notifications within 30 minutes; SMS vendor 100/s with silent drops; about 40 departments.
- Data-owning services, event broker, independently scalable workers, object storage, reproducible tests, injected time, trace IDs, versioned keys/normalisation, rebuildable read models.
- One-command local environment, simulators with failure switches, public deployment, role logins, tests, documentation and a <=3-minute video.

## Invariants and precise interpretation

| ID | Rule | Implementation interpretation |
| --- | --- | --- |
| I1 | No duplicate exam charge; one refund per upheld objection | Stable gateway idempotency keys, durable money ledger, reconciliation; never retry an uncertain charge with a new key |
| I2 | Capacity never exceeded | Unique physical seat identity per session and committed assignment; capacity cannot be lowered below occupied seats |
| I3 | One seat; deterministic allocation | Applies to eligible candidates in a complete committed run; staged runs are invisible, moves are atomic, infeasible runs do not activate |
| I4 | Sheets not lost or scored twice | Durable upload manifest and checksum; one score per sheet revision/key/policy version, with legitimate rescoring allowed |
| I5 | Marks traceable | Persist sheet/image digest, key, scoring policy, cohort and normalisation versions |
| I6 | Complete, final-key scoring before publication; no early access | Expected roster is explicit; unresolved attendance/review blocks readiness; serving checks release time |
| I7 | No silent result change | Immutable numbered revisions with reason and predecessor; explain score and rank changes |
| I8 | Superseded card/selection invalid everywhere | Signed online verification plus authoritative version/revocation check; cache cannot bless an old credential |
| I9 | Reach everyone; no repeated same-channel delivery | Stable per-intent/channel keys and receipts; provider idempotency required for the full guarantee; unreachable people remain unresolved |
| I10 | Candidate data isolation | Resource ownership checks, role permissions, private files, narrow public verification |

No system can guarantee a real-world side effect exactly once using only its local database when the external provider offers no idempotency or reliable status. State simulator guarantees explicitly; do not claim a universal solution.

## Assumptions adopted for initial implementation

These are our decisions, not supplied assessment facts. Change through ADRs and tests.

| Topic | Initial decision and rationale |
| --- | --- |
| Eligibility | Applications accepted by deadline with confirmed payment or recorded waiver are allocatable; unresolved payments remain pending |
| Sessions | Seed three explicit sessions across two dates; capacity belongs to centre + session |
| Allocation snapshot | Freeze applicant eligibility, timestamps, preferences, needs, capacities and algorithm version; stable ID breaks equal timestamps |
| Accessibility fairness | Reserve scarce compatible seats for candidates needing them, then run preference rounds with application-time ordering; disclose that this prioritises accessibility over unconstrained chronology |
| Allocation feasibility | Require a complete feasible assignment; insufficient capacity produces a report and blocks activation; no silent preference or accessibility relaxation |
| Preference exhaustion | No automatic fourth-district assignment; report infeasibility unless an explicit policy is approved |
| Scribes | Model available scribe capacity per centre/session in addition to ground-floor seats; do not reduce accessibility to one boolean |
| Payment conflicts | Confirmed charge evidence cannot be reversed by a stale pending/failed observation; contradictory terminal evidence triggers reconciliation/manual exception |
| Waiver | Synthetic eligibility fields and a versioned rule; no real identity verification integration |
| Photo updates | Accept as pending, revoke the previous credential through an event-driven handshake, then commit the active photo change; cards pin exact photo/allocation versions. Do not claim a photo update completed before authoritative revocation |
| Sheet identity | Candidate + exam session + sheet revision is the domain identity; batch identity alone cannot deduplicate across hubs |
| Image recognition | Simulator generates deterministic sheet images and machine-readable answer metadata, with unreadable/corrupt modes; no claim of production OMR accuracy |
| Attendance | Explicit final attendance version per candidate; absent/conflicting/unknown sheets quarantine; a score computed before a conflicting later update becomes ineligible for publication |
| Missing sheets | Reconcile against the frozen expected roster; require authorised missing/absent disposition, never assume an empty queue means complete |
| Statistics | Population standard deviation over eligible, present, resolved candidates; overall mean/SD computed over pooled raw candidate scores, not averaged shift SDs |
| Degenerate cohort | Zero SD or empty required cohort blocks publication with a diagnostic; no arbitrary substitute formula |
| Rounding and ranking | Decimal round-half-up to 2 places; rank on rounded marks, then wrong count, DOB, then candidate ID for stable display; substantive ties share rank with gaps |
| Selection | Seed explicit department vacancies and eligibility. Initial demo uses open merit and one post per candidate. Reservation/category/post-preference policies are unspecified and unsupported, never presented as real recruitment law |
| Objections | One objection per candidate/question/provisional-key version; only confirmed paid objections enter review; one refund intent per upheld paid objection |
| Deadlines | UTC storage, IST presentation; injected clock in tests; deadline comparison rules are explicit and server-side |
| Publication conflict | Correctness wins: missed readiness blocks release rather than exposing partial/wrong data; alert and record the missed deadline |
| Revision acknowledgement | Departments acknowledge durable revision IDs; ordering and retry catch them up after downtime |
| QR privacy | Opaque signed token plus online lookup; only valid/invalid/unavailable and document kind, no personal data |
| “Invalid everywhere” | Means authoritative system verification; already downloaded paper/PDF cannot be remotely erased |
| Delivery | SMS and WhatsApp simulators expose stable idempotency and delivery query contracts; unknown delivery triggers alternate channel, never a false delivered flag |

## Scale conflicts to make visible

- 900,000 / 1,800 = 500 notifications/s. SMS can send at most 180,000 within 30 minutes. Plan WhatsApp capacity and channel routing; retries cannot solve a capacity deficit.
- 2,000,000 / 3,600 is about 556 result requests/s on average, not a peak estimate.
- 900,000 / 172,800 is about 5.2 card downloads/s averaged over 48 hours; release bursts and PDF bandwidth dominate.
- Centre count and capacity range do not prove enough seats exist. Validate actual seeded capacity by session and accessibility before allocation.

## Clarifications worth asking if the assessment is active

The initial decisions above permit progress. They are not reasons to stop work.

1. Are there three total sessions or three per day? Can assignments fall outside the three preferences?
2. How should accessibility conflict with preference/application-time priority? Are scribe resources limited?
3. Which candidates enter normalisation, what SD convention applies, and what happens for zero SD?
4. Are rounded marks ranked? How are complete ties and selections governed?
5. What delivery/idempotency evidence do vendors provide? What is WhatsApp's quota?
6. Which terminal exceptions are allowed for missing/unreadable sheets?
