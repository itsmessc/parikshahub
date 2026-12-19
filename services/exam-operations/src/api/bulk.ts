import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { allocationRequestedSchema } from '@parikshahub/contracts';
import { transaction,systemClock } from '@parikshahub/platform';
import { readyRoster } from '../events/roster.js';
export async function requestBulk(pool:pg.Pool,input:{examId:string;rosterId:string;capacityVersion:number;requestId:string},traceId:string){
 return transaction(pool,async client=>{
  const state=(await client.query<{capacity_version:number;projection_version:number;pools:unknown[]}>('SELECT * FROM exam_state WHERE exam_id=$1 FOR UPDATE',[input.examId])).rows[0];
  if(!state||state.capacity_version!==input.capacityVersion)return {error:'capacity_version_conflict'};
  const prior=(await client.query<{id:string;status:string;roster_id:string;capacity_version:number}>('SELECT id,status,roster_id,capacity_version FROM allocation_runs WHERE exam_id=$1 AND request_key=$2',[input.examId,input.requestId])).rows[0];
  if(prior)return prior.roster_id===input.rosterId&&prior.capacity_version===input.capacityVersion?{id:prior.id,status:prior.status}:{error:'request_id_reused'};
  const roster=await readyRoster(client,input.rosterId,input.examId);if(!roster)return {error:'sealed_roster_incomplete'};
  if(!roster.expected_count)return {error:'empty_roster'};
  const id=randomUUID();
  await client.query(`INSERT INTO allocation_runs(id,exam_id,projection_version,capacity_version,status,applicants,pools,trace_id,roster_id,request_key,expected_count)
   VALUES($1,$2,$3,$4,'queued','[]',$5,$6,$7,$8,$9)`,[id,input.examId,state.projection_version,state.capacity_version,JSON.stringify(state.pools),traceId,input.rosterId,input.requestId,roster.expected_count]);
  for(const value of state.pools){const p=value as {id:string;centreId:string;sessionId:string;district:number;capacity:number;groundFloor:boolean;scribe:boolean};await client.query('INSERT INTO run_pools(run_id,pool_id,centre_id,session_id,district,capacity,ground_floor,scribe) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,p.id,p.centreId,p.sessionId,p.district,p.capacity,p.groundFloor,p.scribe]);}
  const event=allocationRequestedSchema.parse({eventId:randomUUID(),type:'allocation.requested',schemaVersion:1,aggregateType:'allocation',aggregateId:id,aggregateVersion:1,occurredAt:systemClock.now().toISOString(),traceId,correlationId:id,causationId:traceId,producer:'exam-operations',payload:{runId:id}});
  await client.query('INSERT INTO outbox(event_id,body) VALUES($1,$2)',[event.eventId,event]);await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2)',[event.eventId,event]);
  return {id,status:'queued'};
 });
}
