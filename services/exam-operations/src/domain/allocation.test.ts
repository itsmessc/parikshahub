import { expect, test } from 'vitest';
import { allocate, type Applicant, type SeatPool } from './allocation.js';
const candidate = (id: string, preferences = [1, 2, 3]): Applicant => ({ id, preferences, appliedAt: '2026-12-05T10:00:00Z', eligible: true, groundFloor: false, scribe: false });
const pool = (id: string, district: number, capacity = 1): SeatPool => ({ id, centreId: id, sessionId: 'session-1', district, capacity, groundFloor: false, scribe: false });

// Independent exhaustive reference: enumerate physical seats/possibilities on tiny inputs.
function feasible(candidates: Applicant[], pools: SeatPool[]): boolean {
  const seats = pools.flatMap(item => Array.from({ length: item.capacity }, () => item));
  function visit(index: number, occupied: Set<number>): boolean {
    if (index === candidates.length) return true;
    const item = candidates[index]!;
    for (let seat = 0; seat < seats.length; seat++) {
      const target = seats[seat]!;
      if (occupied.has(seat) || !item.preferences.includes(target.district) || (item.groundFloor && !target.groundFloor) || (item.scribe && !target.scribe)) continue;
      occupied.add(seat); if (visit(index + 1, occupied)) return true; occupied.delete(seat);
    }
    return false;
  }
  return visit(0, new Set());
}
test('repairs a greedy dead end, without assigning outside preferences', () => {
  const result = allocate([candidate('early', [1, 2, 3]), candidate('later', [1, 4, 5])], [pool('a', 1), pool('b', 2)]);
  expect(result.status).toBe('complete');
  expect(result.assignments).toEqual([{ candidateId: 'early', poolId: 'b', seatNumber: 1 }, { candidateId: 'later', poolId: 'a', seatNumber: 1 }]);
});
test('does not relax accessibility or activate partial infeasible allocations', () => {
  const result = allocate([{ ...candidate('needs-both'), groundFloor: true, scribe: true }], [pool('upstairs', 1)]);
  expect(result.status).toBe('infeasible'); expect(result.assignments).toEqual([]);
});
test('input order and retry do not affect seat identities, and ineligible candidates receive no seat', () => {
  const input = [candidate('a'), candidate('b'), { ...candidate('unpaid'), eligible: false }];
  const pools = [pool('x', 1), pool('y', 2)];
  expect(allocate(input, pools)).toEqual(allocate([...input].reverse(), [...pools].reverse()));
  expect(allocate(input, pools).excludedCount).toBe(1);
});
test('generated tiny cases agree with independent exhaustive feasibility and obey capacity/accessibility', () => {
  let seed = 2026;
  const next = (limit: number) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed >>> 8) % limit; };
  for (let run = 0; run < 250; run++) {
    const pools = Array.from({ length: 4 }, (_, i) => ({ ...pool(`p${i}`, i + 1, next(3)), groundFloor: !!next(2), scribe: !!next(2) }));
    const candidates = Array.from({ length: next(6) }, (_, i) => ({ ...candidate(`c${i}`, next(2) ? [1, 2, 3] : [2, 3, 4]), groundFloor: !!next(2), scribe: !!next(2) }));
    const result = allocate(candidates, pools);
    expect(result.status === 'complete').toBe(feasible(candidates, pools));
    if (result.status !== 'complete') continue;
    expect(result.assignments).toHaveLength(candidates.length);
    expect(new Set(result.assignments.map(x => `${x.poolId}:${x.seatNumber}`)).size).toBe(candidates.length);
    for (const assignment of result.assignments) {
      const applicant = candidates.find(x => x.id === assignment.candidateId)!;
      const target = pools.find(x => x.id === assignment.poolId)!;
      expect(assignment.seatNumber).toBeLessThanOrEqual(target.capacity);
      expect(applicant.preferences).toContain(target.district);
      expect(!applicant.groundFloor || target.groundFloor).toBe(true);
      expect(!applicant.scribe || target.scribe).toBe(true);
    }
    expect(allocate([...candidates].reverse(), [...pools].reverse())).toEqual(result);
  }
});
test('invalid identity/capacity inputs fail explicitly', () => {
  expect(() => allocate([candidate('same'), candidate('same')], [])).toThrow(/Duplicate/);
  expect(() => allocate([], [pool('negative', 1, -1)])).toThrow(/capacity/);
  expect(() => allocate([{ ...candidate('local-time'), appliedAt: '2026-12-05T10:00:00' }], [])).toThrow(/UTC/);
});
test('a later first preference is considered before an earlier second preference within the same need tier', () => {
  const result = allocate([candidate('a', [1, 2, 3]), candidate('b', [2, 3, 4])], [pool('district-2', 2), pool('district-3', 3)]);
  expect(result.status).toBe('complete');
  expect(result.assignments.find(x => x.candidateId === 'b')?.poolId).toBe('district-2');
});
