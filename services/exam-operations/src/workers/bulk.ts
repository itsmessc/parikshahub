import { createHash,randomUUID } from 'node:crypto';
import type pg from 'pg';
import { transaction,systemClock } from '@parikshahub/platform';
import { allocationCommittedSchema } from '@parikshahub/contracts';
import { allocate,allocationPolicyVersion,type Applicant,type SeatPool } from '../domain/allocation.js';
type Run={id:string;exam_id:string;roster_id:string;capacity_version:number;expected_count:number;policy_version:string;pools:SeatPool[];trace_id:string};
async function fenced<T>(pool:pg.Pool,id:string,token:string,action:(client:pg.PoolClient)=>Promise<T>){
 return transaction(pool,async client=>{
  await client.query("SET LOCAL statement_timeout='120s'");
  const owned=await client.query("UPDATE allocation_runs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_token=$2 AND status='running' RETURNING id",[id,token]);
  if(!owned.rowCount)throw new Error('Lost bulk run lease');return action(client);
 });
}
export async function allocateBulk(pool:pg.Pool,run:Run,token:string,causationId:string){
 if(run.policy_version!==allocationPolicyVersion)throw new Error('Unsupported allocation policy');
 while(true){
  const copied=await fenced(pool,run.id,token,async client=>{
   const current=(await client.query<{snapshot_cursor:string|null}>('SELECT snapshot_cursor FROM allocation_runs WHERE id=$1',[run.id])).rows[0]!;
   const result=(await client.query<{cursor:string|null;count:number}>(`WITH page AS MATERIALIZED (
     SELECT * FROM roster_members WHERE roster_id=$2 AND application_id>COALESCE($3::uuid,'00000000-0000-0000-0000-000000000000') ORDER BY application_id LIMIT 10000
    ), inserted AS (INSERT INTO run_applicants(run_id,application_id,candidate_id,preferences,ground_floor,scribe,applied_at)
     SELECT $1,application_id,candidate_id,preferences,ground_floor,scribe,applied_at FROM page ON CONFLICT DO NOTHING RETURNING application_id)
    SELECT max(application_id::text) AS cursor,count(*)::int AS count FROM page`,[run.id,run.roster_id,current.snapshot_cursor])).rows[0]!;
   if(result.count)await client.query("UPDATE allocation_runs SET snapshot_cursor=$2,copied_count=copied_count+$3,phase='snapshot' WHERE id=$1",[run.id,result.cursor,result.count]);
   return result.count;
  });if(!copied)break;
 }
 const candidates:Applicant[]=[];let cursor:string|null=null;
 while(true){
  const rows:pg.QueryResult<{application_id:string;applied_at:Date;preferences:number[];ground_floor:boolean;scribe:boolean}>=await pool.query<{application_id:string;applied_at:Date;preferences:number[];ground_floor:boolean;scribe:boolean}>(`SELECT application_id,applied_at,preferences,ground_floor,scribe FROM run_applicants WHERE run_id=$1
   AND application_id>COALESCE($2::uuid,'00000000-0000-0000-0000-000000000000') ORDER BY application_id LIMIT 10000`,[run.id,cursor]);
  if(!rows.rowCount)break;
  for(const x of rows.rows)candidates.push({id:x.application_id,appliedAt:x.applied_at.toISOString(),preferences:x.preferences,groundFloor:x.ground_floor,scribe:x.scribe,eligible:true});
  cursor=rows.rows[rows.rows.length-1]!.application_id;
  await fenced(pool,run.id,token,async client=>{await client.query("UPDATE allocation_runs SET phase='loading' WHERE id=$1",[run.id]);});
 }
 if(candidates.length!==run.expected_count)throw new Error('Snapshot count mismatch');
 await fenced(pool,run.id,token,async client=>{await client.query("UPDATE allocation_runs SET phase='computing' WHERE id=$1",[run.id]);});
 const result=allocate(candidates,run.pools);
 if(result.status==='infeasible'){
  await fenced(pool,run.id,token,async client=>{await client.query("UPDATE allocation_runs SET status='infeasible',input_digest=$2,failure=$3,lease_until=NULL WHERE id=$1",[run.id,result.inputDigest,result.failure]);await client.query('INSERT INTO inbox(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING',['operations.allocate.v1',causationId]);});return;
 }
 const progress=await fenced(pool,run.id,token,async client=>{
  const prior=(await client.query<{input_digest:string|null;stage_cursor:string|null}>('SELECT input_digest,stage_cursor FROM allocation_runs WHERE id=$1',[run.id])).rows[0]!;
  if(prior.input_digest&&prior.input_digest!==result.inputDigest)throw new Error('Immutable snapshot digest changed');
  await client.query("UPDATE allocation_runs SET input_digest=$2,phase='staging' WHERE id=$1",[run.id,result.inputDigest]);return prior.stage_cursor;
 });
 for(let offset=0;offset<result.assignments.length;offset+=5000){
  const batch=result.assignments.slice(offset,offset+5000);const last=batch[batch.length-1]!.candidateId;
  if(progress&&last<=progress)continue;
  await fenced(pool,run.id,token,async client=>{
   await client.query(`INSERT INTO seat_assignments(run_id,application_id,pool_id,seat_number)
    SELECT $1,(x->>'candidateId')::uuid,x->>'poolId',(x->>'seatNumber')::int FROM jsonb_array_elements($2::jsonb) x ON CONFLICT DO NOTHING`,[run.id,JSON.stringify(batch)]);
   await client.query('UPDATE allocation_runs SET stage_cursor=$2,staged_count=$3 WHERE id=$1',[run.id,last,offset+batch.length]);
  });
 }
 await fenced(pool,run.id,token,async client=>{await client.query("UPDATE allocation_runs SET phase='validating' WHERE id=$1",[run.id]);});
 const hash=createHash('sha256').update(`${allocationPolicyVersion}\n${result.inputDigest}\n`);cursor=null;let count=0;
 while(true){
  const rows:pg.QueryResult<{application_id:string;pool_id:string;seat_number:number}>=await pool.query<{application_id:string;pool_id:string;seat_number:number}>('SELECT application_id,pool_id,seat_number FROM seat_assignments WHERE run_id=$1 AND application_id>COALESCE($2::uuid,\'00000000-0000-0000-0000-000000000000\') ORDER BY application_id LIMIT 10000',[run.id,cursor]);
  if(!rows.rowCount)break;
  for(const x of rows.rows){hash.update(JSON.stringify([x.application_id,x.pool_id,x.seat_number])+'\n');count++;}
  cursor=rows.rows[rows.rows.length-1]!.application_id;
  await fenced(pool,run.id,token,async()=>{});
 }
 if(count!==run.expected_count||hash.digest('hex')!==result.assignmentDigest)throw new Error('Persisted plan differs from computed plan');
 await transaction(pool,async client=>{
  const state=(await client.query<{capacity_version:number;active_run_id:string|null}>('SELECT * FROM exam_state WHERE exam_id=$1 FOR UPDATE',[run.exam_id])).rows[0]!;
  const owned=await client.query("SELECT id FROM allocation_runs WHERE id=$1 AND lease_token=$2 AND status='running' FOR UPDATE",[run.id,token]);if(!owned.rowCount)throw new Error('Lost activation fence');
  if(state.capacity_version!==run.capacity_version){await client.query("UPDATE allocation_runs SET status='stale',lease_until=NULL WHERE id=$1",[run.id]);return;}
  const prior=state.active_run_id?(await client.query<{input_digest:string;assignment_digest:string}>('SELECT input_digest,assignment_digest FROM allocation_runs WHERE id=$1',[state.active_run_id])).rows[0]:null;
  if(prior&&(prior.input_digest!==result.inputDigest||prior.assignment_digest!==result.assignmentDigest))throw new Error('Active seats require reallocation workflow');
  await client.query("UPDATE allocation_runs SET status='complete',phase='complete',assignment_digest=$2,failure=NULL,lease_until=NULL WHERE id=$1",[run.id,result.assignmentDigest]);
  await client.query('INSERT INTO inbox(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING',['operations.allocate.v1',causationId]);
  if(!state.active_run_id){
   await client.query('UPDATE exam_state SET active_run_id=$2 WHERE exam_id=$1',[run.exam_id,run.id]);
   const event=allocationCommittedSchema.parse({eventId:randomUUID(),type:'allocation.committed',schemaVersion:1,aggregateType:'allocation',aggregateId:run.id,aggregateVersion:1,occurredAt:systemClock.now().toISOString(),traceId:run.trace_id,correlationId:run.id,causationId,producer:'exam-operations',payload:{examId:run.exam_id,runId:run.id,inputDigest:result.inputDigest,assignmentDigest:result.assignmentDigest,count}});
   await client.query('INSERT INTO outbox(event_id,body) VALUES($1,$2)',[event.eventId,event]);await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2)',[event.eventId,event]);
  }
 });
}
