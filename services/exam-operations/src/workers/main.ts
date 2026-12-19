import { setTimeout as delay } from 'node:timers/promises';
import { writeFile } from 'node:fs/promises';
import { database, loadConfig, openBroker, relayOne } from '@parikshahub/platform';
import { projectApplicant } from '../events/project.js';
import { allocateMessage } from './allocate.js';
import { prepareCardBatch,finaliseCards } from '../cards/prepare.js';
const config = await loadConfig();
const { pool } = database(config.databaseUrl);
const { channel, close } = await openBroker(config.brokerUrl);
await channel.prefetch(1);
await channel.consume('exam-operations.events.v1',message=>{if(message)void projectApplicant(pool,channel,message).catch(()=>process.exit(1));},{noAck:false});
await channel.consume('exam-operations.allocate.v1',message=>{if(message)void allocateMessage(pool,channel,message).catch(()=>process.exit(1));},{noAck:false});
let stopping = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { stopping = true; setTimeout(() => process.exit(1), 10000).unref(); });
console.log(JSON.stringify({ service: 'exam-operations', code: 'worker_started' }));
while (!stopping) {
  try {
    await writeFile('/tmp/worker-heartbeat', String(Date.now()));
    const relayed=await relayOne(pool, channel);
    const prepared=await prepareCardBatch(pool);
    const finalised=await finaliseCards(pool);
    if (!relayed&&!prepared&&!finalised) await delay(200);
  } catch { console.error(JSON.stringify({ service: 'exam-operations', code: 'relay_failed' })); await delay(1000); }
}
await close();
await pool.end();
