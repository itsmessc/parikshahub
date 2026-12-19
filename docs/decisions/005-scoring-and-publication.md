# ADR 005: Immutable scoring cohorts and release revisions

Status: accepted for planning; unimplemented. Statistical conventions are assumptions.

Context: revised keys and normalisation can change marks/ranks across the cohort; publication must be complete, embargoed and reproducible.

Decision: raw quarter-mark integers; immutable sheet/key/policy versions; population statistics from a pinned eligible present resolved cohort; pooled overall statistics; stable computation and decimal half-up final rounding. Rank rounded marks with stated tie policy. Empty/zero-SD required cohorts block release. Persist provenance and immutable numbered revisions. Prepare serving rows before activating; every serving path checks release time and readiness. Retain history/artifacts sufficient for exact rebuild.

Alternatives: mutating scores loses provenance. Publishing queue-count-based completion misses absent work. Calculating scores at lookup couples availability to scoring. A cached public flag can leak staged results or prolong revocation.

Consequences: multiple revisions consume storage; unresolved required reviews can miss the announced time. Correctness wins, with an explicit blocked release and alert. A correction can change normalised marks beyond the sheets whose raw marks changed.

Verification: golden scoring examples, degenerate cohorts, revised key, worker crash, before/at/after clock tests, scoring shutdown during lookups, exact replay digest.
