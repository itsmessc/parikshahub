import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const args=process.argv.slice(2);
const examId=args[args.indexOf('--exam-id')+1];
if(!args.includes('--exam-id')||!examId)throw new Error('Provide --exam-id for a fresh synthetic scenario 2 fixture');
const base=process.env.BASE_URL??'http://localhost:8080';
const project=process.env.COMPOSE_PROJECT_NAME??'algohire';
const docker=(...args:string[])=>execFileSync('docker',args,{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']}).trim();
const ids=docker('ps','-q','--filter','label=com.docker.compose.project='+project,'--filter','label=com.docker.compose.service=card-worker').split(/\s+/).filter(Boolean);
assert.equal(ids.length,1,'Run with exactly one local card worker');
const worker=ids[0]!;
async function call(path:string,token?:string,method='GET',body?:unknown,expected=200){
 const response=await fetch(base+'/api/v1'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(180000)});
 assert.equal(response.status,expected,await response.clone().text());return response;
}
async function json(path:string,token?:string,method='GET',body?:unknown,expected=200){return (await call(path,token,method,body,expected)).json() as Promise<Record<string,unknown>>;}
async function login(email:string){return (await json('/auth/login',undefined,'POST',{email,password:'DemoOnly!2026'})).accessToken as string;}
let admin=await login('board-admin@demo.local');
const path='/admin/exams/'+examId;
const candidate=await login('bulk-'+examId+'-0@demo.local');
const status=()=>json(path+'/card-run',admin);
assert.equal((await json('/me/admit-card?examId='+examId,candidate)).status,'pending');
await call('/me/admit-card/download?examId='+examId,candidate,'GET',undefined,409);
await json(path+'/demo-document-settings',admin,'POST',{});
const started=Date.now();
const run=await json(path+'/card-runs',admin,'POST',{},202);
assert.equal((await json(path+'/card-runs',admin,'POST',{},202)).id,run.id);
const before=docker('inspect','--format','{{.State.StartedAt}}',worker);
let checkpoint=0;
let restartObserved=false;
async function waitFor(label:string,check:()=>Promise<boolean>,timeout:number){
 const end=Date.now()+timeout;
 while(Date.now()<end){if(await check())return;await delay(300);}
 throw new Error('Timed out: '+label);
}
try{
 await waitFor('partial durable checkpoint',async()=>{
  const s=await status();assert.notEqual(s.status,'failed',String(s.failure));
  assert.ok(Number(s.readyCount)<Number(s.expectedCount),'Run completed before a crash could be injected');
  checkpoint=Number(s.readyCount);return checkpoint>0;
 },480000);
 docker('kill','--signal','KILL',worker);
 assert.equal(docker('inspect','--format','{{.State.ExitCode}}',worker),'137');
 docker('start',worker);
 await waitFor('actual restart after SIGKILL',async()=>docker('inspect','--format','{{.State.StartedAt}}',worker)!==before,60000);
 restartObserved=true;
 console.log(JSON.stringify({phase:'restarted',runId:run.id,checkpoint}));
 let refreshAt=Date.now()+300000;
 await waitFor('same run becomes ready after restart',async()=>{
  if(Date.now()>refreshAt){admin=await login('board-admin@demo.local');refreshAt=Date.now()+300000;}
  const s=await status();assert.equal(s.id,run.id);assert.notEqual(s.status,'failed',String(s.failure));assert.ok(Number(s.readyCount)>=checkpoint);
  return s.status==='ready';
 },3600000);
 const audit=await json('/admin/card-runs/'+run.id+'/audit',admin);
 for(const key of ['readyCount','jobCount','verifiedArtifacts'])assert.equal(audit[key],audit.expectedCount,key);
 for(const key of ['failedCount','missingCandidates','wrongVersionCount'])assert.equal(audit[key],0,key);
 assert.match(String(audit.manifestDigest),/^[a-f0-9]{64}$/);
 const fresh=await login('bulk-'+examId+'-0@demo.local');
 assert.equal((await json('/me/admit-card?examId='+examId,fresh)).status,'ready');
 const pdf=await call('/me/admit-card/download?examId='+examId,fresh);
 assert.match(pdf.headers.get('content-type')??'',/^application\/pdf/);
 assert.equal(Buffer.from(await pdf.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
 assert.deepEqual(await json('/public/credentials/verify',undefined,'POST',{token:'invalid'}),{validity:'invalid'});
 console.log(JSON.stringify({status:'passed',scenario:4,examId,runId:run.id,count:audit.expectedCount,checkpoint,restartObserved,manifestDigest:audit.manifestDigest,elapsedMs:Date.now()-started,scope:'Synthetic fixture; reduced scale unless count is 900000'},null,2));
}finally{
 // Only recover this test worker if the kernel signal left it stopped.
 if(docker('inspect','--format','{{.State.Status}}',worker)==='exited')docker('start',worker);
}
