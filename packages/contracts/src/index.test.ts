import { expect, test } from 'vitest';
import { randomUUID } from 'node:crypto';
import { probeEventSchema } from './index.js';
test('unknown event schema versions and malformed payloads cannot enter the diagnostic consumer', () => {
  const probeId = randomUUID();
  const valid = { eventId: randomUUID(), type: 'foundation.probe-requested', schemaVersion: 1,
    aggregateType: 'foundation-probe', aggregateId: probeId, aggregateVersion: 1,
    occurredAt: '2026-12-05T10:00:00Z', traceId: randomUUID(), correlationId: randomUUID(),
    causationId: randomUUID(), producer: 'applications', payload: { probeId } };
  expect(probeEventSchema.safeParse(valid).success).toBe(true);
  expect(probeEventSchema.safeParse({ ...valid, schemaVersion: 2 }).success).toBe(false);
  expect(probeEventSchema.safeParse({ ...valid, payload: { probeId: '../another-candidate' } }).success).toBe(false);
});
