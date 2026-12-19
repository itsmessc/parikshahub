import amqp, { type ConfirmChannel } from 'amqplib';
import type pg from 'pg';
import { transaction } from './db.js';

export const exchange = 'parikshahub.events.v1';
export const probeQueue = 'results.foundation.v1';

export async function openBroker(url: string) {
  const connection = await amqp.connect(url);
  let closing = false;
  // Exit on disconnect; Compose restarts the process. State remains in PostgreSQL.
  connection.on('error', () => console.error(JSON.stringify({ code: 'broker_connection_failed' })));
  connection.on('close', () => { if (!closing) process.exit(1); });
  const channel = await connection.createConfirmChannel();
  channel.on('error', () => console.error(JSON.stringify({ code: 'broker_channel_failed' })));
  const close = async () => { closing = true; await channel.close(); await connection.close(); };
  return { connection, channel, close };
}
export async function publishConfirmed(channel: ConfirmChannel, target: string, key: string, body: Buffer, headers: Record<string, unknown> = {}): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    channel.publish(target, key, body, { persistent: true, contentType: 'application/json', headers }, (error: unknown) => error ? reject(error) : resolve());
  });
}

// Lease one committed event without holding a DB transaction across the broker call.
export async function relayOne(pool: pg.Pool, channel: ConfirmChannel): Promise<boolean> {
  const row = await transaction(pool, async client => {
    const result = await client.query<{ event_id: string; body: unknown; lease_token: string }>(`
      UPDATE outbox SET lease_token = gen_random_uuid(), lease_until = now() + interval '30 seconds'
      WHERE event_id = (SELECT event_id FROM outbox
        WHERE published_at IS NULL AND available_at <= now() AND (lease_until IS NULL OR lease_until < now())
        ORDER BY created_at, event_id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING event_id, body, lease_token`);
    return result.rows[0];
  });
  if (!row) return false;
  try {
    const body = row.body as { type: string };
    await publishConfirmed(channel, exchange, body.type, Buffer.from(JSON.stringify(body)));
    await pool.query('UPDATE outbox SET published_at = now(), lease_until = NULL WHERE event_id = $1 AND lease_token = $2', [row.event_id, row.lease_token]);
    return true;
  } catch (error) {
    await pool.query(`UPDATE outbox SET attempts = attempts + 1, lease_until = NULL,
      available_at = now() + (LEAST(300, power(2, LEAST(attempts, 8))) * (0.75 + random() * 0.5)) * interval '1 second'
      WHERE event_id = $1 AND lease_token = $2`, [row.event_id, row.lease_token]);
    throw error;
  }
}
