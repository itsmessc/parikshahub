import { createHash } from 'node:crypto';

export const allocationPolicyVersion = 'deterministic-matching-v1';
export type Applicant = {
  id: string; appliedAt: string; preferences: number[]; eligible: boolean;
  groundFloor: boolean; scribe: boolean;
};
// Each pool represents disjoint physical seats with the same accessibility features.
// A scribe-enabled seat reserves one scribe resource for that session.
export type SeatPool = {
  id: string; centreId: string; sessionId: string; district: number;
  capacity: number; groundFloor: boolean; scribe: boolean;
};
export type Assignment = { candidateId: string; poolId: string; seatNumber: number };
export type Allocation = {
  status: 'complete'; policyVersion: string; inputDigest: string; assignmentDigest: string;
  assignments: Assignment[]; excludedCount: number;
} | {
  status: 'infeasible'; policyVersion: string; inputDigest: string;
  failure: { candidateId: string; reachableCandidates: number; reachableCapacity: number };
  assignments: []; excludedCount: number;
};
const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
const scarcity = (value: { groundFloor: boolean; scribe: boolean }) => Number(value.groundFloor) + Number(value.scribe);

function validate(applicants: readonly Applicant[], pools: readonly SeatPool[]) {
  const candidateIds = new Set<string>(); const poolIds = new Set<string>();
  const totals = new Map<string, number>();
  const districts = new Map<string, number>();
  for (const item of applicants) {
    if (!item.id || candidateIds.has(item.id)) throw new Error('Duplicate or empty candidate ID');
    candidateIds.add(item.id);
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(item.appliedAt) || !Number.isFinite(Date.parse(item.appliedAt))) throw new Error('Application time must be explicit UTC');
    if (item.preferences.length !== 3 || new Set(item.preferences).size !== 3 || item.preferences.some(x => !Number.isInteger(x) || x < 1 || x > 30)) throw new Error('Three distinct district preferences required');
  }
  for (const item of pools) {
    if (!item.id || poolIds.has(item.id) || !item.centreId || !item.sessionId) throw new Error('Invalid or duplicate seat pool identity');
    poolIds.add(item.id);
    if (!Number.isSafeInteger(item.capacity) || item.capacity < 0 || item.capacity > 1200) throw new Error('Invalid seat capacity');
    if (!Number.isInteger(item.district) || item.district < 1 || item.district > 30) throw new Error('Invalid district');
    if (districts.has(item.centreId) && districts.get(item.centreId) !== item.district) throw new Error('A centre must belong to one district');
    districts.set(item.centreId, item.district);
    const key = JSON.stringify([item.centreId, item.sessionId]);
    const total = (totals.get(key) ?? 0) + item.capacity;
    if (total > 1200) throw new Error('Centre/session exceeds 1200 seats');
    totals.set(key, total);
  }
}

