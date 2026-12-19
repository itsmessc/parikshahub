import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { Clock } from '@parikshahub/platform';
import { applicationEventSchema } from '@parikshahub/contracts';
export async function recordEvent(client: pg.PoolClient, clock: Clock, type: string, aggregateType: string, aggregateId: string, aggregateVersion: number, traceId: string, payload: Record<string, unknown>) {
  const eventId = randomUUID();
  const event = applicationEventSchema.parse({ eventId, type, schemaVersion: 1, aggregateType, aggregateId, aggregateVersion,
    occurredAt: clock.now().toISOString(), traceId, correlationId: aggregateId, causationId: traceId, producer: 'applications', payload });
  await client.query('INSERT INTO outbox (event_id, body) VALUES ($1, $2)', [eventId, event]);
  await client.query('INSERT INTO event_history (event_id, body) VALUES ($1, $2)', [eventId, event]);
  return eventId;
}
