import { setTimeout as delay } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import { database, loadConfig, openBroker, relayOne } from '@parikshahub/platform';
const config = await loadConfig();
const { pool } = database(config.databaseUrl);
const { connection, channel } = await openBroker(config.brokerUrl);
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { stopping = true; setTimeout(() => process.exit(1), 10000).unref(); });
console.log(JSON.stringify({ service: 'exam-operations', code: 'worker_started' }));
while (!stopping) {
  try {
    await writeFile('/tmp/worker-heartbeat', String(Date.now()));
    if (!await relayOne(pool, channel)) await delay(200);
  } catch { console.error(JSON.stringify({ service: 'exam-operations', code: 'relay_failed' })); await delay(1000); }
}
await channel.close();
await connection.close();
await pool.end();
