import { createPublicKey, randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { readFile } from 'node:fs/promises';
import { jwtVerify } from 'jose';
import { z } from 'zod';
import { roles } from '@parikshahub/contracts';
import type { RequestHandler } from 'express';

const scrypt = promisify(derive);
export async function passwordHash(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const key = await scrypt(password, salt, 64) as Buffer;
  return `${salt}:${key.toString('hex')}`;
}
export async function passwordMatches(password: string, encoded: string): Promise<boolean> {
  const [salt, digest] = encoded.split(':');
  if (!salt || !digest) return false;
  const actual = await scrypt(password, salt, 64) as Buffer;
  const expected = Buffer.from(digest, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
const claimsSchema = z.object({ sub: z.uuid(), role: z.enum(roles) });
export async function authentication(publicKeyFile: string): Promise<RequestHandler> {
  const key = createPublicKey(await readFile(publicKeyFile));
  return async (req, res, next) => {
    try {
      const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
      if (!token) { res.status(401).json({ code: 'authentication_required', traceId: res.locals.traceId }); return; }
      const { payload } = await jwtVerify(token, key, { issuer: 'parikshahub.applications', audience: 'parikshahub', algorithms: ['RS256'] });
      res.locals.identity = claimsSchema.parse(payload);
      next();
    } catch { res.status(401).json({ code: 'invalid_session', traceId: res.locals.traceId }); }
  };
}
export const requireAdmin: RequestHandler = (_req, res, next) => {
  if (res.locals.identity?.role !== 'board-admin') { res.status(403).json({ code: 'forbidden', traceId: res.locals.traceId }); return; }
  next();
};
