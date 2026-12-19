import { useState,type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useSession } from '../../app/session.js';
import { api,ApiError } from '../../shared/api.js';
import { ExamPicker } from '../../shared/exam-picker.js';
type CandidateResult={version:number;reason:string;rawQuarterUnits:number;normalisedCents:number;rank:number;wrong:number;prior:{rawQuarterUnits:number;normalisedCents:number;rank:number}|null;changes:{question:number;before:number;after:number}[]};
export function CandidateResultPage(){
 const {session,examId,setExamId}=useSession();
 const result=useQuery({queryKey:['result',session?.subject,examId],enabled:session?.role==='candidate',queryFn:async()=>{
  try{return await api<CandidateResult>('/me/result?examId='+encodeURIComponent(examId),session!.accessToken);}
  catch(error){if(error instanceof ApiError&&error.status===404)return null;throw error;}
 },refetchInterval:10000});
 if(session?.role!=='candidate')return <p><Link to="/login">Sign in</Link> to view your result.</p>;
 const row=result.data;
 return <section><div className="page-heading"><h1>My result</h1></div>
  <ExamPicker token={session.accessToken} subject={session.subject} value={examId} onChange={setExamId}/>
  {result.isPending&&<p role="status">Checking your result.</p>}
  {result.isError&&<p role="alert">Could not check your result. Please try again.</p>}
  {row===null&&<p role="status">There is no published result for this examination yet.</p>}
  {row&&<article className="panel feature-panel"><div className="panel-heading"><h2>Revision {row.version}</h2><span className="status-label success">Published</span></div><p>{row.reason}</p>
    <dl className="detail-list result-summary"><div><dt>Raw marks</dt><dd>{row.rawQuarterUnits/4}</dd></div>
    <div><dt>Normalised marks</dt><dd>{(row.normalisedCents/100).toFixed(2)}</dd></div>
    <div><dt>Merit rank</dt><dd>{row.rank}</dd></div><div><dt>Wrong answers</dt><dd>{row.wrong}</dd></div></dl>
    {row.prior&&<div className="notice"><h3>What changed</h3><p>Previous revision: {row.prior.rawQuarterUnits/4} raw marks, {(row.prior.normalisedCents/100).toFixed(2)} normalised marks, rank {row.prior.rank}.</p>
      <ul>{row.changes.map(change=><li key={change.question}>Question {change.question}: {change.before/4} to {change.after/4} marks</li>)}</ul></div>}
  </article>}
 </section>;
}
type Revision={id:string;version:number;releaseAt:string|null;count:string};
export function AdminResultPage(){
 const {session,examId,setExamId}=useSession();
 if(session?.role!=='board-admin')return <p>Sign in as a board administrator.</p>;
 return <section><div className="page-heading"><h1>Result publication</h1></div>
  <ExamPicker admin token={session.accessToken} subject={session.subject} value={examId} onChange={setExamId}/>
  <Revisions key={session.subject+':'+examId} token={session.accessToken} examId={examId}/>
 </section>;
}
function Revisions({token,examId}:{token:string;examId:string}){
 const path='/admin/results/'+encodeURIComponent(examId);
 const query=useQuery({queryKey:['result-revisions',examId],queryFn:()=>api<{revisions:Revision[]}>(path,token),refetchInterval:10000});
 const [busy,setBusy]=useState(false);
 const [status,setStatus]=useState('');
 async function submit(event:FormEvent<HTMLFormElement>,version:number){
  event.preventDefault();const date=String(new FormData(event.currentTarget).get('releaseAt'));
  setBusy(true);setStatus('');
  try{
   await api(path+'/publish',token,'POST',{version,releaseAt:new Date(date).toISOString()});
   setStatus('Release scheduled.');await query.refetch();
  }catch(error){setStatus(error instanceof ApiError?error.message:'Unable to schedule this result.');}
  finally{setBusy(false);}
 }
 return <article className="panel feature-panel">
  {query.isPending&&<p role="status">Checking prepared revisions.</p>}
  {query.isError&&<p role="alert">Unable to load revisions.</p>}
  {query.data?.revisions.length===0&&<p>No complete scoring revision is ready.</p>}
  {query.data?.revisions.map(row=><section className="revision-item" key={row.id}><div className="panel-heading"><h2>Revision {row.version}</h2><span className={row.releaseAt?"status-label success":"status-label attention"}>{row.releaseAt?"Release scheduled":"Awaiting release"}</span></div><p>{row.count} verified results</p>
   {row.releaseAt?<p>Release: {new Date(row.releaseAt).toLocaleString()}</p>:<form onSubmit={event=>{void submit(event,row.version);}}>
    <label>Release time in your local timezone<input type="datetime-local" name="releaseAt" required/></label>
    <button disabled={busy}>Schedule release</button></form>}
  </section>)}
  {status&&<p role="status">{status}</p>}
 </article>;
}
