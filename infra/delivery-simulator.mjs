import { URL } from 'node:url';
import { setTimeout } from 'node:timers';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
const channel=process.env.SIM_CHANNEL;
if(!['sms','whatsapp','department'].includes(channel))throw new Error('Set SIM_CHANNEL');
const db=new DatabaseSync('/state/receipts.sqlite');
db.exec('CREATE TABLE IF NOT EXISTS receipt(key TEXT PRIMARY KEY,digest TEXT NOT NULL,state TEXT NOT NULL)');
let second=0,count=0;
const receipt=db.prepare('SELECT digest,state FROM receipt WHERE key=?');
const put=db.prepare('INSERT OR IGNORE INTO receipt(key,digest,state) VALUES(?,?,?)');
const sha=(data)=>createHash('sha256').update(data).digest('hex');
function send(res,code,value){
 res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(value));
}
async function read(req){
 if(req.headers['content-type']!=='application/json')throw new Error('Use JSON');
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;if(size>4096)throw new Error('Body too large');chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
const server=createServer((req,res)=>{void (async()=>{
 const url=new URL(req.url,'http://localhost');
 if(req.method==='GET'&&url.pathname==='/health/ready'){send(res,200,{status:'ready',channel});return;}
 const key=req.headers['idempotency-key'];
 if(typeof key!=='string'||!/^[A-Za-z0-9-]{1,80}$/.test(key)){send(res,422,{code:'idempotency_key_required'});return;}
 if(req.method==='GET'&&url.pathname==='/receipt'){
  const old=receipt.get(key);
  if(!old||old.state==='silent-drop'){send(res,404,{code:'no_receipt'});return;}
  send(res,200,{status:old.state,channel});return;
 }
 if(req.method!=='POST'||url.pathname!=='/send'){send(res,404,{code:'not_found'});return;}
 const value=await read(req);
 if(!value||typeof value.syntheticRecipient!=='string'||!/^fixture-[A-Za-z0-9-]{1,64}$/.test(value.syntheticRecipient)||!['ok','timeout','silent-drop','unavailable'].includes(value.mode)){
  send(res,422,{code:'synthetic_destination_and_mode_required'});return;
 }
 const fingerprint=sha(value.syntheticRecipient);
 const old=receipt.get(key);
 if(old&&old.digest!==fingerprint){send(res,409,{code:'idempotency_conflict'});return;}
 if(old){send(res,202,{status:'accepted',channel});return;}
 if(value.mode==='unavailable'){send(res,503,{code:'simulated_unavailable'});return;}
 const now=Math.floor(Date.now()/1000);
 if(second!==now){second=now;count=0;}
 if(channel==='sms'&&count>=100){res.setHeader('retry-after','1');send(res,429,{code:'simulated_rate_limit'});return;}
 count++;
 put.run(key,fingerprint,value.mode==='silent-drop'?'silent-drop':channel==='department'?'acknowledged':'delivered');
 if(value.mode==='timeout'){setTimeout(()=>{if(!res.destroyed)send(res,202,{status:'accepted',channel});},3000);return;}
 send(res,202,{status:'accepted',channel});
 })().catch(()=>{if(!res.headersSent)send(res,422,{code:'invalid_synthetic_request'});});});
server.listen(3000,'0.0.0.0');

for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>server.close(()=>{db.close();process.exit(0);}));
