import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { generateKeyPairSync, randomBytes } from 'node:crypto';

const owners = ['applications', 'exam-operations', 'assessment', 'results', 'delivery'];
async function keep(path, value) {
  try { return await readFile(path, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  // Recipient containers run different UIDs; volume mounts enforce who can see each file.
  await writeFile(path, value, { mode: 0o644 });
  return value;
}
for (const folder of ['bootstrap', 'public', 'gateway', 'scenario-control', ...owners]) await mkdir(`/config/${folder}`, { recursive: true });
const rootPassword = await keep('/config/bootstrap/postgres-password', randomBytes(24).toString('hex'));
const pair = generateKeyPairSync('rsa', { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
await keep('/config/applications/signing-private.pem', pair.privateKey);
// Derive public key from persisted private key on subsequent startup.
const { createPublicKey } = await import('node:crypto');
const publicKey = createPublicKey(await readFile('/config/applications/signing-private.pem')).export({ type: 'spki', format: 'pem' });
await writeFile('/config/public/signing-public.pem', publicKey);
const credentials = [];
for (const owner of owners) {
  const name = owner.replaceAll('-', '_');
  const dbPassword = await keep(`/config/${owner}/db-password`, randomBytes(24).toString('hex'));
  const brokerPassword = await keep(`/config/${owner}/broker-password`, randomBytes(24).toString('hex'));
  await writeFile(`/config/${owner}/runtime.json`, JSON.stringify({ databaseUrl: `postgresql://${name}:${dbPassword}@postgres:5432/${name}`, brokerUrl: `amqp://${name}:${brokerPassword}@rabbitmq:5672/parikshahub`, publicKeyFile: '/run/public/signing-public.pem' }));
  credentials.push({ owner, name, dbPassword, brokerPassword });
}
await writeFile('/config/bootstrap/databases.json', JSON.stringify(credentials));
await writeFile('/config/bootstrap/rabbitmq.conf', 'management.load_definitions = /run/bootstrap/rabbitmq-definitions.json\n');
const { hash } = await import('node:crypto');
function rabbitHash(password) {
  const salt = randomBytes(4);
  return Buffer.concat([salt, Buffer.from(hash('sha256', Buffer.concat([salt, Buffer.from(password)])), 'hex')]).toString('base64');
}
await writeFile('/config/bootstrap/rabbitmq-definitions.json', JSON.stringify({
  users: credentials.map(x => ({ name: x.name, password_hash: rabbitHash(x.brokerPassword), hashing_algorithm: 'rabbit_password_hashing_sha256', tags: [] })),
  vhosts: [{ name: 'parikshahub' }],
  permissions: credentials.map(x => ({ user: x.name, vhost: 'parikshahub', configure: `^(${x.owner}\\..*|parikshahub\\.events\\.v1)$`, write: `^(|${x.owner}\\..*|parikshahub\\.events\\.v1)$`, read: `^(${x.owner}\\..*|parikshahub\\.events\\.v1)$` })),
  exchanges: [{ name: 'parikshahub.events.v1', vhost: 'parikshahub', type: 'topic', durable: true, auto_delete: false, internal: false, arguments: {} }],
  queues: [
    { name: 'results.foundation.v1', vhost: 'parikshahub', durable: true, auto_delete: false, arguments: { 'x-dead-letter-exchange': '', 'x-dead-letter-routing-key': 'results.foundation.v1.dead' } },
    { name: 'results.foundation.v1.dead', vhost: 'parikshahub', durable: true, auto_delete: false, arguments: {} },
    { name: 'results.foundation.v1.retry', vhost: 'parikshahub', durable: true, auto_delete: false, arguments: { 'x-message-ttl': 5000, 'x-dead-letter-exchange': '', 'x-dead-letter-routing-key': 'results.foundation.v1' } },
  ],
  bindings: [{ source: 'parikshahub.events.v1', vhost: 'parikshahub', destination: 'results.foundation.v1', destination_type: 'queue', routing_key: 'foundation.probe-requested', arguments: {} }],
}));
const storageKey = await keep('/config/bootstrap/storage-key', randomBytes(12).toString('hex'));
const storageSecret = await keep('/config/bootstrap/storage-secret', randomBytes(24).toString('hex'));
const storageIdentities = [{ name: 'bootstrap_admin', credentials: [{ accessKey: storageKey, secretKey: storageSecret }], actions: ['Admin', 'Read', 'Write', 'List', 'Tagging'] }];
for(const owner of owners){
 const accessKeyId=await keep(`/config/${owner}/storage-key`,randomBytes(12).toString('hex'));
 const secretAccessKey=await keep(`/config/${owner}/storage-secret`,randomBytes(24).toString('hex'));
 const bucket=`parikshahub-${owner}`;
 storageIdentities.push({name:owner,credentials:[{accessKey:accessKeyId,secretKey:secretAccessKey}],actions:[...['Admin','Read','Write','List','Tagging'].map(action=>`${action}:${bucket}`),...(owner==='exam-operations'?['Read:parikshahub-applications']:[])]});
 await writeFile(`/config/${owner}/storage.json`,JSON.stringify({endpoint:'http://object-store:9000',bucket,accessKeyId,secretAccessKey}));
}
await writeFile('/config/bootstrap/s3.json',JSON.stringify({identities:storageIdentities}));
const profileToken=await keep('/config/applications/operations-token',randomBytes(32).toString('hex'));
await writeFile('/config/exam-operations/applications-token',profileToken);
await keep('/config/exam-operations/card-signing-key',randomBytes(32).toString('hex'));
const gatewayPassword = await keep('/config/gateway/db-password', randomBytes(24).toString('hex'));
const apiToken = await keep('/config/gateway/api-token', randomBytes(32).toString('hex'));
const controlToken = await keep('/config/gateway/control-token', randomBytes(32).toString('hex'));
const callbackSecret = await keep('/config/gateway/callback-secret', randomBytes(32).toString('hex'));
await writeFile('/config/gateway/gateway.json', JSON.stringify({ databaseUrl: `postgresql://payment_gateway:${gatewayPassword}@postgres:5432/payment_gateway`, apiToken, controlToken, callbackSecret }));
await writeFile('/config/applications/gateway.json', JSON.stringify({ url: 'http://payment-gateway:3000', apiToken, callbackSecret }));
await writeFile('/config/scenario-control/gateway.json', JSON.stringify({ controlToken }));
console.log(JSON.stringify({ code: 'bootstrap_ready', owners: owners.length, credentialsLogged: false, postgresPasswordPresent: Boolean(rootPassword) }));
