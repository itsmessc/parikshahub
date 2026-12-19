import type pg from 'pg';
import type { ConfirmChannel,ConsumeMessage } from 'amqplib';
import { scoredCohort, scoreManifestRows } from '@parikshahub/contracts';
import { bytesDigest,publishConfirmed,transaction } from '@parikshahub/platform';

export async function consumeScoring(pool:pg.Pool,channel:ConfirmChannel,message:ConsumeMessage){
 let parsed;
 try{parsed=scoredCohort.safeParse(JSON.parse(message.content.toString('utf8')));}
 catch{channel.nack(message,false,false);return;}
 if(!parsed.success){channel.nack(message,false,false);return;}
 const event=parsed.data,data=event.payload;
 if(data.results.length!==data.expectedCount||new Set(data.results.map(r=>r.candidateId)).size!==data.expectedCount||bytesDigest(Buffer.from(scoreManifestRows(data.results)))!==data.manifestDigest){
  channel.nack(message,false,false);return;
 }
 try{
  await transaction(pool,async db=>{
   const check=await db.query("INSERT INTO inbox(consumer,event_id) VALUES('results.scoring.v1',$1) ON CONFLICT DO NOTHING RETURNING event_id",[event.eventId]);
   if(!check.rowCount)return;
   const {results,...meta}=data;
   const inserted=await db.query('INSERT INTO result_revisions(id,exam_id,version,digest,data) VALUES($1,$2,$3,$4,$5) ON CONFLICT(exam_id,version) DO NOTHING',[event.aggregateId,data.examId,data.version,data.manifestDigest,meta]);
   if(inserted.rowCount){
    await db.query('INSERT INTO candidate_results SELECT $1,(p->>\'candidateId\')::uuid,p FROM jsonb_array_elements($2::jsonb) p',[event.aggregateId,JSON.stringify(results)]);
   }else{
    const prior=await db.query<{digest:string}>('SELECT digest FROM result_revisions WHERE exam_id=$1 AND version=$2',[data.examId,data.version]);
    if(prior.rows[0]?.digest!==data.manifestDigest)throw new Error('Conflicting revision');
   }
   await db.query('INSERT INTO event_history(event_id,body) VALUES($1,$2) ON CONFLICT DO NOTHING',[event.eventId,event]);
  });
  channel.ack(message);
 }catch{
  const attempts=Number(message.properties.headers?.['score-attempt']??0);
  if(attempts>=5){channel.nack(message,false,false);return;}
  await publishConfirmed(channel,'results.work.v1','scoring-retry',message.content,{'score-attempt':attempts+1});
  channel.ack(message);
 }
}
