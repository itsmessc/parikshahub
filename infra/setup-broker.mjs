import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { openBroker, exchange } from '../packages/platform/dist/index.js';
async function connectWhenReady(url) {
 for (let attempt=0; attempt<30; attempt++) {
  try { return await openBroker(url); }
  catch (error) {
   if (!['ECONNREFUSED','ECONNRESET','ETIMEDOUT','EAI_AGAIN'].includes(error.code) || attempt===29) throw error;
   await delay(1000);
  }
 }
}
const applications = JSON.parse(await readFile('/run/applications/runtime.json', 'utf8'));
const operations = JSON.parse(await readFile('/run/operations/runtime.json', 'utf8'));
const results = JSON.parse(await readFile('/run/results/runtime.json', 'utf8'));
const apps = await connectWhenReady(applications.brokerUrl);
const { channel } = apps;
await channel.assertQueue('applications.payments.v1.dead', { durable: true });
await channel.assertExchange('applications.work.v1', 'direct', { durable: true });
await channel.assertQueue('applications.payments.v1', { durable: true, arguments: { 'x-dead-letter-exchange': 'applications.work.v1', 'x-dead-letter-routing-key': 'dead' } });
await channel.assertQueue('applications.payments.v1.retry', { durable: true, arguments: { 'x-message-ttl': 5000, 'x-dead-letter-exchange': 'applications.work.v1', 'x-dead-letter-routing-key': 'payments' } });
await channel.bindQueue('applications.payments.v1.dead', 'applications.work.v1', 'dead');
await channel.bindQueue('applications.payments.v1.retry', 'applications.work.v1', 'retry');
await channel.bindQueue('applications.payments.v1', 'applications.work.v1', 'payments');
await channel.bindQueue('applications.payments.v1', exchange, 'payment.requested');
const ops = await connectWhenReady(operations.brokerUrl);
await ops.channel.assertQueue('exam-operations.events.v1', { durable: true });
for (const type of ['application.*', 'payment.confirmed']) await ops.channel.bindQueue('exam-operations.events.v1', exchange, type);
await ops.channel.assertExchange('exam-operations.work.v1','direct',{durable:true});
for (const [name,route,ttl,target] of [
  ['exam-operations.dead.v1','dead',0,''],
  ['exam-operations.allocate.v1','allocate',0,''],
  ['exam-operations.projection-retry.v1','projection-retry',5000,'project'],
  ['exam-operations.allocate-retry.v1','allocate-retry',35000,'allocate'],
]) {
  await ops.channel.assertQueue(name,{durable:true,...(ttl?{arguments:{'x-message-ttl':ttl,'x-dead-letter-exchange':'exam-operations.work.v1','x-dead-letter-routing-key':target}}:{})});
  await ops.channel.bindQueue(name,'exam-operations.work.v1',route);
}
await ops.channel.bindQueue('exam-operations.events.v1','exam-operations.work.v1','project');
await ops.channel.bindQueue('exam-operations.allocate.v1',exchange,'allocation.requested');
await ops.channel.assertQueue('exam-operations.cards.bulk.v1',{durable:true});
await ops.channel.assertQueue('exam-operations.cards.retry.v1',{durable:true,arguments:{'x-message-ttl':35000,'x-dead-letter-exchange':'exam-operations.work.v1','x-dead-letter-routing-key':'cards'}});
await ops.channel.bindQueue('exam-operations.cards.bulk.v1',exchange,'cards.batch-requested');
await ops.channel.bindQueue('exam-operations.cards.bulk.v1','exam-operations.work.v1','cards');
await ops.channel.bindQueue('exam-operations.cards.retry.v1','exam-operations.work.v1','cards-retry');
const resultBroker = await connectWhenReady(results.brokerUrl);
await resultBroker.channel.assertExchange('results.work.v1', 'direct', { durable: true });
await resultBroker.channel.bindQueue('results.foundation.v1.retry', 'results.work.v1', 'retry');
await resultBroker.channel.assertQueue('results.scoring.dead.v1',{durable:true});
await resultBroker.channel.assertQueue('results.scoring.v1',{durable:true,arguments:{'x-dead-letter-exchange':'results.work.v1','x-dead-letter-routing-key':'scoring-dead'}});
await resultBroker.channel.assertQueue('results.scoring.retry.v1',{durable:true,arguments:{'x-message-ttl':5000,'x-dead-letter-exchange':'results.work.v1','x-dead-letter-routing-key':'scoring'}});
await resultBroker.channel.bindQueue('results.scoring.v1',exchange,'scoring.run-completed');
await resultBroker.channel.bindQueue('results.scoring.v1','results.work.v1','scoring');
await resultBroker.channel.bindQueue('results.scoring.retry.v1','results.work.v1','scoring-retry');
await resultBroker.channel.bindQueue('results.scoring.dead.v1','results.work.v1','scoring-dead');
await Promise.all([apps.close(), ops.close(), resultBroker.close()]);
process.exit(0);
