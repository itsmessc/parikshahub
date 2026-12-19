import { expect,test } from 'vitest';
import { rosterPageDigest,rosterManifestDigest } from './roster-digest.js';
import { rosterMemberSchema } from '@parikshahub/contracts';
const member={id:'00000000-0000-4000-a000-000000000001',candidateId:'00000000-0000-4000-a000-000000000002',appliedAt:'2026-12-05T04:30:00.000Z',preferences:[1,2,3],groundFloor:true,scribe:false};
test('source page identity covers accessibility and preference facts, not JSON key order',()=>{
 const parsed=rosterMemberSchema.parse(member);
 expect(rosterPageDigest([parsed])).toBe(rosterPageDigest([{scribe:false,groundFloor:true,preferences:[1,2,3],appliedAt:member.appliedAt,candidateId:member.candidateId,id:member.id}]));
 expect(rosterPageDigest([parsed])).not.toBe(rosterPageDigest([{...parsed,scribe:true}]));
 expect(rosterPageDigest([parsed])).not.toBe(rosterPageDigest([{...parsed,preferences:[3,2,1]}]));
});
test('manifest identity distinguishes omitted and reordered pages',()=>{
 const a=rosterPageDigest([member]),b=rosterPageDigest([{...member,scribe:true}]);
 expect(rosterManifestDigest([a,b])).not.toBe(rosterManifestDigest([b,a]));
 expect(rosterManifestDigest([a,b])).not.toBe(rosterManifestDigest([a]));
});
