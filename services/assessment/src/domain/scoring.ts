import { type z } from 'zod';
import { type question,type option } from '@parikshahub/contracts';
type Question=z.infer<typeof question>;
type Option=z.infer<typeof option>;
type Row={candidateId:string;sessionId:string;dateOfBirth:string;sheetRevision:number;digest:string;answers:(Option|null)[]};
type Session={sessionId:string;questions:Question[]};
export function evaluate(answers:(Option|null)[],questions:Question[]){
 if(answers.length!==questions.length)throw new Error('answer_count_mismatch');
 const contributions=questions.map((q,i)=>'dropped'in q?4:answers[i]===null?0:q.accepted.includes(answers[i]!)?4:-1);
 return {contributions,rawQuarterUnits:contributions.reduce<number>((sum,n)=>sum+n,0),wrong:contributions.filter(x=>x===-1).length};
}
function stats(numbers:number[]){
 if(numbers.length===0)throw new Error('empty_cohort');
 const mean=numbers.reduce((sum,x)=>sum+x,0)/numbers.length;
 const sd=Math.sqrt(numbers.reduce((sum,x)=>sum+(x-mean)**2,0)/numbers.length);
 if(sd===0)throw new Error('zero_standard_deviation');
 return {count:numbers.length,mean,sd};
}
export function roundHalfUpCents(value:number){
 // Round decimal marks to hundredths. Guard against float error at a half-cent.
 const magnitude=Math.abs(value)*100;
 return Math.sign(value)*Math.floor(magnitude+0.5+Number.EPSILON*Math.max(1,magnitude)*4);
}
export function computeCohort(rows:Row[],rules:Session[]){
 const keyByShift=new Map(rules.map(x=>[x.sessionId,x.questions]));
 const evaluated=rows.map(row=>{
  const questions=keyByShift.get(row.sessionId);
  if(!questions)throw new Error('missing_shift_key');
  return {...row,...evaluate(row.answers,questions)};
 });
 const overall=stats(evaluated.map(x=>x.rawQuarterUnits/4));
 const shifts=Object.fromEntries(rules.map(rule=>[rule.sessionId,stats(evaluated.filter(x=>x.sessionId===rule.sessionId).map(x=>x.rawQuarterUnits/4))]));
 const ranked=evaluated.map(row=>{
  const shift=shifts[row.sessionId]!;
  return {...row,normalisedCents:roundHalfUpCents((row.rawQuarterUnits/4-shift.mean)/shift.sd*overall.sd+overall.mean)};
 }).sort((a,b)=>b.normalisedCents-a.normalisedCents||a.wrong-b.wrong||a.dateOfBirth.localeCompare(b.dateOfBirth)||a.candidateId.localeCompare(b.candidateId));
 let rank=0;
 const results=ranked.map((row,i)=>{
  const prior=ranked[i-1];
  if(!prior||row.normalisedCents!==prior.normalisedCents||row.wrong!==prior.wrong||row.dateOfBirth!==prior.dateOfBirth)rank=i+1;
  return {candidateId:row.candidateId,sessionId:row.sessionId,sheetRevision:row.sheetRevision,digest:row.digest,contributions:row.contributions,rawQuarterUnits:row.rawQuarterUnits,normalisedCents:row.normalisedCents,wrong:row.wrong,rank};
 });
 return {overall,shifts,results};
}
