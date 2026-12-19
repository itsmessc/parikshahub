import { useRef, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { applicationSchema } from '@parikshahub/contracts';
import { useSession } from '../../app/session.js';
import { api, ApiError } from '../../shared/api.js';
import { ExamPicker } from '../../shared/exam-picker.js';

type Application = { id: string; fullName: string; dateOfBirth: string; districtPreferences: number[]; feePaise: number; eligible: boolean };
type Payment = { paymentId: string | null; status: 'unpaid' | 'waived' | 'pending' | 'confirmed' | 'reconciliation_required'; reconciliationRequired: boolean };
export function ApplicationPage() {
  const { session } = useSession();
  if (!session) return <p>Please <Link to="/login">sign in</Link> to apply. Your session is kept only in this tab’s memory.</p>;
  if (session.role !== 'candidate') return <p>This page is for candidates. You are signed in as {session.role}.</p>;
  return <CandidateApplication token={session.accessToken} candidateId={session.subject} />;
}
function CandidateApplication({ token, candidateId }: { token: string; candidateId: string }) {
  const {examId,setExamId}=useSession();
  return <section><div className="page-heading"><p className="eyebrow">Candidate portal</p><h1>Your application</h1><p>Manage the details and fee status for your chosen examination.</p></div>
    <ExamPicker token={token} subject={candidateId} value={examId} onChange={setExamId}/>
    <ApplicationDetails key={examId} token={token} candidateId={candidateId} examId={examId}/></section>;
}
function ApplicationDetails({token,candidateId,examId}:{token:string;candidateId:string;examId:string}) {
  const client = useQueryClient();
  const idempotencyKey = useRef(crypto.randomUUID());
  const application = useQuery({ queryKey: ['application', candidateId, examId], queryFn: async () => {
    try { return await api<Application>(`/me/application?examId=${examId}`, token); }
    catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; }
  } });
  const payment = useQuery({ queryKey: ['payment', candidateId, examId], enabled: !!application.data,
    queryFn: () => api<Payment>(`/me/payment-status?examId=${examId}`, token),
    refetchInterval: query => ['pending', 'reconciliation_required'].includes(query.state.data?.status ?? '') ? 2000 : false,
    refetchIntervalInBackground: false,
  });
  const submit = useMutation({ mutationFn: (body: unknown) => {
    const parsed = applicationSchema.safeParse(body);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Please check your application');
    return api('/me/application', token, 'PUT', parsed.data);
  }, onSuccess: () => { void client.invalidateQueries({ queryKey: ['application', candidateId, examId] }); } });
  const pay = useMutation({ mutationFn: () => api('/me/payment-intents', token, 'POST', { examId }, { 'Idempotency-Key': idempotencyKey.current }), onSuccess: () => { void client.invalidateQueries({ queryKey: ['payment', candidateId, examId] }); } });
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    submit.mutate({ examId, fullName: data.get('fullName'), dateOfBirth: data.get('dateOfBirth'),
      districtPreferences: [1, 2, 3].map(i => Number(data.get(`district${i}`))), groundFloor: data.has('groundFloor'), scribe: data.has('scribe') });
  }
  if (application.isPending) return <p role="status">Loading your application…</p>;
  if (application.error) return <p role="alert">Unable to load your application: {application.error.message}. If your session expired, sign in again.</p>;
  return <div className="content-grid"><article className="panel"><h2>Application details</h2>
    {application.data ? <><p>Application submitted for <strong>{application.data.fullName}</strong>.</p><p>District preferences: {application.data.districtPreferences.map(district=>`District ${district}`).join(' → ')}.</p>
      <p>Assessed fee: ₹{application.data.feePaise / 100}. Your recorded fee or waiver is shown here.</p></> :
      <form onSubmit={handleSubmit}><div className="form-grid"><label>Full name<input name="fullName" autoComplete="name" minLength={2} maxLength={100} required /></label>
        <label>Date of birth<input name="dateOfBirth" type="date" required /></label></div><fieldset><legend>Your preferred districts</legend><p className="muted small">Choose three different districts, in order of preference.</p><div className="preferences-grid">
        {[1, 2, 3].map(i => <label key={i}>Preference {i}<select name={`district${i}`} defaultValue={i}>{Array.from({ length: 30 }, (_, j) => <option key={j} value={j + 1}>District {j + 1}</option>)}</select></label>)}</div></fieldset><fieldset><legend>Accessibility support</legend>
        <label className="checkbox"><input name="groundFloor" type="checkbox" />I need a ground-floor seat</label>
        <label className="checkbox"><input name="scribe" type="checkbox" />I need a scribe</label></fieldset>
        <button disabled={submit.isPending}>{submit.isPending ? 'Submitting…' : 'Submit application'}</button>
        {submit.error && <p role="alert">{submit.error.message}</p>}
      </form>}
    {payment.isPending && application.data && <p role="status">Checking fee status…</p>}
    {payment.error && <p role="alert">Unable to refresh payment status. A refresh failure does not mean the payment failed. {payment.error.message}</p>}
    {payment.data && <div aria-live="polite"><h3>Fee status: {payment.data.status.replaceAll('_', ' ')}</h3>
      {payment.data.status === 'unpaid' && <button disabled={pay.isPending} onClick={() => pay.mutate()}>{pay.isPending ? 'Starting…' : 'Pay simulated ₹500 fee'}</button>}
      {payment.data.status === 'pending' && <p>Confirmation is pending. We will check the existing payment. You do not need to pay again.</p>}
      {payment.data.status === 'reconciliation_required' && <p>The gateway response needs checking. We will keep checking the same transaction.</p>}
      {payment.data.status === 'confirmed' && <p>Your fee is confirmed. You can check your seat allocation on the My seat page.</p>}
      {payment.data.status === 'waived' && <p>Your fee is waived. No payment is needed.</p>}
      {payment.data.reconciliationRequired && <p>A conflicting gateway observation has been flagged for finance review. A confirmed fee stays recorded.</p>}
      {pay.error && <p role="alert">{pay.error.message}. Refresh status before retrying; retries reuse the existing payment.</p>}
    </div>}
  </article><aside className="side-note"><p className="eyebrow">Your application journey</p><h2>One step at a time.</h2><p>Submit your details and preferences, confirm your fee or waiver, then check your seat allocation.</p><hr/><h3>Already applied?</h3><p>Confirmed seats appear only after the complete allocation is ready.</p><Link to="/candidate/seat">View my seat →</Link></aside></div>;
}
