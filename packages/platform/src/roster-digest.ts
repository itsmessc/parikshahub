import { createHash } from 'node:crypto';
import type { RosterMember } from '@parikshahub/contracts';
export function rosterPageDigest(members:readonly RosterMember[]){const h=createHash('sha256');for(const m of members)h.update(JSON.stringify([m.id,m.candidateId,m.appliedAt,m.preferences,m.groundFloor,m.scribe])+'\n');return h.digest('hex');}
export function rosterManifestDigest(digests:readonly string[]){return createHash('sha256').update(digests.map(x=>x+'\n').join('')).digest('hex');}
