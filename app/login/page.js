'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import Icon from '../Icon';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const supabase = createClient();
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (!error) {
        router.replace('/invoices');
        return; // stay busy until the next page shows
      }
      setMsg({ type: 'error', text: error.message });
    } else {
      const { error } = await supabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) setMsg({ type: 'error', text: error.message });
      else setMsg({ type: 'ok', text: 'Check your email to confirm, then log in.' });
    }
    setBusy(false);
  }

  return (
    <div className="auth-wrap">
      <form className="card auth-card stack" onSubmit={submit}>
        <div>
          <div className="auth-brand">
            <div className="brand-mark"><Icon name="inbox" size={17} /></div>
            <span className="brand-name">Bookkeeping Inbox</span>
          </div>
          <h1 style={{ marginTop: 18 }}>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
          <p className="muted" style={{ marginTop: 4 }}>{mode === 'login' ? 'Log in to continue.' : 'Takes less than a minute.'}</p>
        </div>
        {msg && <div className={`notice ${msg.type === 'error' ? 'error' : ''}`}>{msg.text}</div>}
        <label>
          Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          Password
          <input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <button className="btn block" disabled={busy}>
          {busy && <span className="spinner" />}
          {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}
        </button>
        <button
          type="button"
          className="btn ghost block"
          onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}
        >
          {mode === 'login' ? 'New here? Create account' : 'Have an account? Log in'}
        </button>
        <p className="muted small-text" style={{ textAlign: 'center' }}>
          {mode === 'signup' && 'By signing up you accept our '}
          <Link href="/terms">{mode === 'signup' ? 'licence agreement' : 'Licence agreement'}</Link>
          {mode === 'signup' ? ' and ' : ' · '}
          <Link href="/privacy">{mode === 'signup' ? 'privacy policy' : 'Privacy policy'}</Link>
        </p>
      </form>
    </div>
  );
}
