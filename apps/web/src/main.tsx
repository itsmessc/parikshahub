import { useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import './style.css';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });
const services = ['applications', 'exam-operations', 'assessment', 'results', 'delivery'];
function Status() {
  const query = useQuery({ queryKey: ['foundation-health'], queryFn: async () => Promise.all(services.map(async service => {
    try { const response = await fetch(`/health/${service}/ready`); return { service, ready: response.ok }; }
    catch { return { service, ready: false }; }
  })), refetchInterval: 10000, refetchIntervalInBackground: false });
  return <section><h2>Service readiness</h2><p>Readiness checks each API and its own database. Workers and brokers are checked separately by the foundation test.</p>
    {query.isPending ? <p role="status">Checking services…</p> : <ul>{query.data?.map(item => <li key={item.service}>{item.service}: <strong>{item.ready ? 'ready' : 'unavailable'}</strong></li>)}</ul>}
    <p>Exam applications, payments and results are not implemented yet.</p></section>;
}
function Login() {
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
      setMessage(`Signed in as ${result.role}. This foundation screen only verifies login; exam features are still being built.`);
      // No persistent browser session until candidate routes need it. Never store token on disk.
    } catch { setMessage('The service is unavailable. Please try again.'); }
    finally { setPending(false); }
  }
  return <section><h2>Demo login check</h2><form onSubmit={event => { void submit(event); }}>
    <label>Email<input name="email" type="email" autoComplete="username" required /></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
    <button disabled={pending}>{pending ? 'Checking…' : 'Check login'}</button>
  </form><p role="status">{message}</p></section>;
}
function App() {
  return <main><header><p>ParikshaHub</p><h1>Foundation workspace</h1><p>The services are connected first. Exam features come next.</p>
    <nav aria-label="Main"><Link to="/">Status</Link><Link to="/login">Demo login</Link></nav></header>
    <Routes><Route path="/" element={<Status />} /><Route path="/login" element={<Login />} /><Route path="*" element={<p>Page not found. <Link to="/">Return to status</Link></p>} /></Routes></main>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><BrowserRouter><App /></BrowserRouter></QueryClientProvider>);