export function allocate(applicants: readonly Applicant[], seatPools: readonly SeatPool[]): Allocation {
  validate(applicants, seatPools);
  const pools = [...seatPools].sort((a, b) => compare(a.id, b.id));
  const canonical = [...applicants].sort((a, b) => compare(a.id, b.id));
  const hash = createHash('sha256').update(`${allocationPolicyVersion}\n`);
  for (const pool of pools) hash.update(JSON.stringify([pool.id, pool.centreId, pool.sessionId, pool.district, pool.capacity, pool.groundFloor, pool.scribe]) + '\n');
  for (const item of canonical) hash.update(JSON.stringify([item.id, new Date(item.appliedAt).toISOString(), item.preferences, item.eligible, item.groundFloor, item.scribe]) + '\n');
  const inputDigest = hash.digest('hex');
  const candidates = canonical.filter(item => item.eligible).sort((a, b) => scarcity(b) - scarcity(a) || Date.parse(a.appliedAt) - Date.parse(b.appliedAt) || compare(a.id, b.id));
  const excludedCount = applicants.length - candidates.length;
  const members = pools.map(() => new Set<number>());
  const assigned = new Int32Array(candidates.length).fill(-1);
  // Share compatibility lists among candidates with identical preferences/needs.
  const options = new Map<string, number[]>();
  function choices(index: number): number[] {
    const candidate = candidates[index]!;
    const key = `${candidate.preferences.join(',')}:${Number(candidate.groundFloor)}:${Number(candidate.scribe)}`;
    let result = options.get(key);
    if (!result) {
      result = pools.map((pool, i) => ({ pool, i })).filter(({ pool }) => candidate.preferences.includes(pool.district) && (!candidate.groundFloor || pool.groundFloor) && (!candidate.scribe || pool.scribe))
        .sort((a, b) => candidate.preferences.indexOf(a.pool.district) - candidate.preferences.indexOf(b.pool.district) || scarcity(a.pool) - scarcity(b.pool) || compare(a.pool.centreId, b.pool.centreId) || compare(a.pool.sessionId, b.pool.sessionId) || compare(a.pool.id, b.pool.id)).map(item => item.i);
      options.set(key, result);
    }
    return result;
  }
  function place(candidate: number, pool: number) {
    const old = assigned[candidate]!;
    if (old >= 0) members[old]!.delete(candidate);
    members[pool]!.add(candidate); assigned[candidate] = pool;
  }
  // Reserve scarce resources first; within each need tier process district preference
  // rounds, then application time/ID. Repair below can change provisional preferences
  // only when otherwise a candidate would have no feasible seat.
  for (let tier = 2; tier >= 0; tier--) for (let preference = 0; preference < 3; preference++) {
    for (let index = 0; index < candidates.length; index++) {
      if (assigned[index]! >= 0 || scarcity(candidates[index]!) !== tier) continue;
      const direct = choices(index).find(pool => pools[pool]!.district === candidates[index]!.preferences[preference] && members[pool]!.size < pools[pool]!.capacity);
      if (direct !== undefined) place(index, direct);
    }
  }
  for (let root = 0; root < candidates.length; root++) {
    if (assigned[root]! >= 0) continue;
    const direct = choices(root).find(index => members[index]!.size < pools[index]!.capacity);
    if (direct !== undefined) { place(root, direct); continue; }
    // Breadth-first augmenting path: move existing candidates only if needed for feasibility.
    // Iterative traversal avoids recursion depth failures on long displacement chains.
    const queue = [root]; const seenPools = new Set<number>();
    const parent = new Map<number, { candidate: number; pool: number }>();
    const seenCandidates = new Set<number>([root]);
    let repaired = false;
    for (let cursor = 0; cursor < queue.length && !repaired; cursor++) {
      const current = queue[cursor]!;
      for (const pool of choices(current)) {
        if (seenPools.has(pool)) continue;
        seenPools.add(pool);
        if (members[pool]!.size < pools[pool]!.capacity) {
          let candidate = current; let target = pool;
          while (true) {
            place(candidate, target);
            const previous = parent.get(candidate);
            if (!previous) break;
            candidate = previous.candidate; target = previous.pool;
          }
          repaired = true; break;
        }
        for (const occupant of members[pool]!) {
          if (seenCandidates.has(occupant)) continue;
          seenCandidates.add(occupant); parent.set(occupant, { candidate: current, pool }); queue.push(occupant);
        }
      }
    }
    if (!repaired) return { status: 'infeasible', policyVersion: allocationPolicyVersion, inputDigest, excludedCount, assignments: [], failure: { candidateId: candidates[root]!.id, reachableCandidates: seenCandidates.size, reachableCapacity: [...seenPools].reduce((sum, index) => sum + pools[index]!.capacity, 0) } };
  }
  const assignments: Assignment[] = [];
  // Number physical seats only after matching is complete; provisional moves cannot duplicate seats.
  for (let pool = 0; pool < pools.length; pool++) {
    const occupants = [...members[pool]!].sort((a, b) => compare(candidates[a]!.id, candidates[b]!.id));
    for (let seat = 0; seat < occupants.length; seat++) assignments.push({ candidateId: candidates[occupants[seat]!]!.id, poolId: pools[pool]!.id, seatNumber: seat + 1 });
  }
  assignments.sort((a, b) => compare(a.candidateId, b.candidateId));
  const outputHash = createHash('sha256').update(`${allocationPolicyVersion}\n${inputDigest}\n`);
  for (const item of assignments) outputHash.update(JSON.stringify([item.candidateId, item.poolId, item.seatNumber]) + '\n');
  return { status: 'complete', policyVersion: allocationPolicyVersion, inputDigest, assignmentDigest: outputHash.digest('hex'), assignments, excludedCount };
}
