import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ChefHat, ShieldCheck, Store, LogOut } from 'lucide-react';
import { api, setCsrfToken } from './api';
import Ops from './Ops';
import CustomerOrder from './CustomerOrder';

type Session = { user: { id: string; name: string; email: string; role: string }; restaurantId: string };
type Mode = 'login'|'register'|'forgot'|'verify'|'reset';
function Dashboard() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<Mode>(window.location.pathname === '/verify-email' ? 'verify' : window.location.pathname === '/reset-password' ? 'reset' : 'register');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Session>('/api/auth/me').then(setSession).catch(() => setSession(null)).finally(() => setLoading(false));
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(''); setMessage(''); setBusy(true);
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    try {
      if (mode === 'verify') {
        await api('/api/auth/verify-email', { method: 'POST', body: JSON.stringify({ token: new URLSearchParams(window.location.search).get('token') || body.token }) });
        setMessage('Email verified. You can now sign in.'); setMode('login');
      } else if (mode === 'forgot') {
        const result = await api<{message:string}>('/api/auth/password-reset/request', { method:'POST', body:JSON.stringify(body) });
        setMessage(result.message);
      } else if (mode === 'reset') {
        const result = await api<{message:string}>('/api/auth/password-reset/confirm', { method:'POST', body:JSON.stringify({ token:new URLSearchParams(window.location.search).get('token') || body.token, password:body.password }) });
        setMessage(result.message); setMode('login');
      } else if (mode === 'register') {
        const result = await api<{message:string}>('/api/auth/register', { method:'POST', body:JSON.stringify(body) });
        setMessage(import.meta.env.DEV ? result.message + ' In development, the verification link appears in the API terminal.' : result.message);
        setMode('login');
      } else {
        const result = await api<Session & {csrfToken:string}>('/api/auth/login', { method:'POST', body:JSON.stringify(body) });
        setCsrfToken(result.csrfToken); setSession(result);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong'); }
    finally { setBusy(false); }
  }
  async function logout() {
    try { await api('/api/auth/logout', { method:'POST', body:'{}' }); setCsrfToken(''); setSession(null); setMode('login'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Sign out failed'); }
  }

  if (loading) return <main className="center"><div className="loader"/>Loading KitchenPro…</main>;
  if (session) return <main className="shell">
    <header><div className="brand"><span className="brand-icon"><ChefHat/></span><span>Kitchen<span>Pro</span></span></div><button className="quiet" onClick={logout}><LogOut size={16}/> Sign out</button></header>
    <motion.section className="welcome" initial={{opacity:0,y:12}} animate={{opacity:1,y:0}}>
      <div className="eyebrow"><ShieldCheck size={15}/> VERIFIED OWNER SESSION</div><h1>Welcome, {session.user.name}</h1>
      <p>Your restaurant workspace is ready. Manage your menu, tables, orders and kitchen below. Customers order and pay from the QR code on each table.</p>
      <div className="info"><Store/><div><b>Restaurant workspace</b><small>{session.restaurantId}</small></div></div>
    </motion.section>
    <Ops role={session.user.role}/>
  </main>;

  const title = mode==='register'?'Create your workspace':mode==='login'?'Sign in to KitchenPro':mode==='forgot'?'Reset your password':mode==='verify'?'Verify your email':'Choose a new password';
  return <main className="auth-layout">
    <section className="visual"><div className="brand"><span className="brand-icon"><ChefHat/></span><span>Kitchen<span>Pro</span></span></div><div className="visual-copy"><div className="eyebrow">RESTAURANT OPERATIONS, REIMAGINED</div><h1>Run your restaurant with clarity.</h1><p>A secure foundation for your restaurant's next chapter.</p></div><div className="visual-foot">KITCHENPRO · RESTAURANT MANAGEMENT</div></section>
    <section className="form-side"><motion.form className="auth-card" onSubmit={submit} initial={{opacity:0,y:12}} animate={{opacity:1,y:0}}>
      <div className="eyebrow">KITCHENPRO ACCOUNT</div><h2>{title}</h2><p className="muted">{mode==='register'?'Set up your restaurant owner account.':mode==='login'?'Access your restaurant workspace securely.':'Follow the secure account recovery process.'}</p>
      {mode==='register' && <><label>Restaurant name<input name="restaurantName" required minLength={2} maxLength={120} placeholder="e.g. The Green Table"/></label><label>Your name<input name="ownerName" required minLength={2} maxLength={100} placeholder="Owner name"/></label></>}
      {(mode==='register'||mode==='login'||mode==='forgot') && <label>Email address<input name="email" type="email" required autoComplete="email" placeholder="you@restaurant.com"/></label>}
      {(mode==='login'||mode==='register'||mode==='reset') && <label>{mode==='reset'?'New password':'Password'}<input name="password" type="password" required minLength={mode==='register'||mode==='reset'?12:1} maxLength={128} autoComplete={mode==='login'?'current-password':'new-password'} placeholder={mode==='login'?'Your password':'At least 12 characters'}/></label>}
      {mode==='verify' && !new URLSearchParams(window.location.search).get('token') && <label>Verification token<input name="token" required minLength={32}/></label>}
      {mode==='reset' && !new URLSearchParams(window.location.search).get('token') && <label>Reset token<input name="token" required minLength={32}/></label>}
      {error && <div className="error" role="alert">{error}</div>}{message && <div className="notice" role="status">{message}</div>}
      <button className="primary" disabled={busy}>{busy?'Please wait…':mode==='register'?'Create account':mode==='login'?'Sign in':mode==='forgot'?'Send reset link':mode==='verify'?'Verify email':'Update password'}</button>
      <p className="switch">{mode==='register'||mode==='forgot'?'Already have an account?':mode==='login'?"Don't have an account?":'Return to sign in'} <button type="button" onClick={()=>{setMode(mode==='login'?'register':'login');setError('');setMessage('')}}>{mode==='login'?'Create account':'Sign in'}</button></p>
      {mode==='login' && <p className="switch"><button type="button" onClick={()=>{setMode('forgot');setError('');setMessage('')}}>Forgot password?</button></p>}
      <small className="security"><ShieldCheck size={14}/> Passwords are hashed. Sessions use HTTP-only cookies and CSRF protection.</small>
    </motion.form></section>
  </main>;
}
// A table QR code opens /t/<restaurantId>/<table>: the customer ordering page, with no login.
const customerRoute = /^\/t\/([a-f0-9]{24})\/(\d{1,3})\/?$/;
export default function App() {
  const m = window.location.pathname.match(customerRoute);
  return m ? <CustomerOrder restaurantId={m[1]!} table={Number(m[2])}/> : <Dashboard/>;
}
