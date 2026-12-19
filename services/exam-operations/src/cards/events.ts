import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { documentEventSchema } from '@parikshahub/contracts';
import { systemClock } from '@parikshahub/platform';
export async function cardEvent(client:pg.PoolClient,runId:string,traceId:string,type:string,payload:unknown){
 const identity=payload as {batchId?:string;credentialId?:string};
 const aggregateType=type==='cards.batch-requested'?'card-batch':type==='credential.revoked'?'credential':'card-run';
 const aggregateId=identity.batchId??identity.credentialId??runId;
 const event=documentEventSchema.parse({eventId:randomUUID(),type,schemaVersion:1,aggregateType,aggregateId,aggregateVersion:1,occurredAt:systemClock.now().toISOString(),traceId,correlationId:runId,causationId:traceId,producer:'exam-operations',payload});
 await client.query('INSERT INTO outbox(event_id,body) VALUES($1,$2)',[event.eventId,event]);await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2)',[event.eventId,event]);return event;
}
