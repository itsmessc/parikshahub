import assert from 'node:assert/strict';
import { createHash,randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const base=process.env.BASE_URL??'http://localhost:8080';
const examId=randomUUID(),started=Date.now();
async function api(path:string,expected:number,method='GET',token?:string,body?:unknown,headers:Record<string,string>={}){
 const raw=Buffer.isBuffer(body);
 const r=await fetch(base+'/api/v1'+path,{method,headers:{'Content-Type':raw?'application/octet-stream':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...headers},...(body===undefined?{}:{body:raw?new Uint8Array(body):JSON.stringify(body)}),signal:AbortSignal.timeout(25000)});
 const text=await r.text();assert.equal(r.status,expected,text);return text.startsWith('{')?JSON.parse(text) as Record<string,unknown>:{};
}
async function login(email:string){return (await api('/auth/login',200,'POST',undefined,{email,password:'DemoOnly!2026'})).accessToken as string;}
const admin=await login('board-admin@demo.local');
const stranger=await login('candidate@demo.local');
await api('/admin/demo/exams',201,'POST',admin,{examId});
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQmcAAAAASUVORK5CYII=';
const digest=(data:Buffer)=>createHash('sha256').update(data).digest('hex');
const rows=[['A','A','A','A'],['B','A','B','B'],['A','B','A','B'],['B','B','B','B']];
const members:Array<{candidateId:string;sessionId:string;dateOfBirth:string;attendance:string;sheetRevision:number}>=[];
const logins:string[]=[];
let deferredUpload='';
for(const [i,answered] of rows.entries()){
 const email='scoring-'+examId+'-'+i+'@demo.local';
 await api('/admin/demo/candidates',201,'POST',admin,{email,waiverEligible:true});
 const token=await login(email);
 await api('/me/application',201,'PUT',token,{examId,fullName:'Synthetic scoring candidate '+i,dateOfBirth:'1999-01-01',districtPreferences:i<2?[1,2,3]:[2,1,3],groundFloor:false,scribe:false});
 const candidateId=(await api('/me',200,'GET',token)).sub as string;
 const sessionId=i<2?'shift-a':'shift-b';
 members.push({candidateId,sessionId,dateOfBirth:'1999-01-01',attendance:'present',sheetRevision:1});
 logins.push(token);
 const bytes=Buffer.from(JSON.stringify({format:'synthetic-sheet-v1',answers:[...answered,...Array(146).fill(null)],image}));
 const signed=digest(bytes);
 const id=(await api('/uploads',201,'POST',admin,{examId,candidateId,sessionId,revision:1,digest:signed,partSizes:[bytes.length]},{'Idempotency-Key':randomUUID()})).id as string;
 await api('/uploads/'+id+'/parts/0',200,'PUT',admin,bytes,{'X-Content-SHA256':signed});
 if(i!==3)await api('/uploads/'+id+'/complete',200,'POST',admin,{});
 else deferredUpload=id;
}
const scorePath='/admin/scoring/'+examId,resultsPath='/admin/results/'+examId,own='/me/result?examId='+examId;
const sessions=['shift-a','shift-b'];
const revision=(version:number)=>({version,reason:version===1?'Original final key':'Correct three answers and drop question four',rules:sessions.map(sessionId=>({sessionId,questions:Array.from({length:150},(_,i)=>version===2&&i===3?{dropped:true}:{accepted:[version===2&&i<3?'B':'A']})}))});
if(process.argv.includes('--journey')){
 const seal=await api('/admin/source-exams/'+examId+'/roster-seal',202,'POST',admin,{});
 const rosterId=String(seal.id);
 const path='/admin/exams/'+examId;
 const wait=async(label:string,condition:()=>Promise<boolean>)=>{
  const until=Date.now()+120000;
  while(Date.now()<until){if(await condition())return;await delay(350);}
  throw new Error('Timed out waiting for '+label);
 };
 await wait('sealed roster',async()=>(await api('/admin/source-exams/'+examId+'/roster-seal',200,'GET',admin)).status==='sealed');
 await wait('replicated roster',async()=>(await api(path+'/rosters/'+rosterId,200,'GET',admin)).ready===true);
 const pools=sessions.map((sessionId,i)=>({id:'demo-pool-'+i,centreId:'demo-centre-'+i,sessionId,district:i+1,capacity:2,groundFloor:false,scribe:false}));
 const capacity=await api(path+'/seat-pools',200,'PUT',admin,{pools});
 const allocation=await api('/admin/allocation-runs',202,'POST',admin,{examId,rosterId,capacityVersion:capacity.capacityVersion,requestId:randomUUID()});
 await wait('complete allocation',async()=>(await api('/admin/allocation-runs/'+allocation.id,200,'GET',admin)).status==='complete');
 for(const [i,token] of logins.entries()){
  const seat=await api('/me/seat?examId='+examId,200,'GET',token);
  assert.equal(seat.sessionId,members[i]?.sessionId,'Fixture allocation must agree with the scoring shift');
  assert.equal((await api('/me/payment-status?examId='+examId,200,'GET',token)).status,'waived');
 }
 await api(path+'/demo-document-settings',200,'POST',admin,{});
 await api(path+'/card-runs',202,'POST',admin,{});
 await wait('verified admit-card manifest',async()=>(await api(path+'/card-run',200,'GET',admin)).status==='ready');
 for(const token of logins){
  const card=await api('/me/admit-card?examId='+examId,200,'GET',token);assert.equal(card.status,'ready');
 }
}

await api(scorePath+'/synthetic-cohort',200,'PUT',admin,{members});
assert.equal((await api(scorePath+'/runs',409,'POST',admin,revision(1))).code,'unresolved_required_sheets');
await api('/uploads/'+deferredUpload+'/complete',200,'POST',admin,{});
const v1=await api(scorePath+'/runs',202,'POST',admin,revision(1));
await api(own,404,'GET',logins[0]);
async function untilRevision(version:number){
 const until=Date.now()+45000;
 while(Date.now()<until){const status=await api(resultsPath,200,'GET',admin);if((status.revisions as Array<{version:number}>).some(x=>x.version===version))return;await delay(250);}
 throw new Error('Result event did not materialize');
}
await untilRevision(1);
await api(own,404,'GET',logins[0]);
await api(resultsPath+'/publish',200,'POST',admin,{version:1,releaseAt:new Date(Date.now()-1000).toISOString()});
const before=await api(own,200,'GET',logins[0]);
assert.equal(before.rawQuarterUnits,16);assert.equal(before.version,1);assert.equal(before.rank,1);
const v2=await api(scorePath+'/runs',202,'POST',admin,revision(2));
assert.notEqual(v1.manifestDigest,v2.manifestDigest);
await untilRevision(2);
const releaseAt=new Date(Date.now()+8000);
await api(resultsPath+'/publish',200,'POST',admin,{version:2,releaseAt:releaseAt.toISOString()});
assert.equal((await api(own,200,'GET',logins[0])).version,1);
await delay(Math.max(0,+releaseAt-Date.now()+150));
const after=await api(own,200,'GET',logins[0]);
assert.equal(after.version,2);assert.equal(after.rawQuarterUnits,1);
assert.deepEqual((after.changes as Array<{question:number}>).map(x=>x.question),[1,2,3]);
assert.equal((after.prior as {rawQuarterUnits:number}).rawQuarterUnits,16);
const all=await Promise.all(logins.map(token=>api(own,200,'GET',token)));
assert.deepEqual(all.map(x=>x.rawQuarterUnits),[1,11,6,16]);
assert.ok(all.every(x=>x.version===2&&Number.isInteger(x.normalisedCents)&&Number.isInteger(x.rank)));
const lookupSamples:number[]=[];
const loadStart=performance.now();
await Promise.all(Array.from({length:8},async(_,worker)=>{
 for(let i=0;i<20;i++){
  const begin=performance.now();assert.equal((await api(own,200,'GET',logins[(i+worker)%logins.length])).version,2);
  lookupSamples.push(performance.now()-begin);
 }
}));
const requestsPerSecond=Math.round(10000*lookupSamples.length/(performance.now()-loadStart))/10;
lookupSamples.sort((a,b)=>a-b);
const ms=(p:number)=>Math.round(10*lookupSamples[Math.ceil(p*lookupSamples.length)-1]!)/10;
await api(own,404,'GET',stranger);
let offlineLoad:{requests:number;p95Ms:number}|undefined;
if(process.argv.includes('--scoring-offline')){
 const project=process.env.COMPOSE_PROJECT_NAME;
 if(!project||!/^algohire-review-[a-z0-9-]+$/.test(project))throw new Error('Use a dedicated algohire-review-* Compose project for the offline test');
 const docker=(...args:string[])=>execFileSync('docker',args,{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']}).trim();
 const targets=['assessment-api','assessment-worker'].map(service=>{
  const id=docker('ps','-q','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service='+service);
  assert.match(id,/^[a-f0-9]{12,64}$/);return id;
 });
 try{
  docker('stop','--time','5',...targets);
  for(const id of targets)assert.equal(docker('inspect','--format','{{.State.Running}}',id),'false');
  const samples:number[]=[];
  await Promise.all(Array.from({length:8},async(_,worker)=>{
   for(let i=0;i<10;i++){
    const begin=performance.now();
    assert.equal((await api(own,200,'GET',logins[(i+worker)%logins.length])).version,2);
    samples.push(performance.now()-begin);
   }
  }));
  samples.sort((a,b)=>a-b);
  offlineLoad={requests:samples.length,p95Ms:Math.round(10*samples[Math.ceil(.95*samples.length)-1]!)/10};
 }finally {docker('start',...targets);}
}
console.log(JSON.stringify({status:'passed',scenario:10,examId,count:4,questions:150,shifts:2,elapsedMs:Date.now()-started,before:before.rawQuarterUnits,after:after.rawQuarterUnits,
 fullJourney:process.argv.includes('--journey'),candidate:'scoring-'+examId+'-0@demo.local',digestV1:v1.manifestDigest,digestV2:v2.manifestDigest,offlineLoad,load:{profile:'warm local smoke; 4 synthetic candidates, 8 clients',requestsPerSecond,requests:lookupSamples.length,p50Ms:ms(.5),p95Ms:ms(.95),p99Ms:ms(.99)}},null,2));
