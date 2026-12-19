import { setTimeout as delay } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import { database, loadConfig, openBroker, relayOne } from '@parikshahub/platform';
import { consumeProbe } from './consume.js';
import { consumeScoring } from "./scoring.js";
const config = await loadConfig();
const { pool } = database(config.databaseUrl);
const { channel, close } = await openBroker(config.brokerUrl);
await channel.prefetch(1);
await channel.consume('results.foundation.v1', message => {
  if (message) void consumeProbe(pool, channel, message).catch(() => process.exit(1));
}, { noAck: false });
await channel.consume('results.scoring.v1',message=>{
 if(message)void consumeScoring(pool,channel,message).catch(()=>process.exit(1));
},{noAck:false});
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { stopping = true; setTimeout(() => process.exit(1), 10000).unref(); });
console.log(JSON.stringify({ service: 'results', code: 'worker_started' }));
while (!stopping) {
  try {
    await writeFile('/tmp/worker-heartbeat', String(Date.now()));
    if (!await relayOne(pool, channel)) await delay(200);
  } catch { console.error(JSON.stringify({ service: 'results', code: 'relay_failed' })); await delay(1000); }
}
await close();
await pool.end();
