import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

// This runner controls only the local Compose test project. Never expose its Docker socket publicly.
const base = process.env.BASE_URL ?? 'http://localhost:8080';
const project = process.env.COMPOSE_PROJECT_NAME ?? 'algohire';
const docker = (...args: string[]) => execFileSync('docker', args, { encoding: 'utf8', timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
function container(service: string): string {
  const found = docker('ps', '-aq', '--filter', `label=com.docker.compose.project=${project}`, '--filter', `label=com.docker.compose.service=${service}`).split(/\s+/).filter(Boolean);
  assert.equal(found.length, 1, `Expected one ${service} in ${project}; run isolated foundation environment`);
  return found[0]!;
}
async function until<T>(description: string, check: () => Promise<T | undefined>, timeout = 90000): Promise<T> {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { const result = await check(); if (result !== undefined) return result; } catch { /* restart/network not ready yet */ }
    await delay(250);
  }
  throw new Error(`Timed out: ${description}`);
}
async function request(path: string, token?: string, body?: unknown) {
  return fetch(`${base}${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(5000) });
}
async function login(email: string) {
  const response = await request('/api/v1/auth/login', undefined, { email, password: 'DemoOnly!2026' });
  assert.equal(response.status, 200);
  const result = await response.json() as { accessToken: string };
  return result.accessToken;
}
const resultsWorker = container('results-worker');
const appsWorker = container('applications-worker');
const rabbit = container('rabbitmq');
const appsApi = container('applications-api');
const faultName = `${project}-foundation-fault-${randomUUID().slice(0, 8)}`;
const evidence: string[] = [];
let faultCreated = false;
try {
  await until('all APIs ready', async () => {
    const responses = await Promise.all(['applications', 'exam-operations', 'assessment', 'results', 'delivery'].map(x => request(`/health/${x}/ready`)));
    return responses.every(x => x.ok) ? true : undefined;
  });
  const admin = await login('board-admin@demo.local');
  const document = await request('/');
  assert.equal(document.status, 200);
  const markup = await document.text();
  const script = markup.match(/<script\b[^>]*src="([^"]+)"/)?.[1];
  const style = markup.match(/<link\b[^>]*href="([^"]+\.css)"/)?.[1];
  assert.ok(script); assert.ok(style);
  const javascript = await request(script); const stylesheet = await request(style);
  assert.equal(javascript.status, 200); assert.match(javascript.headers.get('content-type') ?? '', /javascript/);
  assert.equal(stylesheet.status, 200); assert.match(stylesheet.headers.get('content-type') ?? '', /text\/css/);
  evidence.push('frontend module and stylesheet served with browser-compatible MIME types');
  const candidate = await login('candidate@demo.local');
  assert.equal((await request('/api/v1/admin/foundation/probes', undefined, { probeId: randomUUID() })).status, 401);
  assert.equal((await request('/api/v1/admin/foundation/probes', candidate, { probeId: randomUUID() })).status, 403);
  evidence.push('role and unauthenticated access checks');

  const probeId = randomUUID();
  const responses = await Promise.all(Array.from({ length: 5 }, () => request('/api/v1/admin/foundation/probes', admin, { probeId })));
  const accepted = await Promise.all(responses.map(async response => { assert.equal(response.status, 202); return response.json() as Promise<{ eventId: string }>; }));
  assert.equal(new Set(accepted.map(x => x.eventId)).size, 1);
  async function receipt(id: string) {
    const response = await request(`/api/v1/admin/foundation/probes/${id}`, admin);
    return response.ok ? response.json() as Promise<{ effectCount: number }> : undefined;
  }
  assert.equal((await until('first event applied', () => receipt(probeId))).effectCount, 1);
  // Republish the exact original event several times using its owner's credentials.
  const publishScript = `import {loadConfig,database,openBroker,publishConfirmed,exchange} from './packages/platform/dist/index.js';
    const c=await loadConfig(); const {pool}=database(c.databaseUrl); const {connection,channel}=await openBroker(c.brokerUrl);
    const r=await pool.query('SELECT body FROM outbox WHERE event_id=$1',[process.argv[1]]);
    for(let i=0;i<3;i++) await publishConfirmed(channel,exchange,'foundation.probe-requested',Buffer.from(JSON.stringify(r.rows[0].body)));
    await publishConfirmed(channel,exchange,'foundation.probe-requested',Buffer.from('{"schemaVersion":99}'));
    await channel.close(); await pool.end(); process.exit(0);`;
  docker('exec', appsWorker, 'node', '--input-type=module', '-e', publishScript, accepted[0]!.eventId);
  await until('duplicate messages consumed and malformed quarantined', async () => {
    const queues = docker('exec', rabbit, 'rabbitmqctl', 'list_queues', '-p', 'parikshahub', 'name', 'messages', '--silent');
    const lines = queues.split('\n');
    const dead = lines.find(x => x.startsWith('results.foundation.v1.dead\t'));
    const active = lines.find(x => x.startsWith('results.foundation.v1\t'));
    return Number(dead?.split('\t')[1]) >= 1 && Number(active?.split('\t')[1]) === 0 ? true : undefined;
  });
  assert.equal((await receipt(probeId))?.effectCount, 1);
  evidence.push('concurrent producer idempotency, repeated broker delivery, malformed message quarantine');

  // Pause a real consumer after DB commit and before ack, then SIGKILL that container.
  docker('stop', '--time', '10', resultsWorker);
  const inspected = JSON.parse(docker('inspect', resultsWorker)) as Array<{ Config: { Image: string; Cmd: string[]; Env: string[] }; Mounts: Array<{ Name: string; Destination: string; RW: boolean }>; NetworkSettings: { Networks: Record<string, unknown> } }>;
  const original = inspected[0]!;
  const args = ['create', '--name', faultName, '--network', Object.keys(original.NetworkSettings.Networks)[0]!];
  for (const mount of original.Mounts) args.push('--mount', `type=volume,src=${mount.Name},dst=${mount.Destination}${mount.RW ? '' : ',readonly'}`);
  for (const env of original.Config.Env.filter(x => !x.startsWith('NODE_ENV='))) args.push('--env', env);
  args.push('--env', 'NODE_ENV=test', '--env', 'FOUNDATION_PAUSE_AFTER_COMMIT=true', original.Config.Image, ...original.Config.Cmd);
  docker(...args); faultCreated = true; docker('start', faultName);
  const crashProbe = randomUUID();
  assert.equal((await request('/api/v1/admin/foundation/probes', admin, { probeId: crashProbe })).status, 202);
  assert.equal((await until('fault worker committed', () => receipt(crashProbe))).effectCount, 1);
  await until('message remains unacknowledged at kill boundary', async () => {
    const queues = docker('exec', rabbit, 'rabbitmqctl', 'list_queues', '-p', 'parikshahub', 'name', 'messages_unacknowledged', '--silent');
    return queues.split('\n').some(line => line.startsWith('results.foundation.v1\t') && Number(line.split('\t')[1]) === 1) ? true : undefined;
  });
  docker('kill', '--signal', 'KILL', faultName);
  docker('start', resultsWorker);
  await until('redelivered message acknowledged', async () => {
    const queues = docker('exec', rabbit, 'rabbitmqctl', 'list_queues', '-p', 'parikshahub', 'name', 'messages', '--silent');
    return queues.split('\n').some(line => line.startsWith('results.foundation.v1\t') && Number(line.split('\t')[1]) === 0) ? true : undefined;
  });
  assert.equal((await receipt(crashProbe))?.effectCount, 1);
  evidence.push('real SIGKILL after consumer DB commit/before ack; redelivery produces one effect');

  docker('stop', '--time', '10', appsWorker);
  const pendingProbe = randomUUID();
  assert.equal((await request('/api/v1/admin/foundation/probes', admin, { probeId: pendingProbe })).status, 202);
  docker('restart', rabbit);
  docker('start', appsWorker);
  assert.equal((await until('outbox survives relay stop and broker restart', () => receipt(pendingProbe), 120000)).effectCount, 1);
  evidence.push('durable outbox survives stopped relay and broker restart');

  const isolationScript = `import {database,loadConfig} from './packages/platform/dist/index.js';
    const c=await loadConfig(); const u=new URL(c.databaseUrl);u.pathname='/results';
    const {pool:p}=database(u.toString());try{await p.query('SELECT 1');process.exit(1)}catch(e){if(e.code!=='42501')throw e;console.log('database isolation enforced')}finally{await p.end()}`;
  assert.match(docker('exec', appsApi, 'node', '--input-type=module', '-e', isolationScript), /isolation enforced/);
  evidence.push('applications runtime credential denied results database access');
  console.log(JSON.stringify({ status: 'passed', suite: 'foundation', checks: evidence, assessmentScenarios: 'not exercised here; use scenario-runner' }, null, 2));
} finally {
  if (faultCreated) { try { docker('rm', '-f', faultName); } catch { /* retain original error */ } }
  for (const worker of [resultsWorker, appsWorker]) { try { docker('start', worker); } catch { /* retain original error */ } }
}
