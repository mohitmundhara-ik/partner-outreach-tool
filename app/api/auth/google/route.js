import { NextResponse } from 'next/server';
import { SESSION_COOKIE, SESSION_DAYS, allowedDomain, makeSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// Takes the ID token from "Sign in with Google", checks it with Google, and lets in only
// verified accounts on the company domain.
export async function POST(req) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return NextResponse.json({ error: 'Google sign-in is not set up' }, { status: 400 });
  const { credential } = await req.json().catch(() => ({}));
  if (!credential || typeof credential !== 'string') return NextResponse.json({ error: 'No Google sign-in received' }, { status: 400 });

  const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential), { cache: 'no-store' });
  if (!r.ok) return NextResponse.json({ error: 'Google could not verify this sign-in' }, { status: 401 });
  const t = await r.json();
  const domain = allowedDomain();
  const email = String(t.email || '').toLowerCase();
  const valid =
    t.aud === clientId &&
    ['accounts.google.com', 'https://accounts.google.com'].includes(t.iss) &&
    String(t.email_verified) === 'true' &&
    Number(t.exp) * 1000 > Date.now() &&
    String(t.hd || '').toLowerCase() === domain &&
    email.endsWith('@' + domain);
  if (!valid) return NextResponse.json({ error: 'Only @' + domain + ' accounts can open Handshake' }, { status: 403 });

  const res = NextResponse.json({ ok: true, email });
  res.cookies.set(SESSION_COOKIE, await makeSession(email), { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: SESSION_DAYS * 86400 });
  return res;
}
