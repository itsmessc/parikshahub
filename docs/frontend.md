# Frontend design

Status: foundation status, login, candidate application and simulated fee-status screens are implemented and browser-verified. Allocation admin and candidate-seat screens are also implemented and browser-verified; other exam screens below remain proposed. The UI exposes real server state, not optimistic claims about money, allocation or results.

## Structure and tools

React + Vite + TypeScript, React Router for routes, TanStack Query for server state and bounded polling, native semantic controls with plain CSS. Zod schemas are shared through packages/contracts. Add a form/UI library only when a concrete repeated need justifies it.

```text
apps/web/src/
  app/             router, providers, authentication bootstrap
  features/
    application/   forms, payment status, photo
    admit-card/    progress, current card, download
    results/       release state, marks, revision explanations
    objections/    question, payment and review status
    administration/ centres, runs, keys, publication readiness
    review/        quarantined sheets and human decisions
    finance/       uncertain payments and refunds
    departments/   current selections and revision acknowledgement
  shared/          API client, accessible controls, error/status components
```

Features use typed API clients, not broker connections. Server state belongs in Query; local form state stays local. Do not introduce Redux or another global store by default.

## Routes and access

| Route | Audience | Behavior |
| --- | --- | --- |
| /login | Demo users | Role-specific seeded accounts; generic safe login errors |
| /candidate/application | Candidate | Profile, preferences, accessibility, waiver and application status |
| /candidate/payment | Candidate | Start/reuse payment intent; pending/reconciliation/confirmed status |
| /candidate/admit-card | Candidate | Current card state, reason for regeneration, authorised download |
| /candidate/results | Candidate | Embargo/blocked/published state, marks and revision history |
| /candidate/objections | Candidate | Provisional key, objection payment and outcome; later milestone |
| /admin/centres | Board admin | Capacities and feasibility; no unsafe in-place edits |
| /admin/runs | Board admin | Allocation/generation/scoring progress and failed tasks |
| /admin/keys | Board admin | Draft/final key versions and rescore requests |
| /admin/publication | Board admin | Readiness blockers, scheduled release, revision reason |
| /review/sheets | Reviewer | Assigned review tasks and audited resolution |
| /finance | Finance | Payment/refund reconciliation exceptions |
| /department | Department | Own selections, revisions and delivery state |
| /verify/:token | Public | Valid/invalid/unavailable only; no candidate personal data |

Routes are the full proposed map, not an instruction to implement every screen before minimum scenarios pass. Minimal candidate, admin and reviewer flows come first; finance and department screens can initially be plain tables backed by real APIs.

## Rules for reliable behavior

- Readiness and progress come from durable server status. Never show invented percentages or treat 202 as completed.
- Payment timeout displays pending/reconciliation and reuses the existing intent; it does not encourage a second charge.
- Admit-card download remains unavailable while queued/generating; bounded polling backs off, stops in background tabs, and respects Retry-After.
- Photo replacement explains that the prior card becomes invalid and a new version is queued. Do not keep a stale download button active.
- Publication countdown is informational only. Only the server authorises visibility. Never ship staged result data to the browser before release.
- Results show revision number, reason, key version, raw/normalised marks and a readable change explanation. Never silently replace a displayed revision.
- Use loading, empty, pending, failed, unavailable and forbidden states. A failed poll does not mean the underlying business job failed.
- Cancel/ignore stale requests when the user changes candidate/session context. Clear query cache on logout/account switch to prevent cross-user leakage.
- Invalidate only relevant query keys. Do not optimistically update money, seats, result publication or validity.
- Access tokens stay in memory for the first demo. Re-login on refresh is acceptable; secrets are never placed in frontend environment variables.
- Server enforces all roles/ownership; hiding a button is not authorization.
- Every form has labels, keyboard access, visible focus, validation messages and responsive layout. Announce status changes accessibly without incessant polling announcements.

## Frontend verification

Meaningful browser checks cover candidate A attempting candidate B's resource, pending payment, queued-to-ready card, superseded card, embargo boundary, revision explanation, server failure/retry, and account-switch cache isolation. Use real APIs for end-to-end acceptance; mocks are limited to focused component states.

## User-facing interface pass

The user requested a UI improvement after the allocation milestone. ADR013 records the reason. The same React/vanilla-CSS stack now provides a responsive portal shell, role-specific navigation, split sign-in layout, grouped application fields, a three-step allocation workflow and a readable seat summary. No display framework, font download or infrastructure was added.

Normal journeys select exam names from the applications owner rather than typing UUIDs. Candidate catalog results contain only the shared demo examination and exams belonging to that candidate; the admin catalog is role-protected and keyset-paginated. Internal IDs remain API values, never ownership authority. No raw run/pool/centre UUID is shown as ordinary product copy. Known synthetic centre/session patterns get explicit test labels; no real venue address or dated schedule is invented. Exam names that are duplicated in fixture data get numbered test labels in the selector. Permanent official centre metadata belongs to later owner contracts.

System health lives at /system and appears only in administrator navigation. The backend health probes retain their existing diagnostic behavior. Closing the roster requires an explicit acknowledgement in the UI; server checks remain authoritative. Switching exam remounts allocation controls, clearing stale run/mutation context. No claim of a complete application-to-results journey is made.

## Admit-card demonstration

- Candidate: select an owned examination, open My seat or Admit card, wait for ready, then download the authenticated PDF. The view differentiates pending, unavailable, failed and revoked status.
- Board administrator: open Admit cards, choose a synthetic examination with an active sealed-roster allocation, and use the demo-only settings and run controls. The screen polls the authoritative run counts.
- Public QR: the credential comes from the URL fragment and is posted to the verification API. Verification renders a status only, never candidate identity. A verifier transport failure is not labelled an invalid card.
- Browser smoke after the final frontend image rebuild remains separate from build and API verification.
