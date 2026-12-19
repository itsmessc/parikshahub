import { randomUUID,createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type pg from 'pg';
import { profilePageSchema } from '@parikshahub/contracts';
import { transaction,bytesDigest } from '@parikshahub/platform';
import { cardEvent } from './events.js';
export async function prepareCardBatch(pool:pg.Pool){
 const token=randomUUID();
 const run=(await pool.query(`UPDATE card_runs SET lease_token=$1,lease_until=now()+interval '60 seconds' WHERE id=(SELECT id FROM card_runs WHERE status IN ('preparing','blocked') AND NOT profiles_complete AND available_at<=now() AND(lease_until IS NULL OR lease_until<now()) ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`,[token])).rows[0];
 if(!run)return false;
 try{
  const secret=await readFile('/run/config/applications-token','utf8');
  const response=await fetch(`http://applications-api:3000/internal/v1/rosters/${run.roster_id}/card-profiles${run.profile_cursor?`?after=${run.profile_cursor}`:''}`,{headers:{Authorization:`Bearer ${secret}`},signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw new Error(response.status===409?'source_photo_or_roster_not_ready':'source_profile_service_unavailable');
  const page=profilePageSchema.parse(await response.json());
  if(page.rosterId!==run.roster_id||page.expectedCount!==run.expected_count)throw new Error('source_profile_identity_mismatch');
  await transaction(pool,async client=>{
   const owned=(await client.query('SELECT id FROM card_runs WHERE id=$1 AND lease_token=$2 FOR UPDATE',[run.id,token])).rowCount;if(!owned)return;
   if(!page.profiles.length){
    const count=(await client.query('SELECT profile_count FROM card_runs WHERE id=$1',[run.id])).rows[0]!.profile_count;
    if(count!==run.expected_count)throw new Error('profile_manifest_count_mismatch');
    await client.query("UPDATE card_runs SET profiles_complete=true,status='generating',failure=NULL,lease_until=NULL WHERE id=$1",[run.id]);return;
   }
   const ids=page.profiles.map(x=>x.applicationId);
   if(ids.some((id,i)=>(i>0&&id<=ids[i-1]!)||(run.profile_cursor&&id<=run.profile_cursor)))throw new Error('profile_page_order_mismatch');
   const members=await client.query<{application_id:string;candidate_id:string}>('SELECT application_id,candidate_id FROM run_applicants WHERE run_id=$1 AND application_id=ANY($2::uuid[])',[run.allocation_run_id,ids]);
   const expected=new Map(members.rows.map(x=>[x.application_id,x.candidate_id]));
   if(page.profiles.some(x=>expected.get(x.applicationId)!==x.candidateId))throw new Error('profile_allocation_membership_mismatch');
   const batchId=randomUUID();
   await client.query('INSERT INTO card_batches(id,run_id,first_application_id,last_application_id) VALUES($1,$2,$3,$4)',[batchId,run.id,ids[0],ids[ids.length-1]]);
   await client.query(`INSERT INTO card_profiles(run_id,application_id,candidate_id,body,digest) SELECT $1,(p->>'applicationId')::uuid,(p->>'candidateId')::uuid,p->'body',p->>'digest' FROM jsonb_array_elements($2::jsonb) p`,[run.id,JSON.stringify(page.profiles.map(x=>({applicationId:x.applicationId,candidateId:x.candidateId,body:x,digest:bytesDigest(Buffer.from(JSON.stringify(x)))})))]);
   await client.query('INSERT INTO card_jobs(run_id,application_id,candidate_id,batch_id) SELECT run_id,application_id,candidate_id,$2 FROM card_profiles WHERE run_id=$1 AND application_id=ANY($3::uuid[])',[run.id,batchId,ids]);
   await client.query("UPDATE card_runs SET profile_cursor=$2,profile_count=profile_count+$3,status='preparing',failure=NULL,lease_until=NULL WHERE id=$1",[run.id,ids[ids.length-1],ids.length]);
   await cardEvent(client,run.id,run.trace_id,'cards.batch-requested',{runId:run.id,batchId});
  });
 }catch(error){
  const code=error instanceof Error&&/^[a-z_]+$/.test(error.message)?error.message:'profile_preparation_failed';
  await pool.query("UPDATE card_runs SET status=CASE WHEN attempts>=9 THEN 'failed' ELSE 'blocked' END,attempts=attempts+1,failure=$3,lease_until=NULL,available_at=now()+LEAST(60,power(2,attempts))*interval '1 second' WHERE id=$1 AND lease_token=$2",[run.id,token,code]);
 }
 return true;
}
export async function finaliseCards(pool:pg.Pool){
 const token=randomUUID();
 const run=(await pool.query(`UPDATE card_runs SET status='validating',lease_token=$1,lease_until=now()+interval '60 seconds' WHERE id=(SELECT id FROM card_runs WHERE profiles_complete AND ready_count=expected_count AND status IN ('generating','validating') AND(lease_until IS NULL OR lease_until<now()) FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`,[token])).rows[0];
 if(!run)return false;
 try{
  const hash=createHash('sha256').update(`${run.allocation_run_id}\nadmit-card-v1\n`);let cursor:string|null=null;let count=0;
  while(true){
   const rows:pg.QueryResult<{application_id:string;digest:string}>=await pool.query(`SELECT application_id,digest FROM card_jobs WHERE run_id=$1 AND status='ready' AND application_id>COALESCE($2::uuid,'00000000-0000-0000-0000-000000000000') ORDER BY application_id LIMIT 10000`,[run.id,cursor]);
   if(!rows.rowCount)break;
   for(const row of rows.rows){hash.update(JSON.stringify([row.application_id,row.digest])+'\n');count++;}
   cursor=rows.rows[rows.rows.length-1]!.application_id;
   const owned=await pool.query("UPDATE card_runs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_token=$2",[run.id,token]);if(!owned.rowCount)throw new Error('Lost card manifest fence');
  }
  const digest=hash.digest('hex');if(count!==run.expected_count||(run.manifest_digest&&run.manifest_digest!==digest))throw new Error('Card manifest mismatch');
  await transaction(pool,async client=>{
   const current=(await client.query('SELECT * FROM card_runs WHERE id=$1 AND lease_token=$2 FOR UPDATE',[run.id,token])).rows[0];
   if(!current||current.ready_count!==current.expected_count)return;
   await client.query("UPDATE card_runs SET status='ready',manifest_digest=$2,ready_announced=true,failure=NULL,lease_until=NULL WHERE id=$1",[run.id,digest]);
   if(!current.ready_announced)await cardEvent(client,run.id,run.trace_id,'cards.run-ready',{runId:run.id,examId:run.exam_id,allocationRunId:run.allocation_run_id,count,digest});
  });
 }catch{
  await pool.query("UPDATE card_runs SET status='failed',failure='card_manifest_validation_failed',lease_until=NULL WHERE id=$1 AND lease_token=$2",[run.id,token]);
 }
 return true;
}
