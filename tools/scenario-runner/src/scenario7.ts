import assert from 'node:assert/strict';
import { createHash,randomUUID } from 'node:crypto';
import { request } from 'node:http';
const base=process.env.BASE_URL??'http://localhost:8080';
const start=Date.now(),examId=randomUUID(),candidateId=randomUUID();
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQmcAAAAASUVORK5CYII=';
const hash=(data:Buffer)=>createHash('sha256').update(data).digest('hex');
async function api(path:string, expected:number,method='GET',token?:string,body?:unknown,headers:Record<string,string>={}){
 const raw=Buffer.isBuffer(body);
 const r=await fetch(base+'/api/v1'+path,{method,headers:{'Content-Type':raw?'application/octet-stream':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...headers},...(body===undefined?{}:{body:raw?new Uint8Array(body):JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
 const data=await r.text();assert.equal(r.status,expected,data);
 return data.startsWith('{')?JSON.parse(data) as Record<string,unknown>:{};
}
async function login(role:string){return (await api('/auth/login',200,'POST',undefined,{email:role+'@demo.local',password:'DemoOnly!2026'})).accessToken as string;}
const admin=await login('board-admin'),reviewer=await login('reviewer'),candidate=await login('candidate');
const payload=(answer:'A'|'B')=>Buffer.from(JSON.stringify({format:'synthetic-sheet-v1',answers:[answer,'B',null,'D'],image}));
function source(answer:'A'|'B'){
 const bytes=payload(answer),parts=[bytes.subarray(0,32),bytes.subarray(32)];
 return {parts,manifest:{examId,candidateId,sessionId:'synthetic-session',revision:1,digest:hash(bytes),partSizes:parts.map(p=>p.length)}};
}
const original=source('A'),changed=source('B');
async function open(token:string, data:typeof original, key=randomUUID()){
 return (await api('/uploads',201,'POST',token,data.manifest,{'Idempotency-Key':key})).id as string;
}
async function part(id:string,token:string,number:number,data:Buffer,expected=200,digest=hash(data)){
 return api('/uploads/'+id+'/parts/'+number,expected,'PUT',token,data,{'X-Content-SHA256':digest});
}
const key=randomUUID(),id=await open(admin,original,key);
assert.equal(await open(admin,original,key),id);
await api('/uploads',409,'POST',admin,changed.manifest,{'Idempotency-Key':key});
await api('/uploads/'+id,404,'GET',reviewer);
await api('/uploads/'+id,403,'GET',candidate);
await part(id,admin,0,original.parts[0]!);
await part(id,admin,0,original.parts[0]!);
const half=original.parts[1]!;
await new Promise<void>((resolve,reject)=>{
 const req=request(base+'/api/v1/uploads/'+id+'/parts/1',{method:'PUT',headers:{Authorization:'Bearer '+admin,'Content-Type':'application/octet-stream','Content-Length':half.length,'X-Content-SHA256':hash(half)}});
 const timeout=setTimeout(()=>{req.destroy();reject(new Error('Upload transport did not abort'));},5000);
 req.once('error',()=>{clearTimeout(timeout);resolve();});
 req.write(half.subarray(0,Math.floor(half.length/2)),()=>req.destroy());
});
const resumed=await api('/uploads/'+id,200,'GET',admin);
assert.deepEqual(resumed.parts,[{number:0,digest:hash(original.parts[0]!),size:32}]);
assert.equal((await api('/uploads/'+id+'/complete',409,'POST',admin,{})).code,'parts_missing');
await part(id,admin,1,half,422,'0'.repeat(64));
await part(id,admin,1,half);
const second=await open(reviewer,original);
for(const [n,bytes] of original.parts.entries())await part(second,reviewer,n,bytes);
const completed=await Promise.all([api('/uploads/'+id+'/complete',200,'POST',admin,{}),api('/uploads/'+second+'/complete',200,'POST',reviewer,{})]);
assert.deepEqual(completed.map(x=>x.status).sort(),['accepted','duplicate']);
assert.equal(completed[0]?.sheetId,completed[1]?.sheetId);
assert.equal((await api('/uploads/'+id+'/complete',200,'POST',admin,{})).sheetId,completed[0]?.sheetId);
const conflict=await open(reviewer,changed);
for(const [n,bytes] of changed.parts.entries())await part(conflict,reviewer,n,bytes);
assert.equal((await api('/uploads/'+conflict+'/complete',409,'POST',reviewer,{})).status,'conflict');
assert.deepEqual(await api('/admin/sheet-ingestion/'+examId,200,'GET',admin),{sheets:1,objects:1,conflicts:1});
console.log(JSON.stringify({status:'passed',scenario:7,examId,elapsedMs:Date.now()-start,checks:['partial HTTP body interrupted and not persisted','resume returns only confirmed parts','mismatched checksum rejected','private session and role authorization','concurrent cross-hub manifests share one domain record','conflict quarantined without overwrite']},null,2));
