'use client';
import { useEffect, useRef, useState } from 'react';
import { Mark } from '../ui/common';

export default function LoginForm({ mode, clientId, domain }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const btn = useRef(null);

  useEffect(() => {
    if (mode !== 'google') return;
    const start = () => {
      window.google.accounts.id.initialize({
        client_id: clientId,
        hd: domain,
        ux_mode: 'popup',
        callback: async ({ credential }) => {
          setErr('');
          const r = await fetch('/api/auth/google', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential }) });
          if (r.ok) window.location.href = '/';
          else setErr((await r.json().catch(() => ({}))).error || 'Sign-in failed');
        },
      });
      window.google.accounts.id.renderButton(btn.current, { theme: 'outline', size: 'large', text: 'signin_with', width: 300 });
    };
    if (window.google?.accounts?.id) return start();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = start;
    s.onerror = () => setErr('Could not load Google sign-in. Check your connection and reload.');
    document.head.appendChild(s);
  }, [mode, clientId, domain]);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: pw }) });
    if (r.ok) window.location.href = '/';
    else setErr('Wrong password');
  }

  return (
    <main className="login">
      <form onSubmit={submit} className="card">
        <div className="logo"><Mark /></div><h1>Handshake</h1><p className="muted small">by IK Team</p>
        {mode === 'google' && <>
          <p className="small">Sign in with your @{domain} Google account.</p>
          <div ref={btn} className="gsi" />
        </>}
        {mode === 'password' && <>
          <input type="password" placeholder="Password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
          <button className="btn primary" type="submit">Open</button>
        </>}
        {mode === 'locked' && <p className="small">Sign-in is not set up yet. Ask the project head.</p>}
        {err && <p className="error">{err}</p>}
      </form>
    </main>
  );
}
