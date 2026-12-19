import { randomUUID } from 'node:crypto';
import { readFile,writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type pg from 'pg';
import type { ConfirmChannel,ConsumeMessage } from 'amqplib';
import { cardsBatchSchema,cardProfileSchema,documentSettingsSchema } from '@parikshahub/contracts';
import { loadConfig,database,objectStorage,openBroker,publishConfirmed,transaction,bytesDigest,type ObjectStorage } from '@parikshahub/platform';
import { renderCard } from './render.js';

async function handle(pool:pg.Pool,channel:ConfirmChannel,message:ConsumeMessage,storage:ObjectStorage,key:string){
 let event;try{event=cardsBatchSchema.parse(JSON.parse(message.content.toString()));if(event.aggregateId!==event.payload.batchId)throw new Error('Identity mismatch');}
 catch{await publishConfirmed(channel,'exam-operations.work.v1','dead',message.content);channel.ack(message);return;}
 const {runId,batchId}=event.payload;
 if((await pool.query('SELECT 1 FROM inbox WHERE consumer=$1 AND event_id=$2',['operations.cards.v1',event.eventId])).rowCount){channel.ack(message);return;}
 const batch=(await pool.query('SELECT 1 FROM card_batches WHERE id=$1 AND run_id=$2',[batchId,runId])).rowCount;
 if(!batch){await publishConfirmed(channel,'exam-operations.work.v1','dead',message.content);channel.ack(message);return;}
 const run=(await pool.query('SELECT * FROM card_runs WHERE id=$1',[runId])).rows[0]!;
 const settings=documentSettingsSchema.parse(run.settings);
 const jobs=await pool.query(`SELECT j.*,p.body AS profile,a.seat_number,s.centre_id,s.session_id,s.ground_floor,s.scribe
  FROM card_jobs j JOIN card_profiles p ON p.run_id=j.run_id AND p.application_id=j.application_id
  JOIN seat_assignments a ON a.run_id=$3 AND a.application_id=j.application_id JOIN run_pools s ON s.run_id=a.run_id AND s.pool_id=a.pool_id
  WHERE j.batch_id=$1 AND j.run_id=$2 ORDER BY j.application_id`,[batchId,runId,run.allocation_run_id]);
 let index=0;
 const concurrency=Math.min(16,Math.max(1,Number(process.env.CARD_CONCURRENCY??4)));
 await Promise.all(Array.from({length:concurrency},async()=>{
  while(index<jobs.rows.length){
   const job=jobs.rows[index++]!;if(job.status==='ready'||job.status==='failed')continue;
   const token=randomUUID();
   const claimed=await pool.query(`UPDATE card_jobs SET status='running',lease_token=$2,lease_until=now()+interval '90 seconds',attempts=attempts+1 WHERE id=$1 AND(status='queued' OR(status='running' AND lease_until<now())) RETURNING id`,[job.id,token]);
   if(!claimed.rowCount)continue;
   try{
    const bytes=await renderCard({profile:cardProfileSchema.parse(job.profile),seat:{centreId:job.centre_id,sessionId:job.session_id,seatNumber:job.seat_number,groundFloor:job.ground_floor,scribe:job.scribe},settings,credentialId:job.credential_id,createdAt:run.created_at,signingKey:key,origin:process.env.PUBLIC_ORIGIN??'http://localhost:8080'},storage);
    const digest=bytesDigest(bytes);if(job.digest&&job.digest!==digest)throw new Error('Immutable document digest changed');
    const objectKey=`cards/${runId}/${job.application_id}/admit-card-v1/${digest}.pdf`;
    await storage.writeVerified(objectKey,bytes,'application/pdf');
    await transaction(pool,async client=>{
     await client.query('SELECT id FROM card_runs WHERE id=$1 FOR UPDATE',[runId]);
     const done=await client.query("UPDATE card_jobs SET status='ready',object_key=$3,digest=$4,size=$5,issued_at=COALESCE(issued_at,now()),lease_until=NULL WHERE id=$1 AND lease_token=$2 AND status='running' RETURNING id",[job.id,token,objectKey,digest,bytes.length]);
     if(done.rowCount)await client.query('UPDATE card_runs SET ready_count=ready_count+1 WHERE id=$1',[runId]);
    });
   }catch{
    await transaction(pool,async client=>{
     await client.query('SELECT id FROM card_runs WHERE id=$1 FOR UPDATE',[runId]);
     const failure=(await client.query("UPDATE card_jobs SET status=CASE WHEN attempts>=6 THEN 'failed' ELSE 'queued' END,lease_until=NULL WHERE id=$1 AND lease_token=$2 AND status='running' RETURNING status",[job.id,token])).rows[0];
     if(failure?.status==='failed')await client.query("UPDATE card_runs SET status='failed',failure='card_artifact_processing_failed' WHERE id=$1",[runId]);
    });
   }
  }
 }));
 const remaining=(await pool.query("SELECT count(*) FILTER(WHERE status<>'ready')::int AS pending,count(*) FILTER(WHERE status='failed')::int AS failed FROM card_jobs WHERE batch_id=$1",[batchId])).rows[0]!;
 if(remaining.pending&&!remaining.failed){await publishConfirmed(channel,'exam-operations.work.v1','cards-retry',message.content);channel.ack(message);return;}
 await transaction(pool,async client=>{
  await client.query('INSERT INTO inbox(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING',['operations.cards.v1',event.eventId]);
  await client.query('UPDATE card_batches SET status=$2 WHERE id=$1',[batchId,remaining.failed?'failed':'ready']);
 });
 if(remaining.failed)await publishConfirmed(channel,'exam-operations.work.v1','dead',message.content);
 channel.ack(message);
}
const {pool}=database((await loadConfig()).databaseUrl);
const storage=await objectStorage();await storage.ensureBucket();
const key=await readFile('/run/config/card-signing-key','utf8');
console.log(JSON.stringify({service:'exam-operations',code:'card_worker_started'}));
const broker=await openBroker((await loadConfig()).brokerUrl);
await broker.channel.prefetch(1);
await broker.channel.consume('exam-operations.cards.bulk.v1',message=>{if(message)void handle(pool,broker.channel,message,storage,key).catch(()=>process.exit(1));},{noAck:false});
let stopping=false;for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>{stopping=true;});
while(!stopping){await writeFile('/tmp/worker-heartbeat',String(Date.now()));await delay(1000);}
await broker.close();await pool.end();
