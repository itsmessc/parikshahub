import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
const root='fixture-'+randomUUID();
async function call(service,key,path,expected,body,signal){
 const response=await globalThis.fetch('http://'+service+':3000'+path,{method:body?'POST':'GET',headers:{'Idempotency-Key':key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal});
 assert.equal(response.status,expected);
 return response.json();
}
for(const [channel,service] of [['sms','sms-simulator'],['whatsapp','whatsapp-simulator'],['department','department-simulator']]){
 const key=randomUUID();
 const b={syntheticRecipient:root,mode:'unavailable'};
 assert.equal((await call(service,key,'/send',503,b)).code,'simulated_unavailable');
 await call(service,key,'/send',202,{...b,mode:'ok'});
 await call(service,key,'/send',202,{...b,mode:'ok'});
 await call(service,key,'/send',409,{...b,mode:'ok',syntheticRecipient:root+'-changed'});
 assert.equal((await call(service,key,'/receipt',200)).status,channel==='department'?'acknowledged':'delivered');
 const dropped=randomUUID();
 await call(service,dropped,'/send',202,{...b,mode:'silent-drop'});
 await call(service,dropped,'/receipt',404);
 const delayed=randomUUID();
 await assert.rejects(call(service,delayed,'/send',202,{...b,mode:'timeout'},globalThis.AbortSignal.timeout(250)),{name:'TimeoutError'});
 await delay(100);
 assert.equal((await call(service,delayed,'/receipt',200)).status,channel==='department'?'acknowledged':'delivered');
 console.log(channel+': passed acceptance, replay, receipt, unavailable, timeout and silent drop');
}
