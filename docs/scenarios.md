# Scenario coverage and acceptance

Scenario 1 is **implemented and verified locally** with a controlled gateway clock for the one-hour callback delay. Scenario 2 is also **implemented and verified locally** at 900,000 candidates, including a real partial-stage worker kill; scenario 4 passed in a reduced-scale live run with 3,000 synthetic cards. Scenarios 7 and 10 also passed at the bounded scales recorded below. Stretch scenarios are marked individually. This matrix is the public source of truth; local progress notes are not acceptance evidence.

| # | Tier | Required fault and acceptance check | Status |
| --- | --- | --- | --- |
| 1 | Minimum | Gateway timeout, duplicate and hour-late success; one fee effect and reconciled state | Passed locally: seed 42, small profile; virtual +3600s delay |
| 2 | Minimum | 900k seeded applicants; all compatible, feasible seats unique and in capacity; same snapshot -> same assignment digest | Passed locally: 900000 source members, exact manifest, persisted seat audits, actual partial-stage SIGKILL recovery and independent digest match |
| 3 | Strong | Cancel occupied centre; only its 900 candidates move; old cards invalid; one delivery intent | Not implemented |
| 4 | Minimum | Kill card worker during generation; resume; complete manifest, one current version per candidate | Passed locally: 3,000 synthetic cards, real SIGKILL and restart (reduced scale) |
| 5 | Strong | Photo update during bulk run; only desired card changes; urgent job proceeds without bulk starvation | Not implemented |
| 6 | Extended | Concurrent downloads during generation; truthful pending/ready responses and bounded resource use | Not implemented |
| 7 | Minimum | Interrupt and resume upload; two hubs repeat batch; bytes and domain identities deduplicate | Passed locally: interrupted transport, resumed part, cross-hub dedup and quarantine |
| 8 | Extended | 3000 unreadable sheets; other scoring continues; publication waits for required dispositions | Not implemented |
| 9 | Strong | 12k paid objections; upheld ones have one refund effect under repeated events/timeouts | Not implemented |
| 10 | Minimum | Change 3 answers/drop 1; complete version-consistent rescore, statistics and candidate explanations | Passed locally: four candidates, two shifts, 150 questions, revised release and explanation |
| 11 | Strong | Kill scoring worker during 300k rescore; no lost tasks/duplicate score outcomes | Not implemented |
| 12 | Strong | Test clock before/at release; embargo holds; result lookups work with scoring services stopped | Not implemented |
| 13 | Strong | 900k sends, shared 100/s SMS limit, 2% silent drops, alternate delivery, no same-channel duplicate effect | Not implemented |
| 14 | Outstanding | Correct published normalisation; new revision/ranks, department down for a day later catches up | Not implemented |
| 15 | Outstanding | Late/out-of-order attendance; absent candidate sheet flags and blocks inappropriate score acceptance | Not implemented |
| 16 | Strong | Corrupt image quarantines and alerts; subsequent jobs finish | Not implemented |
| 17 | Outstanding | Old/new event versions and consumers coexist; incompatible messages isolated visibly | Not implemented |
| 18 | Outstanding | Delete merit read model; rebuild from retained history; exact revision digest/ranks match | Not implemented |

## Runner contract

Planned arguments: --scenario <1..18|all>, --seed, --profile <small|assessment>, --timeout, --report. Unknown/unimplemented scenarios exit nonzero and say unsupported. They never silently pass.

The runner sets up an isolated exam namespace from a seed, invokes documented APIs/simulator controls, injects real faults, waits with bounded polling, and checks relevant invariants through authenticated inspection interfaces. It records seed, profile, input counts, versions, fault timestamps, image digests, checks and trace IDs. It must not secretly repair data or bypass production domain logic.

Small runs provide quick feedback. Assessment-scale runs use stated counts and report runtime/resources. A reduced count is marked reduced-scale, never a full-scale pass. Shared test environments prevent destructive interference between scenario runs.

## Random sequence testing

Initial property: allocation uniqueness/capacity under seeded applicant creation, retries, duplicate events and repeated activation attempts. Include accessibility adversaries and compare with a feasibility oracle for small generated graphs. Expand to sheet ingestion and reallocation for Strong invariants I2–I4. Save failing seeds and minimised action sequences.

## Evidence record required to mark a scenario passing

Commit/build ID, UTC date, command, seed, data scale, container resources, invariant assertions, outcome, artifact/report reference, known limitations. End-to-end fault injection plus invariant inspection is necessary; a unit test alone is insufficient.

## Load test

