import { expect, test } from 'vitest';
import { signPayload, verifyPayload } from './signatures.js';
test('callback signature binds exact bytes and timestamp; forged and expired requests fail', () => {
  const body = Buffer.from('{"paymentId":"synthetic"}'); const secret = 'test-only-secret';
  const now = new Date('2026-12-05T10:00:00Z'); const timestamp = String(now.getTime() / 1000);
  const signature = signPayload(secret, timestamp, body);
  expect(verifyPayload(secret, timestamp, body, signature, now)).toBe(true);
  expect(verifyPayload(secret, timestamp, Buffer.from('{}'), signature, now)).toBe(false);
  expect(verifyPayload(secret, timestamp, body, signature, new Date(now.getTime() + 301000))).toBe(false);
  expect(verifyPayload(secret, timestamp, body, 'wrong', now)).toBe(false);
  expect(verifyPayload(secret, timestamp, undefined as unknown as Buffer, signature, now)).toBe(false);
});
