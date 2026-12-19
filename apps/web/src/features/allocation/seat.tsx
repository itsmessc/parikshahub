import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useSession } from '../../app/session.js';
import { api, ApiError } from '../../shared/api.js';
import { ExamPicker } from '../../shared/exam-picker.js';

type Seat = { centreId: string; sessionId: string; seatPoolId: string; seatNumber: number; district: number; groundFloor: boolean; scribe: boolean };
// Translate only known synthetic fixtures; never infer real addresses or dates.
function centreLabel(id: string) {
  if (id === 'demo-centre') return 'Demonstration centre';
  const match = /^centre-(\d+)$/.exec(id);
  return match ? `Test centre ${Number(match[1]) + 1}` : 'Allocated centre';
}
function sessionLabel(id: string) {
  if (id === 'demo-session-1') return 'Session 1';
  const match = /^session-(\d+)$/.exec(id);
  return match ? `Session ${Number(match[1]) + 1}` : 'Allocated session';
}
export function SeatPage() {
  const { session, examId, setExamId } = useSession();
  const query = useQuery({ queryKey: ['seat', session?.subject, examId], enabled: session?.role === 'candidate',
    queryFn: async () => { try { return await api<Seat>(`/me/seat?examId=${examId}`, session!.accessToken); }
      catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; } },
    refetchInterval: q => q.state.data ? false : 10000, refetchIntervalInBackground: false });
  if (!session) return <div className="empty-state"><h2>Your examination seat</h2><p>Sign in to view your allocation.</p><Link className="button" to="/login">Sign in</Link></div>;
  if (session.role !== 'candidate') return <p role="alert">This page is for candidates.</p>;
  const seat = query.data;
  const section = seat?.seatPoolId.endsWith('scribe') || seat?.seatPoolId === 'demo-supported' ? 'Supported section'
    : seat?.seatPoolId.endsWith('ground') ? 'Ground-floor section' : seat?.seatPoolId.endsWith('general') || seat?.seatPoolId === 'demo-standard' ? 'General section' : null;
  return <section><div className="page-heading"><p className="eyebrow">Candidate portal</p><h1>Your examination seat</h1><p>Your confirmed allocation, all in one place.</p></div>
    <ExamPicker token={session.accessToken} subject={session.subject} value={examId} onChange={setExamId} />
    {query.isPending && <div className="panel empty-state" role="status">Checking your allocation…</div>}
    {query.error && <p role="alert">We couldn’t check your seat. {query.error.message}</p>}
    {seat === null && <div className="panel empty-state"><span className="status-label">Awaiting allocation</span><h2>Your seat will appear here</h2><p>We’ll show your seat once allocation is complete. You don’t need to take any action here.</p><Link to="/candidate/application">View your application →</Link></div>}
    {seat && <div className="content-grid"><article className="panel seat-card"><div className="panel-heading"><h2>Allocation confirmed</h2><span className="status-label success">Ready</span></div>
      <div className="seat-highlight"><span>Your seat</span><strong>{String(seat.seatNumber).padStart(3, '0')}</strong>{section && <span>{section}</span>}</div>
      <dl className="detail-list"><div><dt>Examination centre</dt><dd>{centreLabel(seat.centreId)}</dd></div><div><dt>District</dt><dd>District {seat.district}</dd></div><div><dt>Examination session</dt><dd>{sessionLabel(seat.sessionId)}</dd></div></dl>
      <div className="support-note"><h3>Your arrangements</h3><p>{seat.groundFloor ? 'Ground-floor seating' : 'Standard seating'} · {seat.scribe ? 'Scribe support reserved' : 'No scribe reserved'}</p></div>
    </article><aside className="side-note"><p className="eyebrow">Before your examination</p><h2>Keep your next step in view.</h2><Link to="/candidate/admit-card">View admit card</Link><p>This is a synthetic demonstration allocation. Check your admit card for the synthetic venue and schedule when it is ready.</p><Link to="/candidate/application">Back to application →</Link></aside></div>}
  </section>;
}
