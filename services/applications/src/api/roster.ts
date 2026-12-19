import { randomUUID } from 'node:crypto';
import type { Express,RequestHandler } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { requireAdmin,transaction } from '@parikshahub/platform';
export function rosterRoutes(app:Express,pool:pg.Pool,auth:RequestHandler){
 app.get('/api/v1/admin/source-exams',auth,requireAdmin,async(req,res)=>{
  const cursor=z.uuid().optional().parse(req.query.cursor);
  const rows=await pool.query(`SELECT id,name FROM exams
   WHERE ($1::uuid IS NULL OR id>$1) ORDER BY id LIMIT 51`,[cursor??null]);
  const exams=rows.rows.slice(0,50);res.json({exams,nextCursor:rows.rows.length>50?exams[exams.length-1]!.id:null});
 });
 app.post('/api/v1/admin/demo/exams/:examId/seed-roster',auth,requireAdmin,async(req,res)=>{
  if(process.env.LOCAL_DEMO_CONTROLS!=='true'){res.status(404).json({code:'not_found'});return;}
  const examId=z.uuid().parse(req.params.examId);const input=z.object({count:z.number().int().min(1).max(900000),seed:z.number().int().min(0).max(1000000)}).strict().parse(req.body);
  const result=await transaction(pool,async client=>{
   await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[examId]);
   if((await client.query('SELECT 1 FROM roster_seals WHERE exam_id=$1',[examId])).rowCount)return {error:'roster_closed'};
   const old=(await client.query<{total:number;seed:number}>('SELECT total,seed FROM demo_roster_jobs WHERE exam_id=$1',[examId])).rows[0];
   if(old&&(old.total!==input.count||old.seed!==input.seed))return {error:'fixture_identity_conflict'};
   if(old)return {examId};
   await client.query('INSERT INTO demo_roster_jobs(exam_id,total,seed,trace_id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',[examId,input.count,input.seed,res.locals.traceId]);return {examId};
  });if('error'in result){res.status(409).json({code:result.error});return;}res.status(202).json(result);
 });
 app.get('/api/v1/admin/demo/exams/:examId/seed-roster',auth,requireAdmin,async(req,res)=>{
  if(process.env.LOCAL_DEMO_CONTROLS!=='true'){res.status(404).json({code:'not_found'});return;}
  const result=(await pool.query('SELECT total,cursor,status FROM demo_roster_jobs WHERE exam_id=$1',[z.uuid().parse(req.params.examId)])).rows[0];
  if(!result){res.status(404).json({code:'fixture_not_found'});return;}res.json(result);
 });
 app.post('/api/v1/admin/source-exams/:examId/roster-seal',auth,requireAdmin,async(req,res)=>{
  const examId=z.uuid().parse(req.params.examId);
  const result=await transaction(pool,async client=>{
   await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[examId]);
   const prior=(await client.query('SELECT id,status,expected_count AS "expectedCount" FROM roster_seals WHERE exam_id=$1',[examId])).rows[0];if(prior)return prior;
   if((await client.query("SELECT 1 FROM demo_roster_jobs WHERE exam_id=$1 AND status<>'complete'",[examId])).rowCount)return {error:'fixture_incomplete'};
   if((await client.query("SELECT 1 FROM application_photos p JOIN applications a ON a.id=p.application_id WHERE a.exam_id=$1 AND p.state<>'ready' LIMIT 1",[examId])).rowCount)return {error:'photos_unresolved'};
   if((await client.query("SELECT 1 FROM payment_intents p JOIN applications a ON p.application_id=a.id WHERE a.exam_id=$1 AND p.status<>'confirmed' LIMIT 1",[examId])).rowCount)return {error:'payments_unresolved'};
   const count=(await client.query<{count:number}>('SELECT count(*)::int AS count FROM applications WHERE exam_id=$1 AND eligible',[examId])).rows[0]!.count;if(!count)return {error:'empty_eligible_roster'};
   const id=randomUUID();await client.query('INSERT INTO roster_seals(id,exam_id,expected_count,trace_id) VALUES($1,$2,$3,$4)',[id,examId,count,res.locals.traceId]);return {id,status:'building',expectedCount:count};
  });if('error'in result){res.status(409).json({code:result.error});return;}res.status(202).json(result);
 });
 app.get('/api/v1/admin/source-exams/:examId/roster-seal',auth,requireAdmin,async(req,res)=>{
  const row=(await pool.query('SELECT id,status,expected_count AS "expectedCount",published_count AS "publishedCount",page_count AS "pageCount",digest FROM roster_seals WHERE exam_id=$1',[z.uuid().parse(req.params.examId)])).rows[0];
  if(!row){res.status(404).json({code:'roster_not_sealed'});return;}res.json(row);
 });
}
