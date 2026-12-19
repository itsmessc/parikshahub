# ADR 014: Versioned admit-card artifacts and frozen document inputs

Status: implementation in progress, no scenario 4 pass claimed.

## Decision

Implement the minimum admit-card path before sheet/scoring work. Operations owns card runs, candidate jobs, credential status and object metadata. A separate card worker processes durable broker batches; PostgreSQL manifests and per-item fences survive process death. Source profiles are fetched in bounded pages through a scoped applications-owned internal API, never by reading its database. A roster must be sealed and match the active allocation. Initial photos are immutable after roster closure; photo replacement/urgent regeneration is a later Strong scenario.

Applications owns initial photo intents, their private objects and profile facts. A bounded validated PNG/JPEG upload creates a durable intent; its worker writes/verifies the object before committing readiness. Normal card preparation blocks on a missing/pending photo. The local demonstration flag explicitly permits a deterministic synthetic portrait for candidates without an uploaded photo, including existing bulk fixtures. Every document pins the photo mode/version, candidate name, allocation and template version. No real photograph is invented or claimed.

Operations requires explicit administrator-entered centre/session names, venue addresses and UTC schedules before documents can be generated. Test-only API controls may seed clearly labelled synthetic venue/session data. The card template pins that configuration. No real address or examination time is guessed from an identifier.

Use pdf-lib 1.17.1 for PDF creation/image embedding, qrcode 1.5.4 for standard QR generation, pngjs 7.0.0 for seeded synthetic PNG test portraits, and AWS SDK S3 client 3.1180.0 for authenticated SeaweedFS object operations. Each dependency has a concrete document/storage requirement; hand-writing PDF, QR or request signing is unnecessary. Template v1 uses built-in Latin text fonts; unsupported names fail visibly instead of silently dropping glyphs. Broader script/font support remains an explicit limitation.

Objects use deterministic content-addressed private keys. Rendering, object writes and database state cannot be atomic. A job renders from pinned inputs, writes and reads back bytes to verify the digest, then commits ready metadata under its lease. Retrying converges on the same artifact; a crash after upload leaves recoverable unreferenced bytes, never a falsely ready row. Downloads authenticate ownership and verify stored bytes. Public QR returns validity only and checks the authoritative credential status and active allocation.

QR tokens contain no personal details. They are authenticated using the established Node HMAC implementation and a generated operations-only key. The QR URL uses a browser fragment; the public page sends the token in a POST body so proxy access logs do not record the token in a URL. No tokens, images or personal data go into application logs. Revocation is authoritative in PostgreSQL.

Object credentials are scoped to each owner's bucket. Operations may read the applications photo bucket through the explicit profile artifact contract; it cannot write it. Storage stays internal and anonymous access is denied. Increase the local SeaweedFS volume allowance from the foundation's ~500 MB toy limit for real document artifacts; actual disk/runtime evidence must be measured, not estimated as a benchmark.

## Alternatives and verification

Synchronous PDF download generation loses durable progress and makes retries ambiguous. Direct database access breaks ownership. One event per 900000 card would unnecessarily bottleneck the existing relay; durable bounded batch jobs plus a complete manifest provide item identity without pretending queue depth proves completeness. Individual completed cards can be downloaded while the bulk manifest remains in progress; only the complete manifest earns run-ready status.

Verify deterministic PDFs, photo validation, role/ownership boundaries, public validity privacy, private storage denial, immutable re-request identity and actual worker kill/recovery. Run reduced checks before assessment-scale scenario 4. Record observed results and limits in scenarios.md and the ignored tracker.

Dependency maturity check rejected the newest S3 SDK release. Chose the older available 3.1180.0 without weakening pnpm release-age policy.

Use jsqr 1.4.0 as a development-only independent QR decoder to verify generated symbols, rather than trusting the encoder to validate itself.
