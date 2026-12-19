# ADR 007: Plain frontend and evidence-driven verification

Status: accepted for planning; unimplemented.

Context: assessment prioritises core correctness over screens and permits incomplete scope. The candidate must understand all generated implementation.

Decision: React Router + TanStack Query, semantic controls and simple CSS; no new global state/UI framework initially. Minimum scenarios precede Strong. Use Vitest for domain/integration checks, fast-check for generated action sequences, Playwright for critical browser authorization/state flows, k6 for result load, and a containerised seeded scenario runner against live APIs.

Alternatives: UI-first development consumes time without proving invariants. Mock-only tests do not demonstrate failure recovery. Large benchmark claims without resource/scale evidence are misleading.

Consequences: plain but useful UI; tests must be carefully layered to avoid redundancy. Large-scale runs are explicit, potentially expensive profiles. Dependencies and contract versions must be verified at implementation time.

Verification: candidate completes the basic journey, real worker kill tests pass, random failures reproduce by seed, load evidence states exact environment and scale, candidate can explain a slice before extending it.
