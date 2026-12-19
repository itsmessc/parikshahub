import type pg from 'pg';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import { z } from 'zod';
import { paymentObservationSchema, paymentRequestedEventSchema } from '@parikshahub/contracts';
import { publishConfirmed, transaction, type Clock } from '@parikshahub/platform';
import { applyObservation } from '../domain/payments.js';
import { gatewaySettingsSchema } from '../gateway-config.js';

export async function enqueuePayment(pool: pg.Pool, channel: ConfirmChannel, message: ConsumeMessage) {
  let event: z.infer<typeof paymentRequestedEventSchema>;
  try { event = paymentRequestedEventSchema.parse(JSON.parse(message.content.toString('utf8'))); }
  catch { channel.nack(message, false, false); return; }
  try {
    await transaction(pool, async client => {
      const inserted = await client.query('INSERT INTO inbox(consumer,event_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING event_id', ['applications.payments.v1', event.eventId]);
      if (inserted.rowCount) await client.query('INSERT INTO payment_work(payment_id) VALUES($1) ON CONFLICT DO NOTHING', [event.payload.paymentId]);
    });
    channel.ack(message);
  } catch {
    const attempt = Number(message.properties.headers?.['attempt'] ?? 0);
    if (attempt >= 5) { channel.nack(message, false, false); return; }
    await publishConfirmed(channel, 'applications.work.v1', 'retry', message.content, { attempt: attempt + 1 });
    channel.ack(message);
  }
}
export async function processPayment(pool: pg.Pool, settings: z.infer<typeof gatewaySettingsSchema>, clock: Clock): Promise<boolean> {
  const work = (await pool.query<{ payment_id: string; lease_token: string }>(`UPDATE payment_work SET lease_token=gen_random_uuid(),lease_until=now()+interval '15 seconds'
    WHERE payment_id=(SELECT payment_id FROM payment_work WHERE completed_at IS NULL AND available_at<=now()
      AND (lease_until IS NULL OR lease_until<now()) ORDER BY available_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING payment_id,lease_token`)).rows[0];
  if (!work) return false;
  try {
    const headers = { Authorization: `Bearer ${settings.apiToken}`, 'Content-Type': 'application/json' };
    // Always query first. A process may have died after an external charge but before saving its response.
    let response = await fetch(`${settings.url}/payments/${work.payment_id}`, { headers, signal: AbortSignal.timeout(2000) });
    let source: 'query' | 'charge' = 'query';
    if (response.status === 404) {
      source = 'charge';
      response = await fetch(`${settings.url}/payments`, { method: 'POST', headers: { ...headers, 'Idempotency-Key': work.payment_id }, body: JSON.stringify({ paymentId: work.payment_id, amountPaise: 50000, currency: 'INR' }), signal: AbortSignal.timeout(2000) });
    }
    if (!response.ok) throw new Error('gateway_unavailable');
    const observation = paymentObservationSchema.parse(await response.json());
    if (observation.paymentId !== work.payment_id) throw new Error('gateway_reference_mismatch');
    await applyObservation(pool, observation, source, clock);
    await pool.query(`UPDATE payment_work SET lease_until=NULL,available_at=now()+interval '2 seconds',attempts=attempts+1,last_error=NULL
      WHERE payment_id=$1 AND lease_token=$2`, [work.payment_id, work.lease_token]);
  } catch {
    await pool.query(`UPDATE payment_work SET lease_until=NULL,attempts=attempts+1,last_error='gateway_uncertain',
      available_at=now()+(LEAST(60,power(2,LEAST(attempts,6)))*(0.75+random()*0.5))*interval '1 second'
      WHERE payment_id=$1 AND lease_token=$2`, [work.payment_id, work.lease_token]);
  }
  return true;
}
