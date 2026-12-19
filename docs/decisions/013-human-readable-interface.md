# ADR 013: Human-readable exam selection and focused portal UI

Status: implemented and verified through scoped live checks and browser inspection. User explicitly requested improving the frontend and removing raw IDs from normal journeys.

## Context and decision

The earlier development screens exposed UUID input boxes, pool keys and implementation-oriented headers. Those helped integration checks but made an examination portal hard to use. Improve the existing React/CSS interface without dependencies, framework changes or new infrastructure.

Applications owns exam names. Add candidate-only GET /me/exams returning the demo exam plus exams in the signed-in candidate's applications (bounded to 100). Do not accept arbitrary candidate IDs. Add board-admin-only GET /admin/source-exams with 50-item keyset pages and an optional UUID cursor, returning exam identity/name, never candidate details. A shared frontend selector uses these names; IDs remain internal request values. Native selects support keyboard access. Repeated synthetic exam names get visible list-position test labels; these are presentation labels, not new domain identifiers.

Remove normal ID inputs and raw centre/session/pool/run keys from the presentation. Translate only documented synthetic centre/session patterns to test labels; unknown keys receive generic labels. Do not invent real centre names, addresses, examination times or registration numbers. Seat number and supported/general section are meaningful candidate-facing information for known fixtures; the final dated admit card remains future work. Permanent official display names and addresses will require owner metadata contracts, not string inference in production.

Use role-based navigation, readable typography, responsive content/form grids, accessible focus/skip navigation, actual loading/empty/error states and a three-step administration workflow. Keep technical health checks behind the administrator UI route. Expose irreversible roster closure with explicit inline acknowledgement. All allocation/payment authorization and state transitions remain server-side. A hidden ID is not an authorization boundary.

## Alternatives and consequences

Merely hiding a UUID input while hardcoding the exam would remove the ability to inspect other real test cohorts. Listing every exam to candidates would disclose irrelevant exams and break ownership expectations. Fetch names from their owning service; do not join the operations and applications databases. Candidate lists have a documented 100-exam cap appropriate to this demo; a longer history needs pagination. Admin catalog paging is bounded and supports more entries. No new runtime dependency is needed.

## Verification

Record actual commands and browser observations in the local tracker. Extend the live allocation checker to assert candidate exam ownership, unauthenticated rejection, admin/candidate role boundaries, invalid cursor rejection and bounded metadata-only catalog shape. Unit tests alone do not establish UI usability or access isolation.

Live verification caught a statement-timeout regression from counting all candidates separately for every catalog entry at assessment scale. The catalog now reads exam metadata only; selected-workflow counts still come from authoritative roster/allocation status. Do not increase request timeouts to mask an unbounded discovery query.

The selected exam is an in-memory UI preference in the existing session provider, shared across application, fee status, seat and admin pages. Signing in/out resets the selection and query cache. Each exam-specific form/workflow remounts on selection changes so pending controls do not carry into a different exam.

Verification completed: host workspace build/lint and 15 unit tests passed; final frontend and container builds plus scoped lint passed. Updated allocation:live-check passed with named catalog auth/ownership/role assertions (run 6772efbd-f117-43df-a936-cbd01f75a94b), including retained large-fixture environment. Browser checked desktop/mobile sign-in, keyboard exam selection, pending/confirmed seat, private-data clearing, application/fee/seat selection continuity, close acknowledgement and the 900000-member published admin view. The first catalog timeout was fixed and is recorded in the local tracker. No full 900k scenario rerun was required for this UI/read-only metadata change; previous scenario evidence is retained.
