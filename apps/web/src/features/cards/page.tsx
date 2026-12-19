import { useId, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useSession } from '../../app/session.js';
import { api, ApiError } from '../../shared/api.js';
import { ExamPicker } from '../../shared/exam-picker.js';

export function CardPage(){
 const {session,examId,setExamId}=useSession();
 if(session?.role!=='candidate')return <p>Sign in as a candidate to view your admit card. <Link to="/login">Sign in</Link></p>;
 return <section><div className="page-heading"><h1>My admit card</h1></div>
  <ExamPicker token={session.accessToken} subject={session.subject} value={examId} onChange={setExamId}/>
  <CardStatus key={session.subject+':'+examId} subject={session.subject} examId={examId} token={session.accessToken}/>
 </section>;
}
function CardStatus({subject,examId,token}:{subject:string;examId:string;token:string}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const path='/me/admit-card?examId='+encodeURIComponent(examId);
 const card=useQuery({queryKey:['admit-card',subject,examId],queryFn:()=>api<{status:string}>(path,token),refetchInterval:5000});
 const status=card.isError?undefined:card.data?.status;
 async function download(){
  setBusy(true);setError('');
  try{
   const response=await fetch('/api/v1/me/admit-card/download?examId='+encodeURIComponent(examId),{headers:{Authorization:'Bearer '+token}});
   if(!response.ok||!response.headers.get('content-type')?.startsWith('application/pdf'))throw new Error('Card unavailable');
   const url=URL.createObjectURL(await response.blob());
   const link=document.createElement('a');link.href=url;link.download='admit-card.pdf';link.click();
   window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch{setError('The card could not be downloaded. Check its status and try again.');void card.refetch();}
  finally{setBusy(false);}
 }
 return <article className="panel feature-panel" aria-busy={card.isPending}>
  <div className="panel-heading"><h2>Download your admit card</h2><span className={status==="ready"?"status-label success":status==="revoked"||status==="failed"?"status-label problem":"status-label attention"}>{status==="ready"?"Ready":status==="revoked"?"Revoked":status==="failed"?"Failed":card.isError?"Unavailable":"Pending"}</span></div>
  <p role="status">{card.isPending?'Checking your card.':card.isError?'Card status is temporarily unavailable.':status==='ready'?'Your admit card is ready.':status==='revoked'?'This admit card has been revoked.':status==='failed'?'The card could not be generated.':'Your admit card is not ready yet.'}</p>
  {status==='ready'&&<button disabled={busy} onClick={()=>{void download();}}>{busy?'Downloading…':'Download PDF'}</button>}
  {error&&<p role="alert">{error}</p>}
 </article>;
}
export function VerifyCardPage(){
 const [token]=useState(()=>window.location.hash.slice(1));
 const verificationSession=useId();
 const query=useQuery({queryKey:['verify-card',verificationSession],enabled:!!token,retry:false,gcTime:0,queryFn:async()=>{
  const response=await fetch('/api/v1/public/credentials/verify',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token}),cache:'no-store'});
  if(!response.ok)throw new Error('Verification unavailable');
  return response.json() as Promise<{validity:string}>;
 }});
 const status=query.data?.validity;
 return <section className="panel feature-panel"><h1>Admit card verification</h1><p role="status">
  {!token?'Open the link from an admit card QR code.':query.isPending?'Checking credential.':query.isError?'Verification temporarily unavailable.':status==='valid'?'Credential is valid.':status==='unavailable'?'Credential is not ready to verify.':'Credential is not valid.'}
 </p></section>;
}

export function AdminCardPage(){
 const {session,examId,setExamId}=useSession();
 if(session?.role!=='board-admin')return <p>Sign in as a board administrator.</p>;
 return <section><div className="page-heading"><h1>Generate admit cards</h1><p>Local demonstration, synthetic examination details only.</p></div>
  <ExamPicker admin token={session.accessToken} subject={session.subject} value={examId} onChange={setExamId}/>
  <CardRun key={examId} examId={examId} token={session.accessToken}/>
 </section>;
}
function CardRun({examId,token}:{examId:string;token:string}){
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState('');
 const path='/admin/exams/'+encodeURIComponent(examId);
 const run=useQuery({queryKey:['card-run',examId],queryFn:async()=>{
  try {return await api<{status:string;expectedCount:number;readyCount:number}>(path+'/card-run',token);}
  catch(error){if(error instanceof ApiError&&error.status===404)return null;throw error;}
 },refetchInterval:4000});
 async function begin(){
  setBusy(true);setError('');
  try{
   await api(path+'/demo-document-settings',token,'POST',{});
   await api(path+'/card-runs',token,'POST',{});
   await run.refetch();
  }catch(error){setError(error instanceof ApiError?error.message:'The card run could not be started.');}
  finally{setBusy(false);}
 }
 return <article className="panel feature-panel">
  {run.isPending&&<p role="status">Checking card run.</p>}
  {run.isError&&<p role="alert">Could not check this examination.</p>}
  {run.data===null&&<><p>Complete and activate seat allocation before starting a card run.</p><button disabled={busy} onClick={()=>{void begin();}}>{busy?'Starting…':'Generate using synthetic venue and schedule'}</button></>}
  {run.data&&<p role="status">{run.data.status}: {run.data.readyCount.toLocaleString()} of {run.data.expectedCount.toLocaleString()} cards ready</p>}
  {error&&<p role="alert">{error}</p>}
 </article>;
}
