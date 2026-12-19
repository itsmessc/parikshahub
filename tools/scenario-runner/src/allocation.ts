import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
const base=process.env.BASE_URL??'http://localhost:8080';
const examId=randomUUID();
async function call(path:string,token:string|undefined,method='GET',body?:unknown,expected=200):Promise<Record<string,unknown>>{
 const response=await fetch(base+'/api/v1'+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(10000)});
 assert.equal(response.status,expected,await response.clone().text());return response.json() as Promise<Record<string,unknown>>;
}
async function login(email:string){return (await call('/auth/login',undefined,'POST',{email,password:'DemoOnly!2026'})).accessToken as string;}
async function until(check:()=>Promise<boolean>){const end=Date.now()+90000;while(Date.now()<end){if(await check())return;await delay(200);}throw new Error('Allocation check timed out');}
const admin=await login('board-admin@demo.local');
await call('/admin/demo/exams',admin,'POST',{examId},201);
const tokens:string[]=[];
for(let i=0;i<4;i++){
 const email=`allocation-${examId}-${i}@demo.local`;
 await call('/admin/demo/candidates',admin,'POST',{email,waiverEligible:i<3},201);
 const token=await login(email);tokens.push(token);
 await call('/me/application',token,'PUT',{examId,fullName:`Synthetic allocation ${i}`,dateOfBirth:'1998-06-15',districtPreferences:[1,2,3],groundFloor:i===0,scribe:i===0},201);
}
// The UI selects names, while authorization still scopes the underlying IDs.
const ownExams=(await call('/me/exams',tokens[0])).exams as {id:string;name:string}[];
assert.ok(ownExams.some(exam=>exam.id===examId&&exam.name.length>0));
const unrelatedCandidate=await login('candidate@demo.local');
assert.ok(!((await call('/me/exams',unrelatedCandidate)).exams as {id:string}[]).some(exam=>exam.id===examId));
await call('/me/exams',undefined,'GET',undefined,401);
await call('/me/exams',admin,'GET',undefined,403);
await call('/admin/source-exams',tokens[0],'GET',undefined,403);
await call('/admin/source-exams?cursor=invalid',admin,'GET',undefined,422);
const catalog=await call('/admin/source-exams',admin);
assert.ok(Array.isArray(catalog.exams)&&catalog.exams.length<=50);
assert.ok(catalog.exams.every((exam:Record<string,unknown>)=>typeof exam.name==='string'&&!('fullName'in exam)));
let state:Record<string,unknown>={};
await until(async()=>{try{state=await call(`/admin/exams/${examId}/allocation-inputs`,admin);return state.eligibleCount===3&&state.projectedCount===4&&state.unresolvedCount===0;}catch{return false;}});
const pools=[{id:'ordinary',centreId:'centre-1',sessionId:'session-1',district:1,capacity:1,groundFloor:false,scribe:false},{id:'accessible',centreId:'centre-1',sessionId:'session-1',district:1,capacity:1,groundFloor:true,scribe:true}];
await call(`/admin/exams/${examId}/seat-pools`,admin,'PUT',{pools});
async function requestRun(){state=await call(`/admin/exams/${examId}/allocation-inputs`,admin);return call('/admin/allocation-runs',admin,'POST',{examId,projectionVersion:state.projectionVersion,capacityVersion:state.capacityVersion},202);}
async function status(id:unknown){return call(`/admin/allocation-runs/${String(id)}`,admin);}
const impossible=await requestRun();
await until(async()=>(await status(impossible.id)).status==='infeasible');
assert.equal((await status(impossible.id)).assignedCount,0);
await call(`/me/seat?examId=${examId}`,tokens[0], 'GET',undefined,404);
pools[0]!.capacity=2;
await call(`/admin/exams/${examId}/seat-pools`,admin,'PUT',{pools});
const project=process.env.COMPOSE_PROJECT_NAME??'algohire';
const docker=(...args:string[])=>execFileSync('docker',args,{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']}).trim();
const workers=docker('ps','-aq','--filter',`label=com.docker.compose.project=${project}`,'--filter','label=com.docker.compose.service=exam-operations-worker').split(/\s+/).filter(Boolean);
assert.equal(workers.length,1,'Use one operations worker for this isolated fault check');
let stopped=false;
try{
 docker('stop','--time','10',workers[0]!);stopped=true;
 const stale=await requestRun();
 await call(`/admin/exams/${examId}/seat-pools`,admin,'PUT',{pools});
 docker('start',workers[0]!);stopped=false;
 await until(async()=>(await status(stale.id)).status==='stale');
 assert.equal((await status(stale.id)).assignedCount,0);
 state=await call(`/admin/exams/${examId}/allocation-inputs`,admin);
 const input={examId,projectionVersion:state.projectionVersion,capacityVersion:state.capacityVersion};
 const requests=await Promise.all(Array.from({length:3},()=>call('/admin/allocation-runs',admin,'POST',input,202)));
 assert.equal(new Set(requests.map(x=>x.id)).size,1);
 const id=requests[0]!.id;
 await until(async()=>(await status(id)).status==='complete');
 const result=await status(id);assert.equal(result.assignedCount,3);assert.equal(result.expectedCount,3);
 const seats=await Promise.all(tokens.slice(0,3).map(token=>call(`/me/seat?examId=${examId}`,token)));
 assert.equal(seats[0]!.groundFloor,true);assert.equal(seats[0]!.scribe,true);
 assert.equal(new Set(seats.map(x=>`${x.centreId}:${x.sessionId}:${x.groundFloor}:${x.scribe}:${x.seatNumber}`)).size,3);
 await call(`/me/seat?examId=${examId}`,tokens[3],'GET',undefined,404);
 await call(`/admin/allocation-runs/${String(id)}`,tokens[0],'GET',undefined,403);
 await call(`/admin/exams/${examId}/seat-pools`,admin,'PUT',{pools},409);
 assert.equal((await requestRun()).id,id);
 console.log(JSON.stringify({status:'passed',scope:'live allocation small profile, not full scenario 2',examId,runId:id,assignmentDigest:result.assignmentDigest,checks:['named exam catalog authentication, ownership and role boundaries','event-fed applicant projection','infeasible has no partial seats','capacity change makes queued run stale','concurrent requests reuse immutable run','complete plan activated atomically','accessibility and candidate ownership','active capacities cannot be edited in place']},null,2));
}finally{if(stopped)docker('start',workers[0]!);}
