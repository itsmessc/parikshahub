import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const args=process.argv.slice(2).filter(x=>x!=='--');
const value=(name:string,fallback:string)=>{const i=args.indexOf(name);return i<0?fallback:args[i+1]??fallback;};
const profile=value('--profile','small');if(!['small','assessment'].includes(profile))throw new Error('Use small or assessment profile');
const seed=Number(value('--seed','42'));if(!Number.isInteger(seed)||seed<0||seed>1000000)throw new Error('Invalid seed');
const count=profile==='assessment'?900000:3000;
const examId=randomUUID();const base=process.env.BASE_URL??'http://localhost:8080';const project=process.env.COMPOSE_PROJECT_NAME??'algohire';
const docker=(...x:string[])=>execFileSync('docker',x,{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']}).trim();
const workers=docker('ps','-aq','--filter',`label=com.docker.compose.project=${project}`,'--filter','label=com.docker.compose.service=exam-operations-worker').split(/\s+/).filter(Boolean);assert.equal(workers.length,1);
const worker=workers[0]!;let stopped=false;let admin='';
async function login(email:string){const r=await fetch(base+'/api/v1/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:'DemoOnly!2026'})});assert.equal(r.status,200);return ((await r.json()) as {accessToken:string}).accessToken;}
async function call(path:string,method='GET',body?:unknown,expected=200,token=admin):Promise<Record<string,unknown>>{
 const run=()=>fetch(base+'/api/v1'+path,{method,headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(180000)});
 let response=await run();if(response.status===401&&token===admin){admin=await login('board-admin@demo.local');token=admin;response=await run();}
 assert.equal(response.status,expected,await response.clone().text());return response.json() as Promise<Record<string,unknown>>;
}
async function until(label:string,check:()=>Promise<boolean>,timeout=3600000){const end=Date.now()+timeout;while(Date.now()<end){if(await check())return;await delay(500);}throw new Error('Timed out: '+label);}
const start=Date.now();admin=await login('board-admin@demo.local');
const stages:Record<string,number>={};
try{
 await call('/admin/demo/exams','POST',{examId},201);
 await call(`/admin/demo/exams/${examId}/seed-roster`,'POST',{count,seed},202);
 let seedProgress=-1;
 await until('source fixture',async()=>{const job=await call(`/admin/demo/exams/${examId}/seed-roster`);const progress=Math.floor(Number(job.cursor)/50000);if(progress!==seedProgress){seedProgress=progress;console.log(JSON.stringify({phase:'seed',created:job.cursor,total:count}));}return job.status==='complete';});
 stages.seedMs=Date.now()-start;
 // Hold the downstream consumer so a source seal alone cannot grant readiness.
 docker('stop','--time','10',worker);stopped=true;
 const seal=await call(`/admin/source-exams/${examId}/roster-seal`,'POST',{},202);const rosterId=seal.id as string;
 const repeatedSeal=await call(`/admin/source-exams/${examId}/roster-seal`,'POST',{},202);assert.equal(repeatedSeal.id,rosterId);
 await until('source pages sealed',async()=>{const s=await call(`/admin/source-exams/${examId}/roster-seal`);assert.notEqual(s.status,'failed','Source manifest failed validation');return s.status==='sealed';});
 stages.sourceSealedMs=Date.now()-start;
 const pools=[];
 for(let centre=0;centre<450;centre++)for(let session=0;session<3;session++)for(const [kind,capacity,groundFloor,scribe]of[['general',640,false,false],['ground',80,true,false],['scribe',80,true,true]]as const)
  pools.push({id:`c${centre}-s${session}-${kind}`,centreId:`centre-${String(centre).padStart(3,'0')}`,sessionId:`session-${session}`,district:centre%30+1,capacity,groundFloor,scribe});
 const capacity=await call(`/admin/exams/${examId}/seat-pools`,'PUT',{pools});
 const firstInput={examId,rosterId,capacityVersion:capacity.capacityVersion,requestId:randomUUID()};
 await call('/admin/allocation-runs','POST',firstInput,409);
 docker('start',worker);stopped=false;
 await until('all exact manifest pages',async()=>(await call(`/admin/exams/${examId}/rosters/${rosterId}`)).ready===true);
 const ready=await call(`/admin/exams/${examId}/rosters/${rosterId}`);assert.equal(ready.members,count);assert.equal(ready.expectedCount,count);
 stages.rosterReadyMs=Date.now()-start;console.log(JSON.stringify({phase:'roster-ready',count,rosterId}));
 const candidate=await login(`bulk-${examId}-0@demo.local`);
 await call(`/me/seat?examId=${examId}`,'GET',undefined,404,candidate);
 // A new application after source closure is rejected, rather than silently missed.
 const email=`late-${examId}@demo.local`;await call('/admin/demo/candidates','POST',{email,waiverEligible:true},201);
 const late=await login(email);
 await call('/me/application','PUT',{examId,fullName:'Synthetic late applicant',dateOfBirth:'1998-06-15',districtPreferences:[1,2,3],groundFloor:false,scribe:false},409,late);
 const first=await call('/admin/allocation-runs','POST',firstInput,202);const runId=first.id as string;
 assert.equal((await call('/admin/allocation-runs','POST',firstInput,202)).id,runId);
 let killed=false;let lastPhase='';let checkpoint=0;
 await until('first allocation and recovery',async()=>{
  const status=await call(`/admin/allocation-runs/${runId}`);
  if(status.phase!==lastPhase){lastPhase=String(status.phase);console.log(JSON.stringify({phase:lastPhase,runId,copied:status.copiedCount,staged:status.stagedCount,status:status.status}));}
  assert.ok(!['failed','infeasible','stale'].includes(String(status.status)),JSON.stringify(status));
  if(!killed&&Number(status.stagedCount)>0&&Number(status.stagedCount)<count){
   checkpoint=Number(status.stagedCount);
   docker('kill','--signal','KILL',worker);stopped=true;
   await call(`/me/seat?examId=${examId}`,'GET',undefined,404,candidate);
   docker('start',worker);stopped=false;killed=true;
   console.log(JSON.stringify({phase:'worker-killed',checkpoint}));
  }
  return status.status==='complete';
 });
 if(profile==='assessment')assert.equal(killed,true,'Assessment run must exercise an actual partial-stage SIGKILL');
 const firstAudit=await call(`/admin/allocation-runs/${runId}/audit`);assert.equal(firstAudit.assignmentCount,count);assert.equal(firstAudit.incompatible,0);assert.equal(firstAudit.overfilled,0);assert.equal(firstAudit.activeRunId,runId);
 stages.firstCompleteMs=Date.now()-start;
 const second=await call('/admin/allocation-runs','POST',{...firstInput,requestId:randomUUID()},202);const secondId=second.id as string;assert.notEqual(secondId,runId);
 await until('independent rerun',async()=>{const s=await call(`/admin/allocation-runs/${secondId}`);assert.ok(!['failed','stale','infeasible'].includes(String(s.status)),JSON.stringify(s));return s.status==='complete';});
 const secondAudit=await call(`/admin/allocation-runs/${secondId}/audit`);assert.equal(secondAudit.assignmentCount,count);assert.equal(secondAudit.incompatible,0);assert.equal(secondAudit.overfilled,0);assert.equal(secondAudit.assignmentDigest,firstAudit.assignmentDigest);assert.equal(secondAudit.activeRunId,runId);
 const freshCandidate=await login(`bulk-${examId}-0@demo.local`);const seat=await call(`/me/seat?examId=${examId}`,'GET',undefined,200,freshCandidate);assert.equal(seat.groundFloor,true);assert.equal(seat.scribe,true);
 stages.totalMs=Date.now()-start;
 console.log(JSON.stringify({status:'passed',scenario:2,profile,seed,examId,rosterId,candidates:count,centres:450,sessions:3,runId,rerunId:secondId,assignmentDigest:firstAudit.assignmentDigest,workerKilled:killed,checkpoint,stages,checks:['source closes against late applications','manifest barrier waits for every exact page','full persisted seat audit has zero incompatibilities and overfilled pools','genuine recomputation matches digest',...(killed?['partial-stage crash recovery and no partial seat visibility']:[]),'identical rerun preserves active seat revision'],limits:'Synthetic source fixture with fee waivers; not a measured HTTP application-ingress benchmark'},null,2));
}finally{if(stopped)docker('start',worker);}
