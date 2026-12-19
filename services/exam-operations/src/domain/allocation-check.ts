import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { allocate, type Applicant, type SeatPool } from './allocation.js';

const args = process.argv.slice(2);
const profile = args.includes('--profile') ? args[args.indexOf('--profile') + 1] : 'small';
if (!profile || !['small', 'assessment'].includes(profile)) throw new Error('Use --profile small or --profile assessment');
const count = profile === 'assessment' ? 900000 : 3000;
const seed = args.includes('--seed') ? Number(args[args.indexOf('--seed') + 1]) : 42;
if (!Number.isSafeInteger(seed)) throw new Error('Seed must be an integer');
const pools: SeatPool[] = [];
for (let centre = 0; centre < 450; centre++) for (let session = 0; session < 3; session++) {
  for (const [kind, capacity, groundFloor, scribe] of [
    ['general', 640, false, false], ['ground', 80, true, false], ['ground-scribe', 80, true, true],
  ] as const) pools.push({ id: `${centre}:${session}:${kind}`, centreId: String(centre).padStart(3, '0'), sessionId: `session-${session + 1}`, district: centre % 30 + 1, capacity, groundFloor, scribe });
}
const candidates: Applicant[] = Array.from({ length: count }, (_, i) => {
  const first = ((i + (seed >>> 0)) % 30);
  // Vary needs independently from district: modulo on i itself correlates with i % 30.
  const group = Math.floor(i / 30);
  return { id: `candidate-${String(i).padStart(7, '0')}`, appliedAt: '2026-12-05T10:00:00Z', preferences: [first + 1, (first + 1) % 30 + 1, (first + 2) % 30 + 1], eligible: true, groundFloor: group % 10 === 0, scribe: group % 20 === 0 };
});
function checkedRun(reverse: boolean) {
  const start = performance.now();
  const result = allocate(reverse ? [...candidates].reverse() : candidates, reverse ? [...pools].reverse() : pools);
  assert.equal(result.status, 'complete');
  if (result.status !== 'complete') throw new Error('Fixture unexpectedly infeasible');
  assert.equal(result.assignments.length, count);
  const poolMap = new Map(pools.map(x => [x.id, x]));
  const used = new Map<string, number>();
  let previous = '';
  for (const item of result.assignments) {
    assert.ok(item.candidateId > previous); previous = item.candidateId;
    const index = Number(item.candidateId.slice('candidate-'.length));
    const applicant = candidates[index]!; const pool = poolMap.get(item.poolId)!;
    assert.ok(applicant.preferences.includes(pool.district));
    assert.ok(!applicant.groundFloor || pool.groundFloor); assert.ok(!applicant.scribe || pool.scribe);
    assert.ok(item.seatNumber >= 1 && item.seatNumber <= pool.capacity);
    // Solver numbers occupants consecutively in candidate order inside each pool.
    assert.equal(item.seatNumber, (used.get(pool.id) ?? 0) + 1); used.set(pool.id, item.seatNumber);
  }
  return { inputDigest: result.inputDigest, assignmentDigest: result.assignmentDigest, milliseconds: Math.round(performance.now() - start) };
}
const first = checkedRun(false); const second = checkedRun(true);
assert.equal(first.inputDigest, second.inputDigest); assert.equal(first.assignmentDigest, second.assignmentDigest);
console.log(JSON.stringify({ status: 'passed', scope: 'allocation algorithm only; not live scenario 2', profile, seed, candidates: count, centres: 450, sessions: 3, first, second, peakRssMiB: Math.round(process.resourceUsage().maxRSS / 1024), limitations: 'Generous-capacity synthetic fixture. Does not benchmark worst-case augmenting paths or validate DB/queue activation.' }, null, 2));
