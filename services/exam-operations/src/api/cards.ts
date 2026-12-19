import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Express,RequestHandler } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { documentSettingsSchema } from '@parikshahub/contracts';
import { requireAdmin,transaction,bytesDigest,type ObjectStorage } from '@parikshahub/platform';
import type { SeatPool } from '../domain/allocation.js';
import { credentialId } from '../cards/token.js';
import { cardEvent } from '../cards/events.js';

export async function cardRoutes(app:Express,pool:pg.Pool,auth:RequestHandler,storage:ObjectStorage){
 const signingKey=await readFile('/run/config/card-signing-key','utf8');
 async function poolsFor(examId:string){return (await pool.query<{pools:SeatPool[]}>('SELECT pools FROM exam_state WHERE exam_id=$1',[examId])).rows[0]?.pools??[];}
 async function saveSettings(examId:string,body:unknown){
  const settings=documentSettingsSchema.parse(body),pools=await poolsFor(examId);
  if(!pools.length||pools.some(p=>!settings.centres.some(c=>c.id===p.centreId)||!settings.sessions.some(s=>s.id===p.sessionId)))return {error:'all_allocated_venues_and_sessions_need_document_details'};
  return transaction(pool,async client=>{
   await client.query('SELECT exam_id FROM exam_state WHERE exam_id=$1 FOR UPDATE',[examId]);
   if((await client.query('SELECT 1 FROM card_runs WHERE exam_id=$1',[examId])).rowCount)return {error:'document_settings_already_frozen'};
   return (await client.query(`INSERT INTO document_settings(exam_id,body) VALUES($1,$2) ON CONFLICT(exam_id) DO UPDATE SET body=EXCLUDED.body,version=document_settings.version+1 RETURNING version`,[examId,JSON.stringify(settings)])).rows[0];
  });
 }
 app.get('/api/v1/admin/exams/:examId/document-settings',auth,requireAdmin,async(req,res)=>{
  const examId=z.uuid().parse(req.params.examId),pools=await poolsFor(examId);
  const settings=(await pool.query('SELECT version,body FROM document_settings WHERE exam_id=$1',[examId])).rows[0];
  res.json({version:settings?.version??0,settings:settings?.body??null,centres:[...new Map(pools.map(p=>[p.centreId,{id:p.centreId,district:p.district}])).values()],sessions:[...new Set(pools.map(p=>p.sessionId))].map(id=>({id}))});
 });
 app.put('/api/v1/admin/exams/:examId/document-settings',auth,requireAdmin,async(req,res)=>{
  const result=await saveSettings(z.uuid().parse(req.params.examId),req.body);
  if('error'in result){res.status(409).json({code:result.error});return;}res.json(result);
 });
 app.post('/api/v1/admin/exams/:examId/demo-document-settings',auth,requireAdmin,async(req,res)=>{
  if(process.env.LOCAL_DEMO_CONTROLS!=='true'){res.status(404).json({code:'not_found'});return;}
  const examId=z.uuid().parse(req.params.examId),pools=await poolsFor(examId);
  const centres=[...new Map(pools.map(p=>[p.centreId,{id:p.centreId,name:`Synthetic test venue - District ${p.district}`,address:`Synthetic venue in District ${p.district}. Demonstration only; not a real examination location.`}])).values()];
  const sessions=[...new Set(pools.map(p=>p.sessionId))].map((id,index)=>({id,label:`Synthetic session ${index+1}`,startsAt:index<2?`2026-12-29T${index===0?'03':'08'}:30:00.000Z`:'2026-12-30T03:30:00.000Z',endsAt:index<2?`2026-12-29T${index===0?'06':'11'}:30:00.000Z`:'2026-12-30T06:30:00.000Z'}));
  const result=await saveSettings(examId,{examName:'Synthetic recruitment examination',centres,sessions});
  if('error'in result){res.status(409).json({code:result.error});return;}res.json(result);
 });
 app.post('/api/v1/admin/exams/:examId/card-runs',auth,requireAdmin,async(req,res)=>{
  const examId=z.uuid().parse(req.params.examId);
  const result=await transaction(pool,async client=>{
   const state=(await client.query('SELECT active_run_id FROM exam_state WHERE exam_id=$1 FOR UPDATE',[examId])).rows[0];
   if(!state?.active_run_id)return {error:'complete_allocation_required'};
   const old=(await client.query('SELECT id,status FROM card_runs WHERE allocation_run_id=$1',[state.active_run_id])).rows[0];if(old)return old;
   const allocation=(await client.query("SELECT roster_id,expected_count FROM allocation_runs WHERE id=$1 AND status='complete'",[state.active_run_id])).rows[0];
   if(!allocation?.roster_id)return {error:'sealed_roster_allocation_required'};
   const settings=(await client.query('SELECT * FROM document_settings WHERE exam_id=$1',[examId])).rows[0];
   if(!settings)return {error:'document_settings_required'};
   const id=randomUUID();await client.query('INSERT INTO card_runs(id,exam_id,allocation_run_id,roster_id,settings_version,settings,expected_count,trace_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,examId,state.active_run_id,allocation.roster_id,settings.version,settings.body,allocation.expected_count,res.locals.traceId]);
   return {id,status:'preparing'};
  });if('error'in result){res.status(409).json({code:result.error});return;}res.status(202).json(result);
 });
 app.get('/api/v1/admin/exams/:examId/card-run',auth,requireAdmin,async(req,res)=>{
  const row=(await pool.query(`SELECT r.id,r.status,r.failure,r.expected_count AS "expectedCount",r.profile_count AS "profileCount",r.ready_count AS "readyCount",r.manifest_digest AS "manifestDigest",r.profiles_complete AS "profilesComplete"
   FROM card_runs r JOIN exam_state s ON s.active_run_id=r.allocation_run_id WHERE s.exam_id=$1`,[z.uuid().parse(req.params.examId)])).rows[0];
  if(!row){res.status(404).json({code:'card_run_not_started'});return;}res.json(row);
 });
 app.get('/api/v1/admin/card-runs/:runId/audit',auth,requireAdmin,async(req,res)=>{
  const id=z.uuid().parse(req.params.runId);
  const audit=await transaction(pool,async client=>{
   await client.query("SET LOCAL statement_timeout='120s'");
   return (await client.query(`SELECT r.id,r.status,r.expected_count AS "expectedCount",r.ready_count AS "readyCount",r.manifest_digest AS "manifestDigest",
    (SELECT count(*)::int FROM card_jobs WHERE run_id=r.id) AS "jobCount",
    (SELECT count(*)::int FROM card_jobs WHERE run_id=r.id AND status='ready' AND digest IS NOT NULL AND object_key IS NOT NULL AND issued_at IS NOT NULL) AS "verifiedArtifacts",
    (SELECT count(*)::int FROM card_jobs WHERE run_id=r.id AND status='failed') AS "failedCount",
    (SELECT count(*)::int FROM run_applicants a WHERE a.run_id=r.allocation_run_id AND NOT EXISTS(SELECT 1 FROM card_jobs j WHERE j.run_id=r.id AND j.application_id=a.application_id)) AS "missingCandidates",
    (SELECT count(*)::int FROM card_jobs WHERE run_id=r.id AND(photo_version<>1 OR template_version<>'admit-card-v1')) AS "wrongVersionCount"
    FROM card_runs r WHERE id=$1`,[id])).rows[0];
  });if(!audit){res.status(404).json({code:'card_run_not_found'});return;}
  const samples=(await pool.query('SELECT credential_id AS "credentialId",digest,size FROM card_jobs WHERE run_id=$1 ORDER BY application_id LIMIT 3',[id])).rows;
  res.json({...audit,samples});
 });
 const candidate:RequestHandler=(_req,res,next)=>{if(res.locals.identity.role!=='candidate'){res.status(403).json({code:'candidate_required'});return;}next();};
 async function currentCard(examId:string,subject:string){return (await pool.query(`SELECT j.*,r.exam_id,r.allocation_run_id,r.settings,r.trace_id,p.body AS profile FROM card_jobs j JOIN card_runs r ON r.id=j.run_id JOIN exam_state s ON s.active_run_id=r.allocation_run_id JOIN card_profiles p ON p.run_id=j.run_id AND p.application_id=j.application_id WHERE s.exam_id=$1 AND j.candidate_id=$2`,[examId,subject])).rows[0];}
 app.get('/api/v1/me/admit-card',auth,candidate,async(req,res)=>{
  const card=await currentCard(z.uuid().parse(req.query.examId),res.locals.identity.sub);
  if(!card){res.json({status:'pending'});return;}
  const status=card.revoked_at?'revoked':card.status==='ready'?'ready':card.status==='failed'?'failed':'generating';
  res.json({status,photoVersion:1,templateVersion:'admit-card-v1',photoMode:card.profile.photo.kind});
 });
 app.get('/api/v1/me/admit-card/download',auth,candidate,async(req,res)=>{
  const card=await currentCard(z.uuid().parse(req.query.examId),res.locals.identity.sub);
  if(!card||card.status!=='ready'){res.status(409).json({code:'card_not_ready'});return;}
  if(card.revoked_at){res.status(410).json({code:'card_revoked'});return;}
  let bytes:Buffer;
  try{bytes=await storage.read(card.object_key);if(bytesDigest(bytes)!==card.digest)throw new Error('Stored card mismatch');}
  catch{
   await transaction(pool,async client=>{
    await client.query('SELECT id FROM card_runs WHERE id=$1 FOR UPDATE',[card.run_id]);
    const changed=await client.query("UPDATE card_jobs SET status='queued',attempts=0 WHERE id=$1 AND status='ready' RETURNING id",[card.id]);
    if(changed.rowCount){await client.query("UPDATE card_runs SET ready_count=ready_count-1,status='generating',lease_until=NULL WHERE id=$1",[card.run_id]);await client.query("UPDATE card_batches SET status='queued' WHERE id=$1",[card.batch_id]);await cardEvent(client,card.run_id,card.trace_id,'cards.batch-requested',{runId:card.run_id,batchId:card.batch_id});}
   });res.status(503).json({code:'card_temporarily_unavailable_repair_queued'});return;
  }
  res.type('application/pdf').setHeader('Content-Disposition','attachment; filename="admit-card.pdf"');res.send(bytes);
 });
 app.post('/api/v1/public/credentials/verify',async(req,res)=>{
  const parsed=z.object({token:z.string().max(150)}).strict().safeParse(req.body);
  const id=parsed.success?credentialId(parsed.data.token,signingKey):null;
  if(!id){res.json({validity:'invalid'});return;}
  try{
   const row=(await pool.query(`SELECT j.issued_at,j.revoked_at,(s.active_run_id=r.allocation_run_id) AS current FROM card_jobs j JOIN card_runs r ON r.id=j.run_id JOIN exam_state s ON s.exam_id=r.exam_id WHERE j.credential_id=$1`,[id])).rows[0];
   res.json({validity:!row||row.revoked_at||!row.current?'invalid':row.issued_at?'valid':'unavailable'});
  }catch{res.status(503).json({validity:'unavailable'});}
 });
 app.post('/api/v1/admin/card-runs/:runId/credentials/:credentialId/revoke',auth,requireAdmin,async(req,res)=>{
  const runId=z.uuid().parse(req.params.runId),id=z.uuid().parse(req.params.credentialId),{reason}=z.object({reason:z.string().trim().min(3).max(200)}).strict().parse(req.body);
  const found=await transaction(pool,async client=>{
   const job=await client.query('SELECT id FROM card_jobs WHERE run_id=$1 AND credential_id=$2',[runId,id]);if(!job.rowCount)return false;
   const changed=await client.query('UPDATE card_jobs SET revoked_at=now(),revocation_reason=$3 WHERE run_id=$1 AND credential_id=$2 AND revoked_at IS NULL RETURNING id',[runId,id,reason]);
   if(changed.rowCount)await cardEvent(client,runId,res.locals.traceId as string,'credential.revoked',{credentialId:id,reason});return true;
  });if(!found){res.status(404).json({code:'credential_not_found'});return;}res.json({status:'revoked'});
 });
}
