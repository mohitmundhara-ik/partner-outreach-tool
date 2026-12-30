import { NextResponse } from 'next/server';
import { COOKIE, authMode, tokenFor } from '@/lib/auth';

// Old shared-password sign-in. Only works while Google sign-in is not set up.
export async function POST(req) {
  if (authMode() !== 'password') return NextResponse.json({ error: 'Password sign-in is off' }, { status: 401 });
  const { password } = await req.json().catch(() => ({}));
  const pw = process.env.APP_PASSWORD;
  if (password !== pw) return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, await tokenFor(pw), { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 24 * 30 });
  return res;
}
