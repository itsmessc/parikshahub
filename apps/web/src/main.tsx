import { useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Route, Routes, useNavigate } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import './style.css';
import { SessionProvider, useSession } from './app/session.js';
import { ApplicationPage } from './features/application/page.js';
import { AllocationPage } from './features/allocation/page.js';
import { SeatPage } from './features/allocation/seat.js';

import { AdminCardPage, CardPage, VerifyCardPage } from './features/cards/page.js';

import { CandidateResultPage, AdminResultPage } from './features/results/page.js';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
const services = ['applications', 'exam-operations', 'assessment', 'results', 'delivery'];
function Status() {
  const query = useQuery({ queryKey: ['foundation-health'], queryFn: async () => Promise.all(services.map(async service => {
    try { const response = await fetch(`/health/${service}/ready`); return { service, ready: response.ok }; }
    catch { return { service, ready: false }; }
  })), refetchInterval: 10000, refetchIntervalInBackground: false });
  return <section><div className="page-heading"><p className="eyebrow">Administration</p><h1>System health</h1></div><p>Readiness checks each API and its own database. Workers and brokers are checked separately by the foundation test.</p>
    {query.isPending ? <p role="status">Checking services…</p> : <ul>{query.data?.map(item => <li key={item.service}>{item.service}: <strong>{item.ready ? 'ready' : 'unavailable'}</strong></li>)}</ul>}
    <p className="muted">These checks cover API availability. End-to-end workflow evidence is recorded separately.</p></section>;
}
function Login() {
  const { signIn } = useSession();
  const navigate = useNavigate();
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPending(true); setMessage('');
    const data = new FormData(event.currentTarget);
    try {
      const response = await fetch('/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: data.get('email'), password: data.get('password') }) });
      if (!response.ok) { setMessage(response.status === 429 ? 'Too many attempts. Please try again in a minute.' : 'Unable to sign in. Check your details or try again.'); return; }
      const result: { accessToken: string; role: string } = await response.json();
      const me = await fetch('/api/v1/me', { headers: { Authorization: `Bearer ${result.accessToken}` } });
      if (!me.ok) throw new Error('Session check failed');
      queryClient.clear();
      const identity = await me.json() as { sub: string };
      signIn({ ...result, subject: identity.sub });
      if (result.role === 'candidate') navigate('/candidate/application');
      else if (result.role === 'board-admin') navigate('/admin/allocation');
      else navigate('/');
    } catch { setMessage('The service is unavailable. Please try again.'); }
    finally { setPending(false); }
  }
  return <section className="login-layout"><div className="login-intro"><p className="eyebrow">Your examination journey</p><h1>A clear path.<br/>One place to begin.</h1><p>Manage your application, follow your fee status and find your examination seat.</p><div className="intro-note"><span>01 — Apply</span><span>02 — Confirm your fee</span><span>03 — Find your seat</span></div><p className="demo-note">Local demonstration · Synthetic data only</p></div>
    <div className="panel login-panel"><p className="eyebrow">Welcome back</p><h2>Sign in to ParikshaHub</h2><p>Use the email address for your account.</p><form onSubmit={event => { void submit(event); }}>
      <label>Email address<input name="email" type="email" autoComplete="username" placeholder="you@example.com" required /></label>
      <label>Password<input name="password" type="password" autoComplete="current-password" placeholder="Enter your password" required /></label>
      <button disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
      {message && <p role="alert">{message}</p>}
    </form><p className="muted small">Demo accounts are listed in the project README. No real examination fees are collected.</p></div>
  </section>;
}
function Overview() {
  const { session } = useSession();
  const admin = session?.role === 'board-admin';
  return <section><div className="page-heading"><p className="eyebrow">{admin ? 'Board workspace' : 'Examination portal'}</p><h1>{admin ? 'Bring the next step into focus.' : 'Your next step starts here.'}</h1><p>{admin ? 'Prepare your eligible roster and publish a complete seat allocation.' : 'A simple place to manage your examination application and allocation.'}</p></div>
    <div className="content-grid"><article className="panel"><h2>{admin ? 'Manage seat allocation' : 'Application and fee status'}</h2><p>{admin ? 'Choose an examination, review its roster and allocate seats when all records are ready.' : 'Submit your details and district preferences, then check your fee confirmation.'}</p><Link className="button" to={admin ? '/admin/allocation' : session ? '/candidate/application' : '/login'}>{admin ? 'Open allocation' : session ? 'View application' : 'Sign in to continue'} →</Link></article>
      <aside className="side-note"><p className="eyebrow">What’s available</p><h2>Application to allocation.</h2><p>Applications, simulated fee payments and seat allocation are available in this demonstration. Admit cards are available after generation; candidate results appear after release.</p>{session?.role === 'candidate' && <Link to="/candidate/seat">View your seat →</Link>}</aside></div>
  </section>;
}
function SystemPage() {
  const { session } = useSession();
  return session?.role === 'board-admin' ? <Status/> : <p>Sign in as a board administrator to view system health.</p>;
}

function App() {
  const { session, signOut } = useSession();
  return <div className="app-shell"><a className="skip-link" href="#content">Skip to content</a>
    <header className="site-header"><Link className="brand" to="/"><span className="brand-mark" aria-hidden="true">P</span><span>ParikshaHub<small>Examination management</small></span></Link>
      <nav aria-label="Main"><NavLink to="/" end>Overview</NavLink>
        {session?.role === 'candidate' && <><NavLink to="/candidate/application">Application</NavLink><NavLink to="/candidate/seat">My seat</NavLink><NavLink to="/candidate/admit-card">Admit card</NavLink><NavLink to="/candidate/result">My result</NavLink></>}
        {session?.role === 'board-admin' && <><NavLink to="/admin/allocation">Seat allocation</NavLink><NavLink to="/admin/admit-cards">Admit cards</NavLink><NavLink to="/admin/results">Results</NavLink><NavLink to="/system">System health</NavLink></>}
        {session ? <button className="text-button" onClick={signOut}>Sign out</button> : <NavLink to="/login">Sign in</NavLink>}
      </nav></header>
    <main id="content"><Routes><Route path="/" element={<Overview />} /><Route path="/system" element={<SystemPage/>}/><Route path="/login" element={<Login />} /><Route path="/candidate/application" element={<ApplicationPage />} /><Route path="/candidate/seat" element={<SeatPage/>}/><Route path="/candidate/admit-card" element={<CardPage/>}/><Route path="/candidate/result" element={<CandidateResultPage/>}/><Route path="/admin/results" element={<AdminResultPage/>}/><Route path="/verify" element={<VerifyCardPage/>}/><Route path="/admin/allocation" element={<AllocationPage />} /><Route path="/admin/admit-cards" element={<AdminCardPage/>}/><Route path="*" element={<div className="empty-state"><h1>Page not found</h1><Link to="/">Return to overview →</Link></div>} /></Routes></main>
    <footer className="site-footer"><span>ParikshaHub</span><span>Local demonstration · No real payments</span></footer>
  </div>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><SessionProvider><BrowserRouter><App /></BrowserRouter></SessionProvider></QueryClientProvider>);
