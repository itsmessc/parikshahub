import type pg from 'pg';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { applicationEventSchema,rosterEventSchema } from '@parikshahub/contracts';
import { receiveRoster } from './roster.js';
import { publishConfirmed, transaction } from '@parikshahub/platform';

export async function projectApplicant(pool: pg.Pool, channel: ConfirmChannel, message: ConsumeMessage) {
  let event;
  try { event = applicationEventSchema.or(rosterEventSchema).parse(JSON.parse(message.content.toString())); }
  catch { await publishConfirmed(channel, 'exam-operations.work.v1', 'dead', message.content); channel.ack(message); return; }
  try {
    if(event.type==='application.roster-page'||event.type==='application.roster-sealed'){await receiveRoster(pool,event);channel.ack(message);return;}
    if (event.type === 'application.submitted' || event.type === 'application.eligibility-changed') {
      const fact = event;
      await transaction(pool, async client => {
        const receipt = await client.query('INSERT INTO inbox(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING event_id', ['operations.applicants.v1', fact.eventId]);
        if (!receipt.rowCount) return;
        const p = fact.payload;
        await client.query('INSERT INTO exam_state(exam_id) VALUES($1) ON CONFLICT DO NOTHING', [p.examId]);
        await client.query('SELECT exam_id FROM exam_state WHERE exam_id=$1 FOR UPDATE', [p.examId]);
        await client.query('INSERT INTO applicant_projection(application_id,exam_id,candidate_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [p.applicationId,p.examId,p.candidateId]);
        const old = (await client.query<{ eligibility_version: number; submitted: unknown; candidate_id: string; exam_id: string }>('SELECT * FROM applicant_projection WHERE application_id=$1 FOR UPDATE', [p.applicationId])).rows[0]!;
        if (old.candidate_id !== p.candidateId || old.exam_id !== p.examId) throw new Error('Projection identity conflict');
        const version = fact.type === 'application.submitted' ? fact.payload.eligibilityVersion : fact.payload.version;
        let changed = false;
        if (fact.type === 'application.submitted' && !old.submitted) {
          await client.query('UPDATE applicant_projection SET submitted=$2 WHERE application_id=$1', [p.applicationId,fact.payload]); changed = true;
        }
        if (version > old.eligibility_version) {
          await client.query('UPDATE applicant_projection SET eligibility_version=$2,eligible=$3 WHERE application_id=$1', [p.applicationId,version,p.eligible]); changed = true;
        }
        if (changed) await client.query('UPDATE exam_state SET projection_version=projection_version+1 WHERE exam_id=$1', [p.examId]);
        await client.query('INSERT INTO event_history(event_id,body) VALUES($1,$2) ON CONFLICT DO NOTHING', [fact.eventId,fact]);
      });
    }
    channel.ack(message);
  } catch {
    const attempt = Number(message.properties.headers?.attempt ?? 0);
    await publishConfirmed(channel, 'exam-operations.work.v1', attempt >= 5 ? 'dead' : 'projection-retry', message.content, { attempt: attempt+1 });
    channel.ack(message);
  }
}
