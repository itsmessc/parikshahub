import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { transaction,type ObjectStorage,type Clock } from '@parikshahub/platform';
import { recordEvent } from '../domain/events.js';
export async function processPhoto(pool:pg.Pool,storage:ObjectStorage,clock:Clock){
 const token=randomUUID();
 const photo=(await pool.query(`UPDATE application_photos SET state='running',lease_token=$1,lease_until=now()+interval '60 seconds' WHERE application_id=(SELECT application_id FROM application_photos WHERE (state='queued' AND available_at<=now()) OR(state='running' AND lease_until<now()) ORDER BY application_id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`,[token])).rows[0];
 if(!photo)return false;
 try{
  await storage.writeVerified(photo.object_key,photo.bytes,photo.content_type);
  await transaction(pool,async client=>{
   const changed=await client.query("UPDATE application_photos SET state='ready',bytes=NULL,lease_until=NULL WHERE application_id=$1 AND lease_token=$2 AND state='running' RETURNING application_id",[photo.application_id,token]);
   if(!changed.rowCount)return;
   const app=(await client.query('SELECT candidate_id,exam_id FROM applications WHERE id=$1',[photo.application_id])).rows[0];
   await recordEvent(client,clock,'application.photo-ready','photo',photo.application_id,1,photo.trace_id,{applicationId:photo.application_id,examId:app.exam_id,candidateId:app.candidate_id,version:1,digest:photo.digest,storageKey:photo.object_key});
  });
 }catch{
  await pool.query("UPDATE application_photos SET attempts=attempts+1,available_at=now()+LEAST(60,power(2,attempts))*interval '1 second',state=CASE WHEN attempts>=5 THEN 'failed' ELSE 'queued' END,lease_until=NULL WHERE application_id=$1 AND lease_token=$2 AND state='running'",[photo.application_id,token]);
 }
 return true;
}
