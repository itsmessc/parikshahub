import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { demoExamId } from '@parikshahub/contracts';

const args = process.argv.slice(2).filter(x => x !== '--');
function argument(name: string, fallback: string) { const index = args.indexOf(name); return index < 0 ? fallback : args[index + 1] ?? fallback; }
const scenario = argument('--scenario', '1');
const seed = Number(argument('--seed', '42'));
if(scenario==='10'){await import('./scenario10.js');process.exit(0);}
if(scenario==='7'){await import('./scenario7.js');process.exit(0);}
if(scenario==='4'){await import('./scenario4.js');process.exit(0);}
if(scenario==='2'){await import('./scenario2.js');process.exit(0);}
if (scenario !== '1' || !Number.isSafeInteger(seed) || argument('--profile', 'small') !== 'small') throw new Error('Supported: --scenario 1 --seed <integer> --profile small. Other scenarios/profiles are not implemented.');
const runId = randomUUID(); const namespace = createHash('sha256').update(`${seed}:${runId}`).digest('hex').slice(0, 16);
const base = process.env.BASE_URL ?? 'http://localhost:8080';
const gateway = process.env.GATEWAY_URL ?? 'http://payment-gateway:3000';
const project = process.env.COMPOSE_PROJECT_NAME ?? 'algohire';
const { controlToken } = JSON.parse(await readFile(process.env.SCENARIO_CONTROL_FILE ?? '/run/scenario-control/gateway.json', 'utf8')) as { controlToken: string };
const docker = (...options: string[]) => execFileSync('docker', options, { encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const workerIds = docker('ps', '-aq', '--filter', `label=com.docker.compose.project=${project}`, '--filter', 'label=com.docker.compose.service=applications-worker').split(/\s+/).filter(Boolean);
assert.equal(workerIds.length, 1, 'Run scenario 1 in an isolated local project with exactly one applications worker');
const worker = workerIds[0]!;
let stopped = false;
const checks: string[] = [];
async function call(path: string, token: string | undefined, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  return fetch(`${base}${path}`, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5000) });
}
async function json(response: Response, expected = 200): Promise<Record<string, unknown>> { assert.equal(response.status, expected, `Unexpected HTTP ${response.status}: ${await response.clone().text()}`); return response.json() as Promise<Record<string, unknown>>; }
async function login(email: string): Promise<string> { return (await json(await call('/api/v1/auth/login', undefined, 'POST', { email, password: 'DemoOnly!2026' }))).accessToken as string; }
async function control(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(`${gateway}/control${path}`, { method, headers: { Authorization: `Bearer ${controlToken}`, 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5000) });
  return json(response, method === 'POST' && path === '/cases' ? 201 : method === 'POST' && path.endsWith('/observation') ? 202 : 200);
}
async function until(description: string, check: () => Promise<boolean>, timeout = 60000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await check()) return; await delay(200); }
  throw new Error(`Timed out: ${description}`);
}
async function newCandidate(admin: string, suffix: string, waived = false) {
  const email = `scenario-${namespace}-${suffix}@demo.local`;
  await json(await call('/api/v1/admin/demo/candidates', admin, 'POST', { email, waiverEligible: waived }), 201);
  return login(email);
}
const application = { examId: demoExamId, fullName: `Synthetic candidate ${Math.abs(seed)}`, dateOfBirth: '1998-06-15', districtPreferences: [1 + Math.abs(seed % 10), 11 + Math.abs(seed % 10), 21 + Math.abs(seed % 10)], groundFloor: false, scribe: false };
try {
  const admin = await login('board-admin@demo.local');
  const candidate = await newCandidate(admin, 'paid');
  const stranger = await newCandidate(admin, 'other');
  await json(await call('/api/v1/me/application', candidate, 'PUT', application), 201);
  assert.equal((await call('/api/v1/me/application', stranger)).status, 404);
  assert.equal((await call('/api/v1/me/application', candidate, 'PUT', { ...application, feePaise: 0 })).status, 422);
  checks.push('application ownership and server-assessed fee');
  docker('stop', '--time', '10', worker); stopped = true;
  const intents = await Promise.all(Array.from({ length: 8 }, (_, i) => call('/api/v1/me/payment-intents', candidate, 'POST', { examId: demoExamId }, { 'Idempotency-Key': i < 4 ? `same-${namespace}` : `different-${namespace}-${i}` }).then(r => json(r, 202))));
  const paymentIds = new Set(intents.map(x => x.paymentId)); assert.equal(paymentIds.size, 1);
  const paymentId = intents[0]!.paymentId as string;
  const caseId = randomUUID(); await control('/cases', 'POST', { caseId, paymentId, mode: 'timeout-duplicate-late' });
  const pending = await json(await call('/api/v1/me/payment-status', candidate)); assert.equal(pending.status, 'pending'); assert.equal(pending.eligible, false);
  assert.equal((await call('/api/v1/me/payment-intents', candidate, 'POST', { examId: randomUUID() }, { 'Idempotency-Key': `same-${namespace}` })).status, 409);
  docker('start', worker); stopped = false;
  await until('charge request actually times out before callback', async () => Number((await control(`/cases/${caseId}`)).timeoutResponses) >= 1);
  assert.equal((await control(`/cases/${caseId}`)).callbacksDelivered, 0);
  await control(`/cases/${caseId}/advance`, 'POST', { seconds: 1 });
  await until('gateway timed-out charge and first callback', async () => (await control(`/cases/${caseId}`)).callbacksDelivered === 1);
  await until('candidate paid', async () => (await json(await call('/api/v1/me/payment-status', candidate))).status === 'confirmed');
  let gatewayState = await control(`/cases/${caseId}`);
  assert.equal(gatewayState.chargeCount, 1); assert.equal(gatewayState.debitCount, 1); assert.equal(gatewayState.callbacksPending, 1);
  checks.push('eight concurrent fee requests reuse one intent; observed request timeout occurs before callbacks and leaves one debit');
  await control(`/cases/${caseId}/advance`, 'POST', { seconds: 3599 });
  assert.equal((await control(`/cases/${caseId}`)).callbacksDelivered, 1);
  await control(`/cases/${caseId}/advance`, 'POST', { seconds: 1 });
  await until('hour-late duplicate callback', async () => (await control(`/cases/${caseId}`)).callbacksDelivered === 2);
  const audit = await json(await call(`/api/v1/admin/payments/${paymentId}/audit`, admin));
  assert.equal(audit.ledgerEntries, 1); assert.equal(audit.confirmationEvents, 1); assert.equal(audit.callbackObservations, 1);
  assert.equal((await call(`/api/v1/admin/payments/${paymentId}/audit`, stranger)).status, 403);
  checks.push('second identical callback due at virtual +3600s: one ledger entry and one confirmation event');
  // Generate real callback reorderings, rather than only checking the pure policy function.
  let random = seed >>> 0;
  for (let i = 0; i < 12; i++) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const status = (['pending', 'failed', 'success'] as const)[random % 3]!;
    await control(`/cases/${caseId}/observation`, 'POST', { status });
  }
  await until('generated callback sequence', async () => (await control(`/cases/${caseId}`)).callbacksDelivered === 14);
  const finalAudit = await json(await call(`/api/v1/admin/payments/${paymentId}/audit`, admin));
  assert.equal(finalAudit.status, 'confirmed'); assert.equal(finalAudit.ledgerEntries, 1); assert.equal(finalAudit.confirmationEvents, 1);
  gatewayState = await control(`/cases/${caseId}`); assert.equal(gatewayState.debitCount, 1);
  checks.push('seeded callback reorderings preserve confirmed evidence and one fee effect');
  assert.equal((await call('/api/v1/integrations/payment/callback', undefined, 'POST', { forged: true })).status, 401);
  checks.push('forged callback rejected');

  // A waived candidate must never produce a payment intent or gateway charge.
  const waived = await newCandidate(admin, 'waived', true);
  await json(await call('/api/v1/me/application', waived, 'PUT', application), 201);
  assert.equal((await json(await call('/api/v1/me/payment-status', waived))).status, 'waived');
  assert.equal((await call('/api/v1/me/payment-intents', waived, 'POST', { examId: demoExamId }, { 'Idempotency-Key': `waiver-${namespace}` })).status, 409);
  checks.push('server-recorded waiver grants eligibility and rejects unnecessary charge');
  const report = { status: 'passed', scenario: 1, seed, runId, profile: 'small', checks, invariantsExercised: ['I1 exam fee only', 'I10 relevant ownership'], notExercised: 'refunds and all non-payment invariants', lateCallback: 'gateway clock advanced 3600 seconds; signed delivery uses current transport time' };
  console.log(JSON.stringify(report, null, 2));
  if (args.includes('--report')) await writeFile(argument('--report', '/tmp/scenario-1.json'), JSON.stringify(report, null, 2));
} finally { if (stopped) docker('start', worker); }
