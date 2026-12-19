import {expect,test} from 'vitest';
import {computeCohort,evaluate,roundHalfUpCents} from './scoring.js';
test('drop awards full credit, multi-option accepts either, wrong costs one quarter',()=>{
 expect(evaluate(['A','D',null,'C'],[{accepted:['A','B']},{accepted:['B']},{accepted:['A']},{dropped:true}])).toEqual({contributions:[4,-1,0,4],rawQuarterUnits:7,wrong:1});
 expect(roundHalfUpCents(-1.005)).toBe(-101);
});
test('cohort statistics are recomputed for a revision, and zero variance blocks scoring',()=>{
 const rows=(['A','B','C'] as const).map((a,i)=>({candidateId:'c'+i,sessionId:'s',dateOfBirth:'2000-01-01',sheetRevision:1,digest:'d',answers:[a,'C' as const]}));
 const before=computeCohort(rows,[{sessionId:'s',questions:[{accepted:['A']},{accepted:['C']}]}]);
 const after=computeCohort(rows,[{sessionId:'s',questions:[{accepted:['C']},{dropped:true}]}]);
 expect(before.results[0]?.candidateId).toBe('c0');expect(after.results[0]?.candidateId).toBe('c2');
 expect(after.results.map(r=>r.rank)).toEqual([1,2,2]);
 expect(()=>computeCohort(rows,[{sessionId:'s',questions:[{dropped:true},{dropped:true}]}])).toThrow('zero_standard_deviation');
});
