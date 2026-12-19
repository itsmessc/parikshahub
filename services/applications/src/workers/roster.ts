import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { transaction,systemClock,rosterPageDigest,rosterManifestDigest } from '@parikshahub/platform';
import { rosterEventSchema,type RosterMember } from '@parikshahub/contracts';
import { ZodError } from 'zod';
async function announce(client:pg.PoolClient,rosterId:string,traceId:string,type:string,payload:unknown){
 const event=rosterEventSchema.parse({eventId:randomUUID(),type,schemaVersion:1,aggregateType:'roster',aggregateId:rosterId,aggregateVersion:1,occurredAt:systemClock.now().toISOString(),traceId,correlationId:rosterId,causationId:traceId,producer:'applications',payload});
 await client.query('INSERT INTO outbox(event_id,body) VALUES($1,$2)',[event.eventId,event]);
 await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2)',[event.eventId,event]);
}
export async function seedRosterBatch(pool:pg.Pool):Promise<boolean>{
 return transaction(pool,async client=>{
  const job=(await client.query<{exam_id:string;total:number;seed:number;cursor:number}>("SELECT * FROM demo_roster_jobs WHERE status IN ('queued','running') ORDER BY exam_id FOR UPDATE SKIP LOCKED LIMIT 1")).rows[0];
  if(!job)return false;
  await client.query("SET LOCAL statement_timeout='120s'");
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[job.exam_id]);
  if((await client.query('SELECT 1 FROM roster_seals WHERE exam_id=$1',[job.exam_id])).rowCount)throw new Error('Seed after seal refused');
  const end=Math.min(job.total,job.cursor+5000);
  await client.query(`INSERT INTO users(id,email,password_hash,role,fee_waiver_eligible)
   SELECT overlay(overlay(md5($1::text||':candidate:'||i) placing '8' from 13) placing '8' from 17)::uuid,'bulk-'||$1::text||'-'||i||'@demo.local',u.password_hash,'candidate',true
   FROM generate_series($2::int,$3::int) i CROSS JOIN (SELECT password_hash FROM users WHERE email='candidate@demo.local') u ON CONFLICT DO NOTHING`,[job.exam_id,job.cursor,end-1]);
  await client.query(`INSERT INTO applications(id,candidate_id,exam_id,full_name,date_of_birth,district_preferences,ground_floor,scribe,request_digest,fee_paise,eligible,applied_at)
   SELECT overlay(overlay(md5($1::text||':application:'||i) placing '8' from 13) placing '8' from 17)::uuid,overlay(overlay(md5($1::text||':candidate:'||i) placing '8' from 13) placing '8' from 17)::uuid,$1::uuid,'Synthetic bulk candidate '||i,'1998-06-15',
   jsonb_build_array(mod(i+$4::int,30)+1,mod(i+$4::int+1,30)+1,mod(i+$4::int+2,30)+1),
   mod(i/30,10)=0,mod(i/30,20)=0,'synthetic-bulk-v1',0,true,'2026-12-05T04:30:00Z'::timestamptz+i*interval '1 millisecond'
   FROM generate_series($2::int,$3::int) i ON CONFLICT DO NOTHING`,[job.exam_id,job.cursor,end-1,job.seed]);
  await client.query("UPDATE demo_roster_jobs SET cursor=$2,status=CASE WHEN $2=total THEN 'complete' ELSE 'running' END WHERE exam_id=$1",[job.exam_id,end]);return true;
 });
}
export async function publishRosterPage(pool:pg.Pool):Promise<boolean>{
 let rosterId:string|undefined;
 try{return await transaction(pool,async client=>{
  const seal=(await client.query<{id:string;exam_id:string;cursor:string|null;page_count:number;expected_count:number;published_count:number;trace_id:string}>("SELECT * FROM roster_seals WHERE status='building' ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1")).rows[0];
  if(!seal)return false;
  rosterId=seal.id;
  const rows=await client.query<{id:string;candidate_id:string;applied_at:Date;district_preferences:number[];ground_floor:boolean;scribe:boolean}>(`SELECT id,candidate_id,applied_at,district_preferences,ground_floor,scribe FROM applications
   WHERE exam_id=$1 AND eligible AND id>COALESCE($2::uuid,'00000000-0000-0000-0000-000000000000') ORDER BY id LIMIT 1000`,[seal.exam_id,seal.cursor]);
  if(rows.rowCount){
   const members:RosterMember[]=rows.rows.map(x=>({id:x.id,candidateId:x.candidate_id,appliedAt:x.applied_at.toISOString(),preferences:x.district_preferences,groundFloor:x.ground_floor,scribe:x.scribe}));
   const digest=rosterPageDigest(members);
   await client.query('INSERT INTO roster_pages(roster_id,page_index,members,digest) VALUES($1,$2,$3,$4)',[seal.id,seal.page_count,JSON.stringify(members),digest]);
   await announce(client,seal.id,seal.trace_id,'application.roster-page',{rosterId:seal.id,examId:seal.exam_id,pageIndex:seal.page_count,members,digest});
   await client.query('UPDATE roster_seals SET cursor=$2,page_count=page_count+1,published_count=published_count+$3 WHERE id=$1',[seal.id,members[members.length-1]!.id,members.length]);
  }else{
   if(seal.published_count!==seal.expected_count)throw new Error('Source roster count changed');
   const pages=await client.query<{digest:string}>('SELECT digest FROM roster_pages WHERE roster_id=$1 ORDER BY page_index',[seal.id]);
   const digest=rosterManifestDigest(pages.rows.map(x=>x.digest));
   await client.query("UPDATE roster_seals SET status='sealed',digest=$2 WHERE id=$1",[seal.id,digest]);
   await announce(client,seal.id,seal.trace_id,'application.roster-sealed',{rosterId:seal.id,examId:seal.exam_id,count:seal.expected_count,pageCount:seal.page_count,digest});
  }return true;
 });}catch(error){
  // Invalid source facts cannot form a usable manifest. Retain the closed roster
  // for diagnosis while allowing unrelated exams to progress; never skip a page.
  if(error instanceof ZodError&&rosterId){
   await pool.query("UPDATE roster_seals SET status='failed' WHERE id=$1 AND status='building'",[rosterId]);
   console.error(JSON.stringify({service:'applications',code:'roster_invalid_source',rosterId}));
   return true;
  }
  throw error;
 }
}
