import { createHmac, timingSafeEqual } from 'node:crypto';
export function signPayload(secret: string, timestamp: string, body: Buffer): string {
  return createHmac('sha256', secret).update(timestamp).update('.').update(body).digest('hex');
}
export function verifyPayload(secret: string, timestamp: string, body: Buffer, signature: string, now: Date): boolean {
  if (!Buffer.isBuffer(body) || !/^\d+$/.test(timestamp) || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const instant = Number(timestamp);
  if (!Number.isSafeInteger(instant) || Math.abs(now.getTime() - instant * 1000) > 300000) return false;
  return timingSafeEqual(Buffer.from(signPayload(secret, timestamp, body), 'hex'), Buffer.from(signature, 'hex'));
}
