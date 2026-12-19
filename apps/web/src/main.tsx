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
  const steps = admin
    ? [
        { number: '01', title: 'Seat allocation', description: 'Review the eligible roster and prepare a complete, compatible seat plan.', href: '/admin/allocation', label: 'Open allocation' },
        { number: '02', title: 'Admit cards', description: 'Generate examination cards and follow readiness as the worker runs.', href: '/admin/admit-cards', label: 'Manage admit cards' },
        { number: '03', title: 'Result publication', description: 'Review prepared score revisions and schedule when candidates can see them.', href: '/admin/results', label: 'Open results' },
      ]
    : [
        { number: '01', title: 'Application and fee status', description: 'Submit your details and preferences, then check your fee confirmation.', href: '/candidate/application', label: 'View application' },
        { number: '02', title: 'Seat and admit card', description: 'See your confirmed centre and session and download your card when it is ready.', href: '/candidate/seat', label: 'View your seat' },
        { number: '03', title: 'Your result', description: 'See published marks, merit rank and the explanation for any revision.', href: '/candidate/result', label: 'View your result' },
      ];
  return <section aria-label={admin ? 'Board workspace' : 'Examination portal'}>
    <div className="portal-hero">
      <div>
        <p className="eyebrow">{admin ? 'Board workspace' : 'Examination portal'}</p>
        <h1>{admin ? 'The examination, at a glance.' : 'Your examination journey.'}</h1>
        <p>{admin ? 'Manage a fair allocation, issue admit cards, and release complete results.' : 'Apply, find your seat, and check your result, all in one place.'}</p>
      </div>
      {!session && <Link className="button hero-action" to="/login">Sign in to continue</Link>}
      {admin && <Link className="button hero-action" to="/system">System health</Link>}
    </div>
    <div className="portal-steps">
      {steps.map(step => <article key={step.number} className="panel portal-step">
        <div className="portal-step-number" aria-hidden="true">{step.number}</div>
        <h2>{step.title}</h2><p>{step.description}</p>
        {session && <Link to={step.href}>{step.label} <span aria-hidden="true">↗</span></Link>}
      </article>)}
    </div>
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