Use authenticated synthetic candidate result lookups against prepared published rows. Run warm/cold-cache phases and a run with assessment/scoring stopped. Report arrival rate, concurrency, p50/p95/p99, failures, DB pool/CPU, Redis hit rate, memory and the saturation point. Keep raw reports outside Git, and commit a concise honest result summary. No measurements exist yet.

## Scenario 1 evidence

Command: docker compose --profile checks run --rm scenario-runner --scenario 1 --seed 42. Latest passing run ID: 8a0b1b94-48dc-4a61-b7ce-b5f636f7423f. One paid candidate, eight concurrent mixed-key intent requests, a real HTTP client timeout before callback delivery, then identical callbacks one virtual hour apart. Gateway debit count=1, fee-ledger count=1 and confirmation event count=1. Generated callback reorderings, invalid signature, ownership and waiver checks also pass. Refunds and non-payment invariants are not exercised. Seed reproduces inputs/actions; each invocation uses a separate reported namespace to preserve history.

## Scenario 2 evidence � 2026-12-19 UTC

Command: `docker compose --profile checks run --rm scenario-runner --scenario 2 --profile assessment --seed 42`.

Result: passed. Exam `361f0dfb-ed36-4b4d-8632-32aeea298898`; source roster `532b0606-6a66-405d-af63-c919ff54d95e`; first run `55a6b1b3-993a-48f2-91f7-570da8b35fda`; independent rerun `9c3fadfd-9fff-4aab-a9de-310805156dfb`. Both saved 900000 assignments with zero incompatible seats and zero overfilled pools. Database primary/unique constraints cover application/candidate/physical seat identity. Assignment digest for both: `f9573b40b7258c5e032c6d3a5fd34dd25b5d00eac8b55dc3f3d7c2ebae8c1ccc`.

The runner stopped operations while source pages were emitted and asserted allocation rejection before receipt. It received exactly 900 pages and 900000 unique members before readiness. A late source submission was rejected. The same request key returned the same run. The first worker was actually SIGKILLed after a poll observed 5000 staged seats; another batch committed before the signal, so the recovery inspection showed 10000 saved. Candidate lookup was still pending during the kill. Container restart observed at `2026-12-19T09:30:15.224480362Z`; lease expiry/retry resumed and completed the same run. Genuine recomputation with a new request UUID matched the digest and preserved the first active pointer. The synthetic candidate with both needs received a compatible active seat.

Observed cumulative timings from runner start: source fixture 141076ms; source sealed 214029ms; exact roster ready 270233ms; recovered first run audited 492043ms; independent rerun/audit/seat check finished 641057ms. These include polling and deliberate downtime. They are not service latency/production throughput benchmarks.

Environment: Docker Desktop Linux engine 29.8.0, 12 CPUs exposed and 7997673472 bytes (~7.45 GiB) available to Docker; no per-container CPU/memory reservations. Allocation worker Node heap allowance 3072 MiB. Samples during the run included worker 883.3 MiB and PostgreSQL about 1.02 GiB; these are observations, not continuously measured peaks. The fixture has 450 centres, three sessions and 800 places per centre/session (4050 disjoint pools), generous balanced accessibility resources. It does not benchmark worst-case matching repair or concurrent HTTP ingress.

Tested application image `sha256:6f34d625795fb12b12e66fd255216eba238d2f1199a6f1b7e2d2b1eb2d068275`; runner image `sha256:ed4adde7597982669b91ab92ecdaedb7c1d638671082c26b5a103a09a0d16102`. Worktree was uncommitted over base `71a1ea0bab8ecdf6fc9c1f0d60c6ce4168be62a2`, so image IDs identify the tested build. Subsequent frontend count-copy and local-only legacy API gating are separately checked. Local raw artifacts, intentionally ignored: `.local-planning/scenario2-assessment.log`, `scenario2-assessment.json`, `scenario2-environment.json`, and `scenario2-resources.log`.

Limits: synthetic source-owned batch creation uses recorded fee waivers, fixed seeded times and cloned synthetic demo credentials; it does not exercise 900000 payments or application HTTP requests. This proves one seeded feasible live fixture and the stated failure/recompute checks, not every production failure or scale profile. Initial invalid-UUID fixture failed validation and remains a failed closed roster; it is not counted as a passing run. No cards, sheet processing or scoring are covered.

Final follow-up application image: `sha256:299889301b8c3facb84a23496b05335f866188e9158d6c1912d2bde00eb839c7`. It includes the corrected displayed cohort count and local-controls gate. A separate ephemeral operations API with LOCAL_DEMO_CONTROLS=false returned 409/sealed_roster_required for the old projection form before creating work.

