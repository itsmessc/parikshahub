import { createHash, randomUUID } from 'node:crypto';
import type pg from 'pg';
import { transaction, type Clock } from '@parikshahub/platform';
import type { PaymentObservation } from '@parikshahub/contracts';
import { recordEvent } from './events.js';
import { applicationOpen, observeStatus, type PaymentStatus } from './payment-policy.js';

export class BusinessError extends Error {
  constructor(readonly code: string, readonly status = 409) { super(code); }
}
export const digest = (body: unknown) => createHash('sha256').update(JSON.stringify(body)).digest('hex');
export async function createPayment(pool: pg.Pool, candidateId: string, examId: string, key: string, traceId: string, clock: Clock) {
  return transaction(pool, async client => {
    // Serialise all fee requests for a candidate, including requests with different retry keys.
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [candidateId]);
    const requestDigest = digest({ examId });
    const prior = await client.query<{ request_digest: string; payment_id: string }>('SELECT * FROM idempotency_requests WHERE candidate_id=$1 AND idempotency_key=$2', [candidateId, key]);
    if (prior.rows[0] && prior.rows[0].request_digest !== requestDigest) throw new BusinessError('idempotency_key_reused');
    const applications = await client.query<{ id: string; fee_paise: number; application_deadline: Date }>('SELECT a.id,a.fee_paise,e.application_deadline FROM applications a JOIN exams e ON a.exam_id=e.id WHERE a.candidate_id=$1 AND a.exam_id=$2 FOR UPDATE OF a', [candidateId, examId]);
    const application = applications.rows[0];
    if (!application) throw new BusinessError('application_required');
    if (!application.fee_paise) throw new BusinessError('fee_waived');
    const existing = await client.query('SELECT id FROM payment_intents WHERE application_id=$1', [application.id]);
    if (!existing.rowCount && !applicationOpen(application.application_deadline, clock)) throw new BusinessError('payment_deadline_passed');
    const paymentId = randomUUID();
    const inserted = await client.query(`INSERT INTO payment_intents (id,application_id,status,amount_paise,currency,trace_id,created_at)
      VALUES ($1,$2,'pending',50000,'INR',$3,$4) ON CONFLICT(application_id) DO NOTHING RETURNING id`, [paymentId, application.id, traceId, clock.now()]);
    const payment = (await client.query<{ id: string; status: string }>('SELECT id,status FROM payment_intents WHERE application_id=$1', [application.id])).rows[0]!;
    await client.query('INSERT INTO idempotency_requests (candidate_id,idempotency_key,request_digest,payment_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [candidateId, key, requestDigest, payment.id]);
    if (inserted.rowCount) await recordEvent(client, clock, 'payment.requested', 'payment', payment.id, 1, traceId, { paymentId: payment.id, applicationId: application.id, amountPaise: 50000, currency: 'INR' });
    return payment;
  });
}

export async function applyObservation(pool: pg.Pool, observation: PaymentObservation, source: 'callback' | 'query' | 'charge', clock: Clock) {
  return transaction(pool, async client => {
    // Match createPayment's user -> application -> payment lock order, avoiding retry/callback deadlocks.
    const identity = (await client.query<{ candidate_id: string; application_id: string }>('SELECT a.candidate_id,a.id AS application_id FROM payment_intents p JOIN applications a ON a.id=p.application_id WHERE p.id=$1', [observation.paymentId])).rows[0];
    if (!identity) throw new BusinessError('unknown_payment', 404);
    await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE', [identity.candidate_id]);
    await client.query('SELECT id FROM applications WHERE id=$1 FOR UPDATE', [identity.application_id]);
    const payments = await client.query<{ id: string; application_id: string; status: PaymentStatus; gateway_transaction_id: string | null; trace_id: string }>('SELECT * FROM payment_intents WHERE id=$1 FOR UPDATE', [observation.paymentId]);
    const payment = payments.rows[0];
    if (!payment) throw new BusinessError('unknown_payment', 404);
    const bodyDigest = digest(observation);
    const prior = await client.query<{ digest: string }>('SELECT digest FROM payment_observations WHERE observation_id=$1', [observation.observationId]);
    if (prior.rows[0]) {
      if (prior.rows[0].digest !== bodyDigest) throw new BusinessError('observation_identity_conflict');
      return { duplicate: true };
    }
    await client.query('INSERT INTO payment_observations (observation_id,payment_id,source,body,digest,received_at) VALUES ($1,$2,$3,$4,$5,$6)', [observation.observationId, payment.id, source, observation, bodyDigest, clock.now()]);
    if (payment.gateway_transaction_id && payment.gateway_transaction_id !== observation.gatewayTransactionId) {
      await client.query('UPDATE payment_intents SET reconciliation_required=true WHERE id=$1', [payment.id]);
      return { duplicate: false, conflict: true };
    }
    const next = observeStatus(payment.status, observation.status);
    await client.query(`UPDATE payment_intents SET status=$2, gateway_transaction_id=COALESCE(gateway_transaction_id,$3),
      reconciliation_required=reconciliation_required OR $4, confirmed_at=CASE WHEN $2='confirmed' THEN COALESCE(confirmed_at,$5) ELSE confirmed_at END WHERE id=$1`, [payment.id, next.status, observation.gatewayTransactionId, next.conflict, clock.now()]);
    if (next.status === 'confirmed') {
      const ledger = await client.query(`INSERT INTO fee_ledger(payment_id,application_id,amount_paise,currency,gateway_transaction_id,recorded_at)
        VALUES($1,$2,50000,'INR',$3,$4) ON CONFLICT(payment_id) DO NOTHING RETURNING payment_id`, [payment.id, payment.application_id, observation.gatewayTransactionId, clock.now()]);
      await client.query('UPDATE payment_work SET completed_at=$2 WHERE payment_id=$1', [payment.id, clock.now()]);
      if (ledger.rowCount) {
        await recordEvent(client, clock, 'payment.confirmed', 'payment', payment.id, 2, payment.trace_id, { paymentId: payment.id, purpose: 'exam-fee', referenceId: payment.application_id, amountPaise: 50000, currency: 'INR' });
        const app = (await client.query<{ candidate_id: string; exam_id: string; version: number }>('UPDATE applications SET eligible=true,version=version+1 WHERE id=$1 RETURNING candidate_id,exam_id,version', [payment.application_id])).rows[0]!;
        await recordEvent(client, clock, 'application.eligibility-changed', 'application', payment.application_id, app.version, payment.trace_id, { applicationId: payment.application_id, examId: app.exam_id, candidateId: app.candidate_id, eligible: true, reason: 'fee-confirmed', version: app.version });
      }
    }
    return { duplicate: false, conflict: next.conflict };
  });
}
