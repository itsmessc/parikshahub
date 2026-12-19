# ADR 006: External effects, notification guarantees and privacy

Status: accepted for planning; unimplemented.

Context: gateway timeouts, silent notification drops, public QR checks and superseded documents create boundaries local transactions cannot control.

Decision: stable provider idempotency keys, immutable observations and reconciliation. Simulator contracts expose payment/refund query and message delivery evidence. No universal exactly-once vendor claim. Plan multiple notification channels to meet 500/s; acceptance is not delivery. Public QR checks use an opaque signed token and authoritative current status, with no personal data; authority failure returns unavailable. APIs enforce candidate ownership and scoped roles. Private short-lived object access and in-memory frontend tokens are the initial baseline.

Alternatives: retrying uncertain effects with new IDs duplicates charges/messages. SMS-only delivery misses the deadline. Self-contained offline QR signatures cannot instantly reflect revocation. Public object URLs leak candidate documents.

Consequences: vendor assumptions must be disclosed and tested. Offline copies cannot be erased; online verification is authoritative. Some uncertain deliveries remain unresolved until evidence/fallback succeeds. Basic demo re-login on page reload is accepted.

Verification: duplicate gateway calls, conflicting status, receipt delay/drop, fallback, shared vendor rate limit, revoked QR during projection lag, cross-candidate resource access, logs/URL privacy checks.
