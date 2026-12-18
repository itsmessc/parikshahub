import { setTimeout as delay } from 'node:timers/promises';
import type { ConfirmChannel, ConsumeMessage } from 'amqplib';
import type pg from 'pg';
import { probeEventSchema } from '@parikshahub/contracts';
import { probeQueue, publishConfirmed, transaction } from '@parikshahub/platform';

export async function consumeProbe(pool: pg.Pool, channel: ConfirmChannel, message: ConsumeMessage): Promise<void> {
  try {
    const raw: unknown = JSON.parse(message.content.toString('utf8'));
    const parsed = probeEventSchema.safeParse(raw);
    if (!parsed.success) { channel.nack(message, false, false); return; }
    const event = parsed.data;
    const applied = await transaction(pool, async client => {
      const inbox = await client.query('INSERT INTO inbox (consumer, event_id) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING event_id', ['results.foundation.v1', event.eventId]);
      if (!inbox.rowCount) return false;
      await client.query(`INSERT INTO foundation_receipts (probe_id, event_id, effect_count) VALUES ($1, $2, 1)
        ON CONFLICT (probe_id) DO UPDATE SET effect_count = foundation_receipts.effect_count + 1`, [event.payload.probeId, event.eventId]);
      await client.query('INSERT INTO event_history (event_id, body) VALUES ($1, $2) ON CONFLICT DO NOTHING', [event.eventId, event]);
      return true;
    });
    console.log(JSON.stringify({ code: 'probe_committed', eventId: event.eventId, traceId: event.traceId, applied }));
    // Only the isolated fault-test container enables this boundary. No HTTP control.
    if (applied && process.env.NODE_ENV === 'test' && process.env.FOUNDATION_PAUSE_AFTER_COMMIT === 'true') await delay(60000);
    channel.ack(message);
  } catch {
    const attempt = Number(message.properties.headers?.['foundation-attempt'] ?? 0);
    if (attempt >= 5) { channel.nack(message, false, false); return; }
    // Publish-confirm before ack: failure here leaves the original unacked for restart.
    await publishConfirmed(channel, '', `${probeQueue}.retry`, message.content, { 'foundation-attempt': attempt + 1 });
    channel.ack(message);
  }
}
