import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { transaction, publishConfirmed, systemClock } from '@parikshahub/platform';
import { allocationRequestedSchema, allocationCommittedSchema } from '@parikshahub/contracts';
import { allocate, allocationPolicyVersion, type Applicant, type SeatPool } from '../domain/allocation.js';
import { allocateBulk } from './bulk.js';
const request = allocationRequestedSchema;
export async function allocateMessage(pool: pg.Pool, channel: ConfirmChannel, message: ConsumeMessage) {
  let event;
  try { event=request.parse(JSON.parse(message.content.toString())); }
  catch { await publishConfirmed(channel,'exam-operations.work.v1','dead',message.content); channel.ack(message); return; }
  const token=randomUUID();
  try {
    const run=(await pool.query<{ id:string; exam_id:string; applicants:Applicant[]; pools:SeatPool[]; projection_version:number; capacity_version:number; trace_id:string; policy_version:string;roster_id:string|null;expected_count:number }>(`UPDATE allocation_runs SET status='running',lease_token=$2,lease_until=now()+interval '60 seconds'
      WHERE id=$1 AND (status='queued' OR (status='running' AND lease_until<now())) RETURNING *`,[event.payload.runId,token])).rows[0];
    if (!run) {
      const state=(await pool.query<{ status:string }>('SELECT status FROM allocation_runs WHERE id=$1',[event.payload.runId])).rows[0];
      if (state?.status==='running') throw new Error('Run lease occupied');
      channel.ack(message);return;
    }
    if(run.policy_version!==allocationPolicyVersion)throw new Error('Unsupported pinned allocation policy');
    if(run.roster_id){await allocateBulk(pool,{...run,roster_id:run.roster_id},token,event.eventId);channel.ack(message);return;}
    const result=allocate(run.applicants,run.pools);
    await transaction(pool,async client=>{
      const state=(await client.query<{ projection_version:number; capacity_version:number }>('SELECT * FROM exam_state WHERE exam_id=$1 FOR UPDATE',[run.exam_id])).rows[0]!;
      const owned=await client.query('SELECT id FROM allocation_runs WHERE id=$1 AND lease_token=$2 FOR UPDATE',[run.id,token]);
      if (!owned.rowCount) throw new Error('Lost allocation lease');
      if (state.projection_version!==run.projection_version || state.capacity_version!==run.capacity_version) {
        await client.query("UPDATE allocation_runs SET status='stale',lease_until=NULL WHERE id=$1",[run.id]);return;
      }
      if (result.status==='infeasible') {
        await client.query("UPDATE allocation_runs SET status='infeasible',failure=$2,input_digest=$3,lease_until=NULL WHERE id=$1",[run.id,result.failure,result.inputDigest]);return;
      }
      await client.query(`INSERT INTO seat_assignments(run_id,application_id,pool_id,seat_number)
        SELECT $1,(x->>'candidateId')::uuid,x->>'poolId',(x->>'seatNumber')::int FROM jsonb_array_elements($2::jsonb) x`,[run.id,JSON.stringify(result.assignments)]);
      const count=(await client.query<{ count:number }>('SELECT count(*)::int AS count FROM seat_assignments WHERE run_id=$1',[run.id])).rows[0]!.count;
      if (count!==run.applicants.length) throw new Error('Incomplete assignment manifest');
      await client.query("UPDATE allocation_runs SET status='complete',input_digest=$2,assignment_digest=$3,lease_until=NULL,failure=NULL WHERE id=$1",[run.id,result.inputDigest,result.assignmentDigest]);
      await client.query('UPDATE exam_state SET active_run_id=$2 WHERE exam_id=$1',[run.exam_id,run.id]);
      const committed=allocationCommittedSchema.parse({eventId:randomUUID(),type:'allocation.committed',schemaVersion:1,aggregateType:'allocation',aggregateId:run.id,aggregateVersion:1,occurredAt:systemClock.now().toISOString(),traceId:run.trace_id,correlationId:run.id,causationId:event.eventId,producer:'exam-operations',payload:{examId:run.exam_id,runId:run.id,inputDigest:result.inputDigest,assignmentDigest:result.assignmentDigest,count}});
      await client.query('INSERT INTO outbox(event_id,body) VALUES($1,$2)',[committed.eventId,committed]);
      await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2)',[committed.eventId,committed]);
      await client.query('INSERT INTO inbox(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING',['operations.allocate.v1',event.eventId]);
    });
    channel.ack(message);
  } catch {
    await pool.query(`UPDATE allocation_runs SET failure_attempts=failure_attempts+1,
      status=CASE WHEN failure_attempts>=5 THEN 'failed' ELSE 'queued' END,lease_until=NULL,
      failure='{"code":"allocation_processing_failed"}'::jsonb WHERE id=$1 AND lease_token=$2 AND status='running'`,[event.payload.runId,token]);
    const status=(await pool.query<{status:string}>('SELECT status FROM allocation_runs WHERE id=$1',[event.payload.runId])).rows[0]?.status;
    if(status==='failed'){await publishConfirmed(channel,'exam-operations.work.v1','dead',message.content);channel.ack(message);return;}
    // Durable run state + lease preserves crash recovery; retries wait beyond the lease.
    await publishConfirmed(channel,'exam-operations.work.v1','allocate-retry',message.content);
    channel.ack(message);
  }
}
