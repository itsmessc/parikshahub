# ADR 011: Small live allocation integration

Status: implemented and verified through the small live integration checker. Full scenario 2 remains incomplete.

Operations consumes application events into its own database. Submission facts and eligibility version are stored separately: version-2 eligibility can arrive before the version-1 submission without being overwritten. Inbox and projection updates commit together; invalid messages go to an owner-specific dead queue and transient failures retry with a budget.

An admin selects the current projection and capacity versions. A database transaction locks the exam state, freezes eligible profiles/pools and the policy version, creates normalised snapshot records and writes allocation.requested to outbox/history. Concurrent identical requests reuse the unique run. This milestone limits live snapshots to 5,000 applicants and 100 pools. It is not the 900k in-memory benchmark path.

A queue consumer leases the run and computes outside the transaction. Activation locks the exam state and checks the pinned versions again. Changed versions produce stale, infeasibility produces no assignments, and a complete plan writes all assignments, active pointer, committed event and history in one transaction. Database uniqueness and a compatibility trigger enforce candidate/seat identity, seat bounds, district preference and accessibility. An active configuration cannot be edited; cancellation/reallocation is future work. Candidate lookup is scoped to its token subject and resolves only the active pointer.

The source application roster is not sealed in this milestone. The admin sees explicitly the current projected cohort; completeness relative to all source applications must be established by a later source barrier/manifest before treating it as the final exam allocation. No guarantee of full source catch-up is inferred from an empty queue or current count. The UI warns about this limitation. No production full-scale claim is made.

Retries recover expired claims; repeated internal failures terminate as failed with diagnostics/dead-letter evidence. Unsupported pinned algorithm versions fail instead of silently changing policy. A failed or stale plan leaves the preceding active run intact. No admit cards exist yet, so credential reissue is outside this slice.

Verification tool: allocation:live-check uses only APIs plus a targeted Docker worker stop/start for fault injection. It prepares an isolated exam and synthetic candidates, waits for the expected projected roster, tests infeasible/no-partial output, changes capacity while a run waits to assert stale rejection, then checks concurrent idempotent requests, complete activation, accessibility, unpaid exclusion, authorization and active-capacity edit rejection. This tool passed against the running Docker platform: run 6bf076e3-135d-40e0-ac62-0aac38ab91b2. This is a small-profile integration pass, not a 900k live pass.

2026-12-19: ADR 012 supersedes the official projected-cohort workflow with source sealing and batched persistence; the old interface remains for reduced integration checks. See its current evidence before interpreting this historical milestone status.
