import { setTimeout as delay } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import { database, loadConfig, openBroker, relayOne } from '@parikshahub/platform';
import { systemClock } from '@parikshahub/platform';
import { enqueuePayment, processPayment } from './payment.js';
import { gatewaySettings } from '../gateway-config.js';
import { seedRosterBatch,publishRosterPage } from './roster.js';
import { objectStorage } from '@parikshahub/platform';
import { processPhoto } from './photo.js';
const config = await loadConfig();
const { pool } = database(config.databaseUrl);
const { channel, close } = await openBroker(config.brokerUrl);
const gateway = await gatewaySettings();
const storage=await objectStorage();await storage.ensureBucket();
await channel.prefetch(10);
await channel.consume('applications.payments.v1', message => {
  if (message) void enqueuePayment(pool, channel, message).catch(() => process.exit(1));
}, { noAck: false });
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { stopping = true; setTimeout(() => process.exit(1), 10000).unref(); });
console.log(JSON.stringify({ service: 'applications', code: 'worker_started' }));
while (!stopping) {
  try {
    await writeFile('/tmp/worker-heartbeat', String(Date.now()));
    const relayed = await relayOne(pool, channel);
    const paid = await processPayment(pool, gateway, systemClock);
    const photo=await processPhoto(pool,storage,systemClock);
    const seeded=await seedRosterBatch(pool);
    const roster=await publishRosterPage(pool);
    if (!relayed && !paid && !photo && !seeded && !roster) await delay(200);
  } catch { console.error(JSON.stringify({ service: 'applications', code: 'relay_failed' })); await delay(1000); }
}
await close();
await pool.end();
