import { useState,useRef } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '../../app/session.js';
import { api,ApiError } from '../../shared/api.js';
import { ExamPicker } from '../../shared/exam-picker.js';
type Inputs={projectionVersion:number;capacityVersion:number;eligibleCount:number;unresolvedCount:number;activeRunId:string|null};
type Run={id:string;status:string;expectedCount:number;assignedCount:number;assignmentDigest:string|null;failure:unknown};
type Seal={id:string;status:string;expectedCount:number;publishedCount:number;pageCount:number};
export function AllocationPage(){
 const {session}=useSession();
 if(!session)return <p>Please <Link to="/login">sign in</Link>.</p>;
 if(session.role!=='board-admin')return <p>Board administrator access is required.</p>;
 return <AdminAllocation token={session.accessToken} subject={session.subject}/>;
}
function AdminAllocation({token,subject}:{token:string;subject:string}){
 const {examId,setExamId}=useSession();
 return <section><div className="page-heading"><p className="eyebrow">Board workspace</p><h1>Seat allocation</h1><p>From an eligible roster to a complete, confirmed allocation.</p></div><ExamPicker token={token} subject={subject} admin value={examId} onChange={setExamId}/><AllocationWorkflow key={examId} token={token} subject={subject} examId={examId}/></section>;
}
function AllocationWorkflow({token,subject,examId}:{token:string;subject:string;examId:string}){
 const client=useQueryClient();const [runId,setRunId]=useState('');
 const [confirmClose,setConfirmClose]=useState(false);
 const requestId=useRef(crypto.randomUUID());
 const [ordinary,setOrdinary]=useState(80);const [supported,setSupported]=useState(20);
 const key=['allocation-inputs',subject,examId];
 const inputs=useQuery({queryKey:key,queryFn:()=>api<Inputs>(`/admin/exams/${examId}/allocation-inputs`,token),enabled:/^[a-f0-9-]{36}$/i.test(examId),refetchInterval:5000,refetchIntervalInBackground:false});
 const configure=useMutation({mutationFn:()=>api(`/admin/exams/${examId}/seat-pools`,token,'PUT',{pools:[
  {id:'demo-standard',centreId:'demo-centre',sessionId:'demo-session-1',district:1,capacity:ordinary,groundFloor:false,scribe:false},
  {id:'demo-supported',centreId:'demo-centre',sessionId:'demo-session-1',district:1,capacity:supported,groundFloor:true,scribe:true},
 ]}),onSuccess:()=>{void client.invalidateQueries({queryKey:key});}});
 const sourceKey=['source-roster',subject,examId];
 const source=useQuery({queryKey:sourceKey,queryFn:async()=>{try{return await api<Seal>(`/admin/source-exams/${examId}/roster-seal`,token);}catch(error){if(error instanceof ApiError&&error.status===404)return null;throw error;}},enabled:/^[a-f0-9-]{36}$/i.test(examId),refetchInterval:query=>query.state.data?.status==='sealed'?false:5000,refetchIntervalInBackground:false});
 const seal=useMutation({mutationFn:()=>api(`/admin/source-exams/${examId}/roster-seal`,token,'POST',{}),onSuccess:()=>{void client.invalidateQueries({queryKey:sourceKey});}});
 const ready=useQuery({queryKey:['ready-roster',subject,examId,source.data?.id],queryFn:()=>api<{ready:boolean;members:number}>(`/admin/exams/${examId}/rosters/${source.data!.id}`,token),enabled:!!source.data?.id,refetchInterval:query=>query.state.data?.ready?false:3000,refetchIntervalInBackground:false});
 const official=useMutation({mutationFn:()=>api<{id:string}>('/admin/allocation-runs',token,'POST',{examId,rosterId:source.data!.id,capacityVersion:inputs.data!.capacityVersion,requestId:requestId.current}),onSuccess:result=>setRunId(result.id)});
 const displayedRun=runId||inputs.data?.activeRunId||'';
 const run=useQuery({queryKey:['allocation-run',subject,displayedRun],queryFn:()=>api<Run>(`/admin/allocation-runs/${displayedRun}`,token),enabled:!!displayedRun,refetchInterval:query=>['queued','running'].includes(query.state.data?.status??'queued')?1000:false,refetchIntervalInBackground:false});
 const eligible=source.data?.expectedCount??inputs.data?.eligibleCount;
 const format=(value:number|undefined)=>value===undefined?'—':value.toLocaleString('en-IN');
 return <><div className="metric-strip"><div><span>Eligible candidates</span><strong>{format(eligible)}</strong></div><div><span>Roster</span><strong>{source.isPending?'Checking…':source.error?'Unavailable':source.data?.status==='sealed'?'Finalised':source.data?.status==='building'?'Preparing':source.data?.status==='failed'?'Needs attention':'Open'}</strong></div><div><span>Seat allocation</span><strong>{inputs.isPending?'Checking…':inputs.error?'Unavailable':inputs.data?.activeRunId?'Published':run.data?.status==='running'?'In progress':'Not published'}</strong></div></div>
 <div className="content-grid"><div className="workflow">
 <article className="panel"><div className="panel-heading"><h2><span className="step-number">01</span> Prepare capacity</h2><span className="status-label">{inputs.data?.capacityVersion?'Configured':'Not configured'}</span></div>
 <p>Set the available places before starting allocation. Capacity cannot change once an allocation is active.</p>
 <details><summary>Configure demonstration capacity</summary><p className="muted">This editor replaces capacity with one demonstration centre in District 1, Session 1. The combined limit is 1,200 places.</p>
 <div className="form-grid"><label>Standard places<input type="number" min={0} max={1200} value={ordinary} onChange={event=>setOrdinary(Number(event.target.value))}/></label>
 <label>Supported places<input type="number" min={0} max={1200} value={supported} onChange={event=>setSupported(Number(event.target.value))}/></label></div>
 <p className="small muted">Supported places include ground-floor seating and a reserved scribe.</p>
 <button disabled={configure.isPending||!!inputs.data?.activeRunId} onClick={()=>configure.mutate()}>{configure.isPending?'Saving…':'Save demonstration capacity'}</button></details>
 {inputs.data?.activeRunId&&<p className="notice">Capacity is locked because an allocation is published.</p>}
 {configure.error&&<p role="alert">{configure.error.message}</p>}</article>
 <article className="panel"><h2><span className="step-number">02</span> Finalise eligible candidates</h2><p>Close applications and prepare the final eligible list. All pending fee confirmations must be resolved first.</p>
 {!source.data&&<><label className="checkbox"><input type="checkbox" checked={confirmClose} onChange={event=>setConfirmClose(event.target.checked)}/>I understand that finalising permanently closes new applications and fee initiation for this examination.</label>
 <button disabled={seal.isPending||source.isPending||!!source.error||!confirmClose} onClick={()=>seal.mutate()}>{seal.isPending?'Finalising…':'Finalise candidate list'}</button></>}
 {source.data&&<div className="notice"><strong>{source.data.status==='sealed'?'Candidate list finalised':source.data.status==='failed'?'Roster preparation needs attention':'Preparing candidate list'}</strong><p>{format(source.data.publishedCount)} of {format(source.data.expectedCount)} records prepared · {format(ready.data?.members)} received for allocation.</p></div>}
 {(seal.error||source.error||ready.error)&&<p role="alert">{(seal.error??source.error??ready.error)?.message}</p>}</article>
 <article className="panel"><div className="panel-heading"><h2><span className="step-number">03</span> Allocate seats</h2>{run.data?.status==='complete'&&<span className="status-label success">Complete</span>}</div>
 <p>Allocation starts only after every candidate record arrives. Candidates see their seats only when the entire plan is validated.</p>
 {!inputs.data?.activeRunId&&<button disabled={official.isPending||!ready.data?.ready||!inputs.data?.capacityVersion||['queued','running'].includes(run.data?.status??'')} onClick={()=>official.mutate()}>{official.isPending?'Starting…':'Allocate seats'}</button>}
 {run.data&&<div className="run-progress" aria-live="polite"><strong>{run.data.status==='complete'?'Allocation complete':run.data.status==='running'?'Allocating seats':run.data.status==='queued'?'Waiting to start':run.data.status.replaceAll('_',' ')}</strong><p>{format(run.data.assignedCount)} of {format(run.data.expectedCount)} seats saved.</p><progress aria-label="Saved seat assignments" value={run.data.assignedCount} max={run.data.expectedCount||1}/>
 {run.data.status==='stale'&&<p>Inputs changed. Review capacity and start a new allocation.</p>}
 {run.data.status==='infeasible'&&<p>There is not enough compatible capacity. No seats from this run were published.</p>}</div>}
 {(official.error||run.error)&&<p role="alert">{(official.error??run.error)?.message}</p>}
 {run.data?.status==='complete'&&source.data&&<details><summary>Allocation verification</summary><p>Recompute this frozen roster to verify reproducibility. The currently published seats remain active.</p><button className="secondary" disabled={official.isPending} onClick={()=>{requestId.current=crypto.randomUUID();official.mutate();}}>Verify by recomputing</button></details>}</article>
 </div><aside className="side-note"><p className="eyebrow">Complete before visible</p><h2>Every candidate.<br/>Every seat.</h2><p>Saved work survives a worker restart. A partially completed allocation is never shown to candidates.</p><hr/><h3>Before finalising</h3><p>Check fee confirmations and available capacity. Finalising closes the application window and cannot be undone here.</p>{inputs.error&&<p role="status">Allocation inputs are not available yet. Configure capacity to begin.</p>}</aside></div></>;
}
