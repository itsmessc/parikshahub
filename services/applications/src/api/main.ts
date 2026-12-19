import { randomUUID, createPrivateKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { SignJWT } from 'jose';
import { sql } from 'drizzle-orm';
import { loginSchema, probeRequestSchema } from '@parikshahub/contracts';
import { authentication, createApi, database, loadConfig, passwordMatches, requireAdmin, startApi, systemClock, transaction } from '@parikshahub/platform';
import { candidateRoutes, businessErrors } from './candidates.js';
import { gatewaySettings } from '../gateway-config.js';
import { rosterRoutes } from './roster.js';
import { photoRoutes } from './photos.js';
import { objectStorage } from '@parikshahub/platform';

const config = await loadConfig();
const { pool, db } = database(config.databaseUrl);
const app = createApi('applications', pool);
const authenticate = await authentication(config.publicKeyFile);
const privateKey = createPrivateKey(await readFile('/run/config/signing-private.pem'));

// Bounded, database-backed login throttle works across API replicas.
app.post('/api/v1/auth/login', async (req, res) => {
  const input = loginSchema.parse(req.body);
  const email = input.email.toLowerCase();
  const attempt = await pool.query<{ attempts: number }>(`INSERT INTO login_attempts (email, window_start, attempts)
    VALUES ($1, date_trunc('minute', now()), 1) ON CONFLICT (email) DO UPDATE
    SET attempts = CASE WHEN login_attempts.window_start < date_trunc('minute', now()) THEN 1 ELSE login_attempts.attempts + 1 END,
    window_start = date_trunc('minute', now()) RETURNING attempts`, [email]);
  if ((attempt.rows[0]?.attempts ?? 100) > 10) { res.setHeader('Retry-After', '60'); res.status(429).json({ code: 'login_rate_limited' }); return; }
  const users = await db.execute<{ id: string; password_hash: string; role: string }>(sql`SELECT id, password_hash, role FROM users WHERE email = ${email}`);
  const user = users.rows[0];
  // A seeded dummy hash makes unknown-user verification take the same expensive path.
  const dummy = await pool.query<{ password_hash: string }>("SELECT password_hash FROM users WHERE email = 'candidate@demo.local'");
  const valid = await passwordMatches(input.password, user?.password_hash ?? dummy.rows[0]!.password_hash);
  if (!user || !valid) { res.status(401).json({ code: 'invalid_credentials', traceId: res.locals.traceId }); return; }
  const token = await new SignJWT({ role: user.role }).setProtectedHeader({ alg: 'RS256' }).setSubject(user.id)
    .setIssuer('parikshahub.applications').setAudience('parikshahub').setIssuedAt().setExpirationTime('15m').sign(privateKey);
  res.json({ accessToken: token, role: user.role, expiresIn: 900 });
});
app.get('/api/v1/me', authenticate, (_req, res) => { res.json(res.locals.identity); });

// Diagnostic only: lets us verify DB -> broker -> other owner's DB before adding payments.
app.post('/api/v1/admin/foundation/probes', authenticate, requireAdmin, async (req, res) => {
  const { probeId } = probeRequestSchema.parse(req.body);
  const traceId = res.locals.traceId as string;
  const outcome = await transaction(pool, async client => {
    const eventId = randomUUID();
    const inserted = await client.query('INSERT INTO foundation_probes (probe_id, event_id) VALUES ($1, $2) ON CONFLICT (probe_id) DO NOTHING RETURNING probe_id', [probeId, eventId]);
    if (inserted.rowCount) {
      const event = { eventId, type: 'foundation.probe-requested', schemaVersion: 1, aggregateType: 'foundation-probe', aggregateId: probeId, aggregateVersion: 1,
        occurredAt: systemClock.now().toISOString(), traceId, correlationId: probeId, causationId: traceId, producer: 'applications', payload: { probeId } };
      await client.query('INSERT INTO outbox (event_id, body) VALUES ($1, $2)', [eventId, event]);
      await client.query('INSERT INTO event_history (event_id, body) VALUES ($1, $2)', [eventId, event]);
    }
    const result = await client.query<{ event_id: string }>('SELECT event_id FROM foundation_probes WHERE probe_id = $1', [probeId]);
    return result.rows[0]!;
  });
  res.status(202).json({ probeId, eventId: outcome.event_id, status: 'accepted' });
});
candidateRoutes(app, pool, authenticate, systemClock, (await gatewaySettings()).callbackSecret);
rosterRoutes(app,pool,authenticate);
await photoRoutes(app,pool,authenticate,await objectStorage());
app.use(businessErrors);
startApi(app, pool, 'applications');
