# Seat allocation: first implementation slice

The core lives in services/exam-operations/src/domain/allocation.ts. It is wired to a bounded live integration implementation, but the small live integration check now passes. It accepts a frozen array of eligible applicants and disjoint capacity pools, returning either a complete deterministic plan or an infeasibility diagnostic with no assignments.

## Simple explanation

First reserve scarce compatible places for people needing accessibility support. Consider each district preference in order, with application time breaking competition within a round. If a candidate cannot fit, search for a chain of provisional moves that creates a compatible place. Never exceed capacity or relax a requirement. Only number physical seats after the matching is complete.

A move can lower an earlier candidate's preference to avoid leaving another without any valid seat. This is a documented feasibility tradeoff, not a claim that every candidate receives the best globally possible preference. Scribes are modelled as reserved supported places; flexible shared staff pools are not yet supported. See [ADR 010](decisions/010-allocation-core.md).

## Commands and evidence

```sh
pnpm exec vitest run services/exam-operations/src/domain/allocation.test.ts
pnpm allocation:check --profile small --seed 42
pnpm allocation:check --profile assessment --seed 42
```

The pure algorithm needs no running database. Standard container tests include its tests via the existing services test glob. The checker is not the live scenario runner.

Observed on local Node 24.14.0: all 13 existing/new unit tests passed; the operations package compiled and scoped lint passed. The assessment algorithm fixture contains 900,000 candidates, 450 centres, three explicit sessions, 800 seats per centre/session, and balanced accessibility needs. Forward/reversed input runs produced identical input and assignment digests. Measured first/second checked runs: 5802ms/5551ms; process peak RSS: 683MiB. These include hashing and checker assertions, exclude database/file/network work, and do not represent production throughput.

Input digest: 0d2017aa384301bb8d1af48d65d28643d99cabe4023c0ca8ccf406084ff86162

Assignment digest: 177c72bd35c7dc561c87398b7dec55c70679ba88826fe5f6bcecbeb41dfc1898

The initial generator mistakenly correlated scribe needs with a few districts; it was correctly rejected as infeasible. The corrected generator varies needs independently of district. The successful generous-capacity fixture does not measure worst-case repair paths. Tiny generated cases are compared with an independent exhaustive feasibility oracle rather than a second copy of the implementation.

## Historical small integration baseline

The small integration below now implements event projection, persisted snapshots, queue workers, constrained staging, atomic activation and protected APIs. These were the remaining tasks at the earlier baseline; the sealed bulk path below supersedes this limit. The isolated algorithm checker itself never changes live seats.

## Live integration implementation (small profile verified)

The operations service now has applicant projections, normalised immutable run snapshots, a queued leased run worker, database seat uniqueness/accessibility constraints, and transactional activation/outbox. Admin screen: /admin/allocation. Candidate API: /api/v1/me/seat?examId=... . The later candidate seat screen is /candidate/seat. Legacy projection limits: 5000 applicants; the capacity API now accepts up to 6000 pools; active capacities are protected from in-place edits.

At this earlier baseline the admin selected projection/capacity versions and source application sealing was absent, so this is an operator-selected projected cohort, not proof that all exam applications have arrived. Input changes while a run is pending/running make it stale and prevent activation. The earlier active plan is preserved.

Verified small integration command:

```sh
docker compose up --build --wait --wait-timeout 180
docker compose --profile checks build foundation-check
docker compose --profile checks run --rm --entrypoint pnpm scenario-runner allocation:live-check
```

The checker creates an isolated synthetic exam, validates event ingestion, infeasible/no partial seats, stale-input rejection, concurrent run idempotency, complete activation, accessibility, unpaid exclusion and role boundaries. Docker was restored and migrations/startup succeeded. The API/worker/database check passed with isolated exam 82f16c3f-b4a5-4e68-82a2-e5e7f65ec1d0, run 6bf076e3-135d-40e0-ac62-0aac38ab91b2, assignment digest 9f168bab3015601ec93ced1a62144a9ee5beca8b533bcaa2374c2911b0dc8e16. It covers three eligible applicants plus one unpaid applicant. The new admin browser flow has not been interactively tested; it is compiled, and the underlying APIs are tested. These were outstanding at ADR 011; ADR 012 and the section below describe the new sealed path.

## Sealed bulk allocation

The official admin flow is: configure capacity, close the source roster, wait for every page to arrive, allocate, then inspect completion. Closing rejects new submissions and fee initiation; it refuses unresolved payment intents and unfinished synthetic fixtures. Existing unpaid applications without a payment intent are excluded. Closing cannot currently be undone. This is an explicit project policy, recorded in ADR 012.

Applications publishes <=1000-member immutable pages and a manifest through its transactional outbox. Operations checks exact page identities, member counts and canonical digests before accepting the frozen cohort. Snapshot copies use 10000-member batches and saved seats use 5000-member batches. A crash resumes durable progress; candidates cannot see staged seats. The matching worker still holds compact metadata in memory and has a 3 GiB Node heap allowance. Input size is bounded at 900000. Actual resource observations belong with the run evidence, not a production capacity promise.

After staging, the worker rereads actual database assignments and checks their canonical digest against the calculated plan. Only then can one transaction activate the run and emit its event. A new request UUID recomputes; an identical rerun preserves the existing active revision. A different plan requires the future reallocation workflow.

```sh
docker compose --profile checks run --rm scenario-runner --scenario 2 --profile small --seed 42
docker compose --profile checks run --rm scenario-runner --scenario 2 --profile assessment --seed 42
```

The small profile uses 3000 people and cannot kill between 5000-seat batches. The assessment profile uses 900000, sends SIGKILL during partial staging, checks that a candidate still receives pending, restarts the actual container, audits the full saved plan, and independently recomputes it. Source fixture jobs use seeded synthetic waiver applications rather than 900000 HTTP application requests. No real charges or personal data are involved. Do not run destructive foundation fault checks concurrently with this scenario.

Browser verified: administrator sees source/receipt counts and completes a 3000-member sealed run; a synthetic candidate sees their active seat with required ground-floor/scribe support; sign-out clears private seat data. The capacity editor is intentionally one-centre demo configuration; the full runner configures 450 centres through the protected API. Scale-run evidence is recorded in scenarios.md after completion.
