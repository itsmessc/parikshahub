import { randomUUID, timingSafeEqual } from 'node:crypto';
import express, { type RequestHandler, type ErrorRequestHandler } from 'express';
import { z } from 'zod';
import { gatewayCaseSchema, gatewayChargeSchema } from '@parikshahub/contracts';
import { database, signPayload, transaction } from '@parikshahub/platform';
import { settings } from './config.js';

const config = await settings();
const { pool } = database(config.databaseUrl);
const app = express();
app.disable('x-powered-by'); app.use(express.json({ limit: '16kb' }));
const guard = (expected: string): RequestHandler => (req, res, next) => {
  const actual = Buffer.from(req.headers.authorization?.replace(/^Bearer /, '') ?? '');
  const target = Buffer.from(expected);
  if (actual.length !== target.length || !timingSafeEqual(actual, target)) { res.status(401).json({ code: 'unauthorised_simulator_access' }); return; } next();
};
app.get('/health/ready', async (_req, res) => { await pool.query('SELECT 1'); res.json({ status: 'ready' }); });
app.use('/payments', guard(config.apiToken));
app.use('/control', guard(config.controlToken));
app.post('/control/cases', async (req, res) => {
  const input = gatewayCaseSchema.parse(req.body);
  await pool.query('INSERT INTO simulation_cases(case_id,payment_id,mode) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [input.caseId, input.paymentId, input.mode]);
  res.status(201).json({ caseId: input.caseId });
});
app.post('/control/cases/:caseId/advance', async (req, res) => {
  const id = z.uuid().parse(req.params.caseId);
  const { seconds } = z.object({ seconds: z.number().int().min(0).max(86400) }).strict().parse(req.body);
  const result = await pool.query('UPDATE simulation_cases SET virtual_seconds=virtual_seconds+$2 WHERE case_id=$1 RETURNING virtual_seconds AS "virtualSeconds"', [id, seconds]);
  if (!result.rowCount) { res.status(404).json({ code: 'unknown_case' }); return; } res.json(result.rows[0]);
});
app.get('/control/cases/:caseId', async (req, res) => {
  const id = z.uuid().parse(req.params.caseId);
  const row = (await pool.query(`SELECT s.case_id AS "caseId",s.virtual_seconds AS "virtualSeconds",s.mode,
    (SELECT count(*)::int FROM charges WHERE case_id=s.case_id) AS "chargeCount",
    (SELECT count(*)::int FROM charges WHERE case_id=s.case_id AND debit_applied) AS "debitCount",
    (SELECT COALESCE(sum(charge_requests),0)::int FROM charges WHERE case_id=s.case_id) AS "chargeRequests",
    (SELECT COALESCE(sum(response_timeouts),0)::int FROM charges WHERE case_id=s.case_id) AS "timeoutResponses",
    (SELECT count(*)::int FROM callbacks WHERE case_id=s.case_id AND delivered_at IS NOT NULL) AS "callbacksDelivered",
    (SELECT count(*)::int FROM callbacks WHERE case_id=s.case_id AND delivered_at IS NULL) AS "callbacksPending"
    FROM simulation_cases s WHERE s.case_id=$1`, [id])).rows[0];
  if (!row) { res.status(404).json({ code: 'unknown_case' }); return; } res.json(row);
});
const observation = (paymentId: string, gatewayTransactionId: string, status: 'pending' | 'success' | 'failed') => ({ observationId: randomUUID(), paymentId, gatewayTransactionId, status, amountPaise: 50000 as const, currency: 'INR' as const, observedAt: new Date().toISOString() });
app.post('/payments', async (req, res) => {
  const input = gatewayChargeSchema.parse(req.body);
  if (req.headers['idempotency-key'] !== input.paymentId) { res.status(409).json({ code: 'provider_key_mismatch' }); return; }
  const result = await transaction(pool, async client => {
    await client.query("INSERT INTO simulation_cases(case_id,payment_id,mode) VALUES($1,$1,'normal') ON CONFLICT(payment_id) DO NOTHING", [input.paymentId]);
    const scenario = (await client.query<{ case_id: string; mode: string; virtual_seconds: number }>('SELECT * FROM simulation_cases WHERE payment_id=$1 FOR UPDATE', [input.paymentId])).rows[0]!;
    const created = await client.query<{ gateway_transaction_id: string }>(`INSERT INTO charges(payment_id,gateway_transaction_id,amount_paise,currency,case_id,debit_applied)
      VALUES($1,$2,50000,'INR',$3,$4) ON CONFLICT(payment_id) DO NOTHING RETURNING gateway_transaction_id`, [input.paymentId, randomUUID(), scenario.case_id, scenario.mode !== 'pending']);
    if (!created.rowCount) await client.query('UPDATE charges SET charge_requests=charge_requests+1 WHERE payment_id=$1', [input.paymentId]);
    const charge = (await client.query<{ gateway_transaction_id: string }>('SELECT gateway_transaction_id FROM charges WHERE payment_id=$1', [input.paymentId])).rows[0]!;
    const body = observation(input.paymentId, charge.gateway_transaction_id, scenario.mode === 'pending' ? 'pending' : 'success');
    if (created.rowCount && scenario.mode !== 'pending') {
      for (const due of scenario.mode === 'timeout-duplicate-late' ? [scenario.virtual_seconds + 1, scenario.virtual_seconds + 3601] : [scenario.virtual_seconds])
        await client.query('INSERT INTO callbacks(id,case_id,body,due_seconds) VALUES($1,$2,$3,$4)', [randomUUID(), scenario.case_id, body, due]);
    }
    return { body, mode: scenario.mode };
  });
  if (result.mode === 'timeout-duplicate-late') {
    // Charge is already committed. The caller's 2s deadline expires before this response.
    res.once('close', () => { if (!res.writableFinished) void pool.query('UPDATE charges SET response_timeouts=response_timeouts+1 WHERE payment_id=$1', [input.paymentId]).catch(() => console.error(JSON.stringify({ code: 'timeout_evidence_failed' }))); });
    setTimeout(() => { if (!res.destroyed) res.json(result.body); }, 4000).unref(); return;
  }
  res.json(result.body);
});
app.get('/payments/:paymentId', async (req, res) => {
  const id = z.uuid().parse(req.params.paymentId);
  const charge = (await pool.query<{ gateway_transaction_id: string; mode: string; debit_applied: boolean }>('SELECT c.gateway_transaction_id,c.debit_applied,s.mode FROM charges c JOIN simulation_cases s ON c.case_id=s.case_id WHERE c.payment_id=$1', [id])).rows[0];
  if (!charge) { res.status(404).json({ code: 'not_found' }); return; }
  await pool.query('UPDATE charges SET status_queries=status_queries+1 WHERE payment_id=$1', [id]);
  res.json(observation(id, charge.gateway_transaction_id, charge.mode === 'conflict' ? 'failed' : charge.debit_applied ? 'success' : 'pending'));
});
// Protected injection of a contradictory/stale observation; it never creates another debit.
app.post('/control/cases/:caseId/observation', async (req, res) => {
  const id = z.uuid().parse(req.params.caseId);
  const { status } = z.object({ status: z.enum(['pending', 'success', 'failed']) }).strict().parse(req.body);
  const charge = (await pool.query<{ payment_id: string; gateway_transaction_id: string }>('SELECT * FROM charges WHERE case_id=$1', [id])).rows[0];
  if (!charge) { res.status(404).json({ code: 'no_charge' }); return; }
  if (status === 'success') await pool.query('UPDATE charges SET debit_applied=true WHERE payment_id=$1', [charge.payment_id]);
  await pool.query('INSERT INTO callbacks(id,case_id,body,due_seconds) VALUES($1,$2,$3,0)', [randomUUID(), id, observation(charge.payment_id, charge.gateway_transaction_id, status)]);
  res.status(202).json({ scheduled: true });
});

let delivering = false;
async function dispatchOne() {
  const job = (await pool.query<{ id: string; body: unknown }>(`UPDATE callbacks SET lease_until=now()+interval '10 seconds'
    WHERE id=(SELECT cb.id FROM callbacks cb JOIN simulation_cases s USING(case_id)
      WHERE cb.delivered_at IS NULL AND cb.due_seconds<=s.virtual_seconds AND cb.retry_at<=now()
      AND (cb.lease_until IS NULL OR cb.lease_until<now()) ORDER BY cb.due_seconds,cb.id FOR UPDATE OF cb SKIP LOCKED LIMIT 1)
    RETURNING id,body`)).rows[0];
  if (!job) return;
  try {
    const body = Buffer.from(JSON.stringify(job.body));
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await fetch('http://applications-api:3000/api/v1/integrations/payment/callback', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Gateway-Timestamp': timestamp, 'X-Gateway-Signature': signPayload(config.callbackSecret, timestamp, body) }, body, signal: AbortSignal.timeout(2000) });
    if (!response.ok) throw new Error('callback_rejected');
    await pool.query('UPDATE callbacks SET delivered_at=now(),lease_until=NULL,attempts=attempts+1 WHERE id=$1', [job.id]);
  } catch { await pool.query("UPDATE callbacks SET lease_until=NULL,attempts=attempts+1,retry_at=now()+LEAST(60,power(2,LEAST(attempts,6)))*interval '1 second' WHERE id=$1", [job.id]); }
}
const timer = setInterval(() => {
  if (!delivering) { delivering = true; void dispatchOne().catch(() => console.error(JSON.stringify({ code: 'callback_dispatch_failed' }))).finally(() => { delivering = false; }); }
}, 200);
const errors: ErrorRequestHandler = (error: unknown, _req, res, _next) => { res.status(error instanceof z.ZodError ? 422 : 500).json({ code: error instanceof z.ZodError ? 'invalid_request' : 'gateway_error' }); };
app.use(errors);
const server = app.listen(3000, '0.0.0.0');
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { clearInterval(timer); server.close(() => { void pool.end().then(() => process.exit(0)); }); setTimeout(() => process.exit(1), 5000).unref(); });
