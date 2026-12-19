# Application and payment walkthrough

Status: implemented; scenario 1 and browser candidate journey verified locally. Docs remain local/Git-ignored by user request.

## Simple explanation

1. Candidate signs in and submits name, DOB, three districts and accessibility needs.
2. The server records submission time and decides whether the fee is INR 500 or waived. A candidate cannot choose a cheaper amount.
3. Clicking pay saves one intent and an event. The API returns accepted, not paid.
4. RabbitMQ delivers the event to an applications worker, which saves a durable reconciliation task.
5. The task asks the gateway whether that payment already exists. It charges only with the same stable ID if no record exists.
6. A timeout means uncertain. The task keeps checking the same transaction; the website shows pending.
7. A signed success observation creates one fee-ledger entry, marks the application eligible, and announces payment confirmation in the same database transaction.
8. The same callback arriving again is recognised by its observation ID. A late failed/pending observation cannot undo success. Contradictions are visible for finance review.

The gateway and applications each keep their own records. The scenario runner compares public/protected API evidence from both, without reading their databases.

## Commands

```sh
docker compose up --build --wait --wait-timeout 180
docker compose --profile checks build tests foundation-check
docker compose --profile checks run --rm tests
docker compose --profile checks run --rm scenario-runner --scenario 1 --seed 42
```

Only scenario 1 and the small profile are supported. Unsupported scenarios/profiles fail explicitly. Use an isolated local project with exactly one applications worker. The runner briefly stops that worker to prepare its fault case, then starts it. Pending work remains durable. Every run creates a new namespace and reports its run ID. Seed controls fixture values/action sequences; namespace isolates historical money records rather than deleting them. Reports state which invariants were exercised and which remain untested.

Open http://localhost:8080/login with candidate@demo.local / DemoOnly!2026. After sign-in, submit the form and pay the simulated fee. Demo accounts contain synthetic data; the gateway never takes real money. A page reload requires re-login because tokens stay in memory. The candidate fields are immutable after submission for now; photo and amendment workflows are later work.

## Implemented interface map

- PUT /api/v1/me/application: normalised submission, strict fields, repeated identical request is safe.
- GET /api/v1/me/application?examId=...: only authenticated candidate's application.
- POST /api/v1/me/payment-intents: body { examId }, mandatory Idempotency-Key, 202 plus status URL.
- GET /api/v1/me/payment-status?examId=...: unpaid/waived/pending/confirmed/reconciliation_required; review flag is separate from success.
- POST /api/v1/integrations/payment/callback: raw-body HMAC verification, observation ID deduplication, durable confirmation.
- GET /api/v1/admin/payments/{paymentId}/audit: board-admin/finance-only ledger/event/receipt counts.
- POST /api/v1/admin/demo/candidates: local test controls only; board-admin plus explicit environment flag.

Internal simulator /payments routes require its API token. /control/cases, /advance and /observation require a different control token. The proxy does not expose simulator routes. A one-shot provision job creates only the simulator's separate DB; it alone mounts the DB bootstrap administrator secret.

## Verification evidence

Container-only lint/build/typecheck and seven tests pass. Docker startup, scenario 1 (seed 42, run 8a0b1b94-48dc-4a61-b7ce-b5f636f7423f), and browser sign-in -> application -> simulated payment confirmation -> sign-out pass. Browser checks found and fixed missing JavaScript/CSS MIME types in Nginx; static asset caching is disabled locally to recover cached invalid content types. The foundation suite now checks asset MIME types. Remote CI has not run. Unit generation checks payment-state monotonicity; it does not by itself prove database/external exactly-once effects. Scenario 1 includes additional generated real callback actions for that reason.

## Remaining work

No objection refunds, real checkout, payment-provider dispute resolution UI, category verification integration, application amendment flow or production throughput guarantee. Readiness on this milestone is explicit; it does not mean centre allocation, cards, scoring or results work.
