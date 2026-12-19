import { randomUUID } from 'node:crypto';
import type { Express, RequestHandler, ErrorRequestHandler } from 'express';
import type pg from 'pg';
import { z } from 'zod';
import { applicationSchema, demoExamId, paymentRequestSchema, paymentObservationSchema } from '@parikshahub/contracts';
import { transaction, verifyPayload, passwordHash, requireAdmin, type Clock } from '@parikshahub/platform';
import { applicationOpen } from '../domain/payment-policy.js';
import { recordEvent } from '../domain/events.js';
import { applyObservation, BusinessError, createPayment, digest } from '../domain/payments.js';

export function candidateRoutes(app: Express, pool: pg.Pool, authenticate: RequestHandler, clock: Clock, callbackSecret: string) {
  app.post('/api/v1/admin/demo/exams',authenticate,requireAdmin,async(req,res)=>{
    if(process.env.LOCAL_DEMO_CONTROLS!=='true'){res.status(404).json({code:'not_found'});return;}
    const {examId}=z.object({examId:z.uuid()}).strict().parse(req.body);
    await pool.query("INSERT INTO exams(id,name,application_deadline,fee_paise,currency) VALUES($1,'Isolated synthetic exam','2030-01-01T00:00:00Z',50000,'INR') ON CONFLICT DO NOTHING",[examId]);
    res.status(201).json({examId});
  });
  app.post('/api/v1/admin/demo/candidates', authenticate, requireAdmin, async (req, res) => {
    if (process.env.LOCAL_DEMO_CONTROLS !== 'true') { res.status(404).json({ code: 'not_found' }); return; }
    const input = z.object({ email: z.email().regex(/@demo\.local$/), waiverEligible: z.boolean() }).strict().parse(req.body);
    const hashed = await passwordHash('DemoOnly!2026');
    const result = await pool.query(`INSERT INTO users(id,email,password_hash,role,fee_waiver_eligible) VALUES($1,$2,$3,'candidate',$4)
      ON CONFLICT(email) DO NOTHING RETURNING id`, [randomUUID(), input.email.toLowerCase(), hashed, input.waiverEligible]);
    const user = result.rows[0] ?? (await pool.query('SELECT id FROM users WHERE email=$1', [input.email.toLowerCase()])).rows[0];
    res.status(201).json(user);
  });
  const candidate: RequestHandler = (_req, res, next) => {
    if (res.locals.identity.role !== 'candidate') { res.status(403).json({ code: 'candidate_required' }); return; } next();
  };
  app.get('/api/v1/me/exams', authenticate, candidate, async (_req, res) => {
    const result = await pool.query(`SELECT e.id,e.name FROM exams e
      WHERE e.id=$2 OR EXISTS(SELECT 1 FROM applications a WHERE a.exam_id=e.id AND a.candidate_id=$1)
      ORDER BY (e.id=$2) DESC,e.id LIMIT 100`, [res.locals.identity.sub,demoExamId]);
    res.json({exams:result.rows});
  });
  app.put('/api/v1/me/application', authenticate, candidate, async (req, res) => {
    const input = applicationSchema.parse(req.body);
    if (new Date(input.dateOfBirth) >= clock.now()) throw new BusinessError('invalid_date_of_birth', 422);
    const candidateId = res.locals.identity.sub as string;
    const result = await transaction(pool, async client => {
      const user = (await client.query<{ fee_waiver_eligible: boolean }>('SELECT fee_waiver_eligible FROM users WHERE id=$1 FOR UPDATE', [candidateId])).rows[0]!;
      const prior = (await client.query<{ id: string; request_digest: string }>('SELECT id,request_digest FROM applications WHERE candidate_id=$1 AND exam_id=$2', [candidateId, input.examId])).rows[0];
      const requestDigest = digest(input);
      if (prior) {
        if (prior.request_digest !== requestDigest) throw new BusinessError('application_already_submitted');
        return { id: prior.id, repeated: true };
      }
      const exam = (await client.query<{ application_deadline: Date }>('SELECT application_deadline FROM exams WHERE id=$1', [input.examId])).rows[0];
      if (!exam) throw new BusinessError('unknown_exam', 404);
      if (!applicationOpen(exam.application_deadline, clock)) throw new BusinessError('application_deadline_passed');
      const id = randomUUID();
      await client.query(`INSERT INTO applications(id,candidate_id,exam_id,full_name,date_of_birth,district_preferences,ground_floor,scribe,request_digest,fee_paise,eligible,applied_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`, [id, candidateId, input.examId, input.fullName, input.dateOfBirth, JSON.stringify(input.districtPreferences), input.groundFloor, input.scribe, requestDigest, user.fee_waiver_eligible ? 0 : 50000, user.fee_waiver_eligible, clock.now()]);
      await recordEvent(client, clock, 'application.submitted', 'application', id, 1, res.locals.traceId as string, {
        applicationId: id, examId: input.examId, candidateId, appliedAt: clock.now().toISOString(), preferences: input.districtPreferences,
        needs: { groundFloor: input.groundFloor, scribe: input.scribe }, eligible: user.fee_waiver_eligible, eligibilityVersion: 1,
      });
      return { id, repeated: false };
    });
    res.status(result.repeated ? 200 : 201).json(result);
  });
  app.get('/api/v1/me/application', authenticate, candidate, async (req, res) => {
    const examId = z.uuid().parse(req.query.examId ?? demoExamId);
    const result = await pool.query(`SELECT id,exam_id AS "examId",full_name AS "fullName",to_char(date_of_birth,'YYYY-MM-DD') AS "dateOfBirth",
      district_preferences AS "districtPreferences",ground_floor AS "groundFloor",scribe,fee_paise AS "feePaise",eligible,version,applied_at AS "appliedAt"
      FROM applications WHERE candidate_id=$1 AND exam_id=$2`, [res.locals.identity.sub, examId]);
    if (!result.rowCount) { res.status(404).json({ code: 'application_not_found' }); return; }
    res.json(result.rows[0]);
  });
  app.post('/api/v1/me/payment-intents', authenticate, candidate, async (req, res) => {
    const { examId } = paymentRequestSchema.parse(req.body);
    const key = z.string().regex(/^[\w:.-]{1,128}$/).parse(req.headers['idempotency-key']);
    const result = await createPayment(pool, res.locals.identity.sub as string, examId, key, res.locals.traceId as string, clock);
    res.status(202).json({ paymentId: result.id, status: result.status, statusUrl: `/api/v1/me/payment-status?examId=${examId}` });
  });
  app.get('/api/v1/me/payment-status', authenticate, candidate, async (req, res) => {
    const examId = z.uuid().parse(req.query.examId ?? demoExamId);
    const result = await pool.query(`SELECT a.id AS "applicationId",a.fee_paise AS "feePaise",a.eligible,
      p.id AS "paymentId",COALESCE(p.status,CASE WHEN a.fee_paise=0 THEN 'waived' ELSE 'unpaid' END) AS status,
      COALESCE(p.reconciliation_required,false) AS "reconciliationRequired",p.confirmed_at AS "confirmedAt"
      FROM applications a LEFT JOIN payment_intents p ON p.application_id=a.id WHERE a.candidate_id=$1 AND a.exam_id=$2`, [res.locals.identity.sub, examId]);
    if (!result.rowCount) { res.status(404).json({ code: 'application_required' }); return; }
    res.json(result.rows[0]);
  });
  app.post('/api/v1/integrations/payment/callback', async (req, res) => {
    const timestamp = String(req.headers['x-gateway-timestamp'] ?? '');
    const signature = String(req.headers['x-gateway-signature'] ?? '');
    if (!verifyPayload(callbackSecret, timestamp, res.locals.rawBody as Buffer, signature, clock.now())) { res.status(401).json({ code: 'invalid_gateway_signature' }); return; }
    const observation = paymentObservationSchema.parse(req.body);
    const result = await applyObservation(pool, observation, 'callback', clock);
    res.json({ recorded: true, ...result });
  });
  app.get('/api/v1/admin/payments/:paymentId/audit', authenticate, async (req, res) => {
    if (!['board-admin', 'finance'].includes(res.locals.identity.role as string)) { res.status(403).json({ code: 'forbidden' }); return; }
    const paymentId = z.uuid().parse(req.params.paymentId);
    const payment = (await pool.query('SELECT id,status,reconciliation_required AS "reconciliationRequired" FROM payment_intents WHERE id=$1', [paymentId])).rows[0];
    if (!payment) throw new BusinessError('unknown_payment', 404);
    const counts = (await pool.query(`SELECT
      (SELECT count(*)::int FROM fee_ledger WHERE payment_id=$1) AS "ledgerEntries",
      (SELECT count(*)::int FROM event_history WHERE body->>'type'='payment.confirmed' AND body->'payload'->>'paymentId'=$1::text) AS "confirmationEvents",
      (SELECT count(*)::int FROM payment_observations WHERE payment_id=$1 AND source='callback') AS "callbackObservations"`, [paymentId])).rows[0];
    res.json({ ...payment, ...counts });
  });
}
export const businessErrors: ErrorRequestHandler = (error: unknown, _req, res, next) => {
  if(error&&typeof error==='object'&&'constraint'in error&&error.constraint==='exam_roster_closed'){res.status(409).json({code:'exam_roster_closed'});return;}
  if (error instanceof BusinessError) { res.status(error.status).json({ code: error.code, traceId: res.locals.traceId }); return; }
  next(error);
};