Final-image regressions passed: foundation-check (including actual consumer crash and broker restart), payment scenario 1 seed 42 (run cd0147da-ef07-478f-94d3-e24e821348f1), legacy small allocation integration (run e4f97d0b-db1c-481e-a9de-5c43f5a960d7), and sealed scenario 2 small seed 42 (exam 695aaa31-70f8-4800-b7d2-98712b04742c; first fac01135-e24f-4c13-8210-262818e384e3; rerun b4aaec4d-7f18-4f71-8a15-9cd35c65c797; 3000 candidates, 26730ms). The single-stage small profile correctly reports workerKilled=false and makes no crash-recovery claim. Container static checks/15 tests passed before the final count-copy/gate edits; those edits also passed scoped lint and final container build, plus the gate-specific live assertion. Remote CI is configured, not claimed run.

## Running scenario 4 locally

Start Compose and prepare a fresh synthetic allocation with scenario 2. Use the returned exam ID with the same local Compose project. With host Node/pnpm installed, run:

    pnpm scenario --scenario 4 --exam-id <fresh-synthetic-scenario-2-exam-id>

Run only in an isolated local demo: this intentionally SIGKILLs and restarts the card worker. The input exam must not have an existing card run. The checker waits for a durable partial checkpoint, asserts exit 137 and a new process start, then checks the original run, exact manifest membership, zero wrong-version records, and a candidate-owned PDF download. Count and elapsed time are printed; reduced-scale evidence is not 900,000-card throughput.

### Scenario 4 measured result

Passed 2026-12-19 with 3,000 synthetic profiles and cards. Local application image manifest list edfa7d56c1846ea348b7fa070a48f8360d5b354822d6fe6f90e215e34b1bee94. Run 64028d05-3fed-439a-a57b-847b0d1fe143; the runner observed five ready cards before sending SIGKILL, checked exit 137 and a new start timestamp, then observed the same run reach 3,000 of 3,000 with no missing/failed/wrong-version rows and a valid PDF response for the candidate. Manifest digest 0b1afea70f2f7854bc1fe6dcd2e1d72340ac725b9d34ee05973acd6194f922b9. The measured 126.676 seconds includes restart and lease recovery; it is not 900,000-card or production throughput. The targeted renderer test independently decoded the QR; live checks confirmed the public endpoint rejects a malformed token without disclosing identity.

### Scenario 7 measured result

Passed 2026-12-19 using the full local gateway and application image manifest list d7cc40849402e095844fc3aa2ed7945d646ae3904b87dc4a52c8457f0439897a. Exam b286ba14-0a31-4453-a829-104754b492c4, elapsed 2.554 seconds. A partial HTTP body was interrupted. The next status request showed only the committed part; completion refused missing parts and checksum mismatch. Separate authenticated hub accounts completed the same synthetic identity concurrently and shared exactly one sheet and one registered object. A different upload for that same identity was quarantined without overwriting. The scenario also checked session ownership, role denial and completion replay.

### Scenario 10 measured result

Passed 2026-12-19 on the same local application image. Exam 4386e87d-2bcf-4587-bd32-0e78ab2ae1ff, 4 candidates, 2 shifts, 150 questions, elapsed 25.530 seconds. Verified that one missing required sheet blocked scoring; three answers changed and one question was dropped in v2; v1 remained readable before the scheduled v2 boundary; v2 results were consistent and inaccessible to a different candidate. The demonstrated candidate's score changed from 16 to 1 quarter units with a recorded question explanation. The complete immutable revisions have distinct manifest digests.

Warm read smoke from the same run: 160 successful authenticated requests by 8 concurrent local clients over 4 candidate records; 324.5 requests/sec; p50 22.8 ms, p95 33.9 ms, p99 47.8 ms. This includes HTTP/auth/read model overhead but is not a high-traffic production, saturation, cold-cache, or scoring-offline benchmark.

### One-candidate walkthrough fixture

The full integrated runner also passed 2026-12-19: `pnpm scenario --scenario 10 --journey`. It created four synthetic applications and fee waivers, sealed the source roster, activated compatible seats across two shifts, generated ready admit cards, registered sheets, kept a missing-sheet cohort blocked, and then checked v1 and v2 candidate release. Exam 995363ba-271b-4813-9fe4-0ae930f3336d; elapsed 19.978 seconds. The separate 3,000-card scenario 4 run supplies the actual worker-kill evidence; the four-candidate walkthrough did not claim another crash. The runner prints a candidate email for the UI walkthrough; the password is the synthetic demo password in the README.
