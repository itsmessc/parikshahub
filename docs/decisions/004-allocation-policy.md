# ADR 004: Deterministic constrained allocation

Status: accepted for planning; unimplemented. Fairness policy is an explicit assumption.

Context: district preferences and application time must coexist with ground-floor/scribe constraints, insufficient capacity and centre cancellations. A naive greedy pass can fail even when an assignment exists.

Decision: pin a complete input snapshot, algorithm version and stable tie order. Prioritise candidates needing scarce compatible resources, then preference rounds ordered by application time and candidate ID. Include deterministic matching/repair and a feasibility check. Do not assign outside preferences without an explicit new policy. Reject infeasible activation and report why. Stage large runs, validate all assignments/resources, then activate atomically. Reallocations freeze unaffected assignments.

Alternatives: first-come greedy is simple but may waste compatible capacity. Random allocation harms reproducibility. Silently overfilling or relaxing needs violates invariants. A general optimisation solver is deferred unless tests show a bounded deterministic implementation cannot meet the constraints.

Consequences: policy prioritises accessibility over unconstrained time order; document this tradeoff. Solver performance needs large-data measurement. Cancellation may be infeasible and must expose that honestly.

Verification: stable digests on rerun, concurrent activation attempts, capacity uniqueness, adversarial small graphs checked against a reference feasibility oracle, assessment-scale generated data.
