import { randomUUID } from 'node:crypto';
import type { Express,RequestHandler } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { answerOptions,question,scoredCohort,scoreManifestRows } from '@parikshahub/contracts';
import { bytesDigest,requireAdmin,systemClock,transaction } from '@parikshahub/platform';
import { computeCohort } from '../domain/scoring.js';

const sessionId=z.string().regex(/^[a-z0-9-]{1,80}$/);
const member=z.object({candidateId:z.uuid(),sessionId,dateOfBirth:z.iso.date(),attendance:z.enum(['present','absent']),sheetRevision:z.number().int().min(1).max(100)}).strict();
const roster=z.object({members:z.array(member).min(2).max(500)}).strict().refine(x=>new Set(x.members.map(m=>m.candidateId)).size===x.members.length);
const revision=z.object({version:z.number().int().positive(),reason:z.string().trim().min(3).max(160),rules:z.array(z.object({sessionId,questions:z.array(question).length(150)}).strict()).min(1).max(10)}).strict().refine(x=>new Set(x.rules.map(rule=>rule.sessionId)).size===x.rules.length);
export function scoringRoutes(app:Express,pool:pg.Pool,auth:RequestHandler){
 const prefix='/api/v1/admin/scoring/:examId';
 app.put(prefix+'/synthetic-cohort',auth,requireAdmin,async(req,res)=>{
  if(process.env.LOCAL_DEMO_CONTROLS!=='true'){res.sendStatus(404);return;}
  const examId=z.uuid().parse(req.params.examId);
  const body=roster.parse(req.body);
  const result=await transaction(pool,async db=>{
   await db.query('INSERT INTO scoring_cohorts(exam_id,id,members) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[examId,randomUUID(),JSON.stringify(body.members)]);
   return (await db.query<{id:string;same:boolean}>('SELECT id,members=$2::jsonb AS same FROM scoring_cohorts WHERE exam_id=$1',[examId,JSON.stringify(body.members)])).rows[0]!;
  });
  if(!result.same){res.status(409).json({code:'cohort_already_frozen'});return;}res.json({cohortId:result.id});
 });
 app.post(prefix+'/runs',auth,requireAdmin,async(req,res)=>{
  const examId=z.uuid().parse(req.params.examId),input=revision.parse(req.body);
  const traceId=String(res.locals.traceId);
  const result=await transaction(pool,async db=>{
   const cohort=(await db.query<{id:string;members:unknown}>('SELECT id,members FROM scoring_cohorts WHERE exam_id=$1 FOR UPDATE',[examId])).rows[0];
   if(!cohort)return {code:'cohort_required'};
   const existing=(await db.query<{id:string;version:number;body:unknown}>('SELECT id,version,body FROM scoring_runs WHERE exam_id=$1 ORDER BY version DESC LIMIT 1',[examId])).rows[0];
   if(input.version!==(existing?.version??0)+1)return {code:'next_version_required'};
   const members=roster.parse({members:cohort.members}).members.filter(x=>x.attendance==='present');
   const data=await db.query<{candidate_id:string;session_id:string;revision:number;digest:string;answers:unknown}>(
    'SELECT s.candidate_id,s.session_id,s.revision,s.digest,s.answers FROM sheet_versions s JOIN jsonb_to_recordset($2::jsonb) AS m("candidateId" uuid,"sessionId" text,"sheetRevision" int) ON s.candidate_id=m."candidateId" AND s.session_id=m."sessionId" AND s.revision=m."sheetRevision" WHERE s.exam_id=$1',
    [examId,JSON.stringify(members)]);
   if(data.rowCount!==members.length)return {code:'unresolved_required_sheets'};
   const joined=new Map(data.rows.map(r=>[r.candidate_id,r]));
   const rows=members.map(x=>{const r=joined.get(x.candidateId)!;return {...x,digest:r.digest,answers:answerOptions.parse(r.answers)};});
   let scores;try{scores=computeCohort(rows,input.rules);}
   catch(error){return {code:error instanceof Error?error.message:'score_failed'};}
   const manifestDigest=bytesDigest(Buffer.from(scoreManifestRows(scores.results)));
   const id=randomUUID(),eventId=randomUUID();
   const event=scoredCohort.parse({eventId,type:'scoring.run-completed',schemaVersion:1,aggregateType:'scoring-run',aggregateId:id,aggregateVersion:1,
    occurredAt:systemClock.now().toISOString(),traceId,correlationId:examId,causationId:traceId,producer:'assessment',
    payload:{examId,version:input.version,reason:input.reason,policyVersion:1,cohortId:cohort.id,expectedCount:members.length,manifestDigest,rules:input.rules,...scores}});
   await db.query('INSERT INTO scoring_runs VALUES($1,$2,$3,$4)',[id,examId,input.version,event.payload]);
   await db.query('INSERT INTO outbox(event_id,body) VALUES($1,$2)',[eventId,event]);
   await db.query('INSERT INTO event_history(event_id,body) VALUES($1,$2)',[eventId,event]);
   return {id,version:input.version,count:members.length,manifestDigest};
  });
  if('code'in result){res.status(409).json(result);return;}res.status(202).json(result);
 });
}
