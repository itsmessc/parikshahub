import { randomUUID } from 'node:crypto';
import type { Express, RequestHandler } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { allocationRequestedSchema } from '@parikshahub/contracts';
import { requireAdmin, transaction, systemClock } from '@parikshahub/platform';
import { allocate, type Applicant, type SeatPool } from '../domain/allocation.js';
import { requestBulk } from './bulk.js';
import { readyRoster } from '../events/roster.js';
const poolSchema=z.object({id:z.string().min(1).max(80),centreId:z.string().min(1).max(80),sessionId:z.string().min(1).max(80),district:z.number().int().min(1).max(30),capacity:z.number().int().min(0).max(1200),groundFloor:z.boolean(),scribe:z.boolean()}).strict();
export function allocationRoutes(app:Express,pool:pg.Pool,auth:RequestHandler) {
  app.get('/api/v1/admin/exams/:examId/rosters/:rosterId',auth,requireAdmin,async(req,res)=>{
    const examId=z.uuid().parse(req.params.examId),id=z.uuid().parse(req.params.rosterId);
    const row=await transaction(pool,async client=>{
      const ready=await readyRoster(client,id,examId);
      const received=(await client.query('SELECT count(*)::int AS pages,COALESCE(sum(member_count),0)::int AS members FROM received_roster_pages WHERE roster_id=$1',[id])).rows[0];
      return {id,ready:!!ready,expectedCount:ready?.expected_count??null,...received};
    });res.json(row);
  });
  app.get('/api/v1/admin/allocation-runs/:runId/audit',auth,requireAdmin,async(req,res)=>{
    const id=z.uuid().parse(req.params.runId);
    const result=await transaction(pool,async client=>{
      await client.query("SET LOCAL statement_timeout='120s'");
      return (await client.query(`SELECT r.status,r.expected_count AS "expectedCount",r.staged_count AS "stagedCount",r.assignment_digest AS "assignmentDigest",s.active_run_id AS "activeRunId",
       (SELECT count(*)::int FROM seat_assignments WHERE run_id=r.id) AS "assignmentCount",
       (SELECT count(*)::int FROM seat_assignments a JOIN run_applicants c ON c.run_id=a.run_id AND c.application_id=a.application_id JOIN run_pools p ON p.run_id=a.run_id AND p.pool_id=a.pool_id
        WHERE a.run_id=r.id AND (a.seat_number>p.capacity OR NOT(p.district=ANY(c.preferences)) OR(c.ground_floor AND NOT p.ground_floor) OR(c.scribe AND NOT p.scribe))) AS incompatible,
       (SELECT count(*)::int FROM (SELECT a.pool_id FROM seat_assignments a JOIN run_pools p ON p.run_id=a.run_id AND p.pool_id=a.pool_id WHERE a.run_id=r.id GROUP BY a.pool_id,p.capacity HAVING count(*)>p.capacity) bad) AS overfilled
       FROM allocation_runs r JOIN exam_state s ON s.exam_id=r.exam_id WHERE r.id=$1`,[id])).rows[0];
    });if(!result){res.status(404).json({code:'run_not_found'});return;}res.json(result);
  });
  app.put('/api/v1/admin/exams/:examId/seat-pools',auth,requireAdmin,async(req,res)=>{
    const examId=z.uuid().parse(req.params.examId);
    const {pools}=z.object({pools:z.array(poolSchema).min(1).max(6000)}).strict().parse(req.body);
    try { allocate([],pools); } catch {res.status(422).json({code:'invalid_capacity_configuration'});return;}
    const state=await transaction(pool,async client=>{
      await client.query('INSERT INTO exam_state(exam_id) VALUES($1) ON CONFLICT DO NOTHING',[examId]);
      const active=(await client.query<{active_run_id:string|null}>('SELECT active_run_id FROM exam_state WHERE exam_id=$1 FOR UPDATE',[examId])).rows[0]!;
      if(active.active_run_id)return {error:'active_capacity_requires_reallocation_workflow'};
      return (await client.query('UPDATE exam_state SET capacity_version=capacity_version+1,pools=$2 WHERE exam_id=$1 RETURNING capacity_version AS "capacityVersion"',[examId,JSON.stringify(pools)])).rows[0];
    });if(state && 'error' in state){res.status(409).json({code:state.error});return;}res.json(state);
  });
  app.get('/api/v1/admin/exams/:examId/allocation-inputs',auth,requireAdmin,async(req,res)=>{
    const examId=z.uuid().parse(req.params.examId);
    const state=(await pool.query(`SELECT projection_version AS "projectionVersion",capacity_version AS "capacityVersion",
      (SELECT count(*)::int FROM applicant_projection WHERE exam_id=$1 AND submitted IS NOT NULL AND eligible) AS "eligibleCount",
      (SELECT count(*)::int FROM applicant_projection WHERE exam_id=$1 AND submitted IS NOT NULL) AS "projectedCount",
      (SELECT count(*)::int FROM applicant_projection WHERE exam_id=$1 AND submitted IS NULL) AS "unresolvedCount",active_run_id AS "activeRunId"
      FROM exam_state WHERE exam_id=$1`,[examId])).rows[0];
    if (!state) {res.status(404).json({code:'projection_pending'});return;}res.json(state);
  });
  app.post('/api/v1/admin/allocation-runs',auth,requireAdmin,async(req,res)=>{
    if(req.body?.rosterId){
      const input=z.object({examId:z.uuid(),rosterId:z.uuid(),capacityVersion:z.number().int().positive(),requestId:z.uuid()}).strict().parse(req.body);
      const result=await requestBulk(pool,input,res.locals.traceId as string);
      if('error'in result){res.status(409).json({code:result.error});return;}res.status(202).json(result);return;
    }
    if(process.env.LOCAL_DEMO_CONTROLS!=='true'){res.status(409).json({code:'sealed_roster_required'});return;}
    const input=z.object({examId:z.uuid(),projectionVersion:z.number().int().nonnegative(),capacityVersion:z.number().int().positive()}).strict().parse(req.body);
    const result=await transaction(pool,async client=>{
      const state=(await client.query<{projection_version:number;capacity_version:number;pools:SeatPool[]}>('SELECT * FROM exam_state WHERE exam_id=$1 FOR UPDATE',[input.examId])).rows[0];
      if (!state || state.projection_version!==input.projectionVersion || state.capacity_version!==input.capacityVersion) return {error:'input_version_conflict'};
      if((await client.query('SELECT 1 FROM received_rosters WHERE exam_id=$1 AND sealed LIMIT 1',[input.examId])).rowCount)return {error:'use_sealed_roster_workflow'};
      const prior=(await client.query('SELECT id,status FROM allocation_runs WHERE exam_id=$1 AND projection_version=$2 AND capacity_version=$3 AND roster_id IS NULL',[input.examId,input.projectionVersion,input.capacityVersion])).rows[0];
      if (prior) return prior;
      const rows=await client.query<{application_id:string;candidate_id:string;submitted:{appliedAt:string;preferences:number[];needs:{groundFloor:boolean;scribe:boolean}}}>(`SELECT * FROM applicant_projection WHERE exam_id=$1 AND eligible ORDER BY application_id LIMIT 5001`,[input.examId]);
      if (!rows.rowCount || rows.rows.some(x=>!x.submitted)) return {error:'eligible_projection_incomplete'};
      if (rows.rowCount>5000) return {error:'live_profile_limit_5000'};
      const applicants:Applicant[]=rows.rows.map(x=>({id:x.application_id,appliedAt:x.submitted.appliedAt,preferences:x.submitted.preferences,groundFloor:x.submitted.needs.groundFloor,scribe:x.submitted.needs.scribe,eligible:true}));
      const runId=randomUUID();const traceId=res.locals.traceId as string;
      await client.query("INSERT INTO allocation_runs(id,exam_id,projection_version,capacity_version,status,applicants,pools,trace_id) VALUES($1,$2,$3,$4,'queued',$5,$6,$7)",[runId,input.examId,input.projectionVersion,input.capacityVersion,JSON.stringify(applicants),JSON.stringify(state.pools),traceId]);
      for (const x of rows.rows) await client.query('INSERT INTO run_applicants(run_id,application_id,candidate_id,preferences,ground_floor,scribe) VALUES($1,$2,$3,$4,$5,$6)',[runId,x.application_id,x.candidate_id,x.submitted.preferences,x.submitted.needs.groundFloor,x.submitted.needs.scribe]);
      for (const p of state.pools) await client.query('INSERT INTO run_pools(run_id,pool_id,centre_id,session_id,district,capacity,ground_floor,scribe) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[runId,p.id,p.centreId,p.sessionId,p.district,p.capacity,p.groundFloor,p.scribe]);
      const event=allocationRequestedSchema.parse({eventId:randomUUID(),type:'allocation.requested',schemaVersion:1,aggregateId:runId,aggregateType:'allocation',aggregateVersion:1,occurredAt:systemClock.now().toISOString(),traceId,correlationId:runId,causationId:traceId,producer:'exam-operations',payload:{runId}});
      await client.query('INSERT INTO outbox(event_id,body) VALUES($1,$2)',[event.eventId,event]);
      await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2)',[event.eventId,event]);
      return {id:runId,status:'queued'};
    });
    if ('error' in result) {res.status(409).json({code:result.error});return;}res.status(202).json(result);
  });
  app.get('/api/v1/admin/allocation-runs/:runId',auth,requireAdmin,async(req,res)=>{
    const id=z.uuid().parse(req.params.runId);
    const row=(await pool.query(`SELECT id,exam_id AS "examId",status,phase,roster_id AS "rosterId",input_digest AS "inputDigest",assignment_digest AS "assignmentDigest",failure,
      COALESCE(expected_count,jsonb_array_length(applicants)) AS "expectedCount",copied_count AS "copiedCount",staged_count AS "stagedCount",CASE WHEN roster_id IS NOT NULL THEN staged_count ELSE (SELECT count(*)::int FROM seat_assignments WHERE run_id=$1) END AS "assignedCount"
      FROM allocation_runs WHERE id=$1`,[id])).rows[0];
    if(!row){res.status(404).json({code:'run_not_found'});return;}res.json(row);
  });
  app.get('/api/v1/me/seat',auth,async(req,res)=>{
    if(res.locals.identity.role!=='candidate'){res.status(403).json({code:'candidate_required'});return;}
    const examId=z.uuid().parse(req.query.examId);
    const row=(await pool.query(`SELECT a.run_id AS "runId",p.centre_id AS "centreId",p.session_id AS "sessionId",p.pool_id AS "seatPoolId",p.district,a.seat_number AS "seatNumber",p.ground_floor AS "groundFloor",p.scribe
      FROM exam_state s JOIN run_applicants c ON c.run_id=s.active_run_id JOIN seat_assignments a ON a.run_id=c.run_id AND a.application_id=c.application_id
      JOIN run_pools p ON p.run_id=a.run_id AND p.pool_id=a.pool_id WHERE s.exam_id=$1 AND c.candidate_id=$2`,[examId,res.locals.identity.sub])).rows[0];
    if(!row){res.status(404).json({code:'seat_pending'});return;}res.json(row);
  });
}
