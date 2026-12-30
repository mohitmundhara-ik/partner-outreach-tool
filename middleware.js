import { NextResponse } from 'next/server';
import { COOKIE, SESSION_COOKIE, authMode, readSession, tokenFor } from './lib/auth';

const PUBLIC = new Set(['/login', '/api/login', '/api/auth/google', '/api/logout', '/api/health']);

export async function middleware(req) {
  const mode = authMode();
  if (mode === 'open') return NextResponse.next(); // demo mode only: no live backend
  const { pathname } = req.nextUrl;
  if (PUBLIC.has(pathname)) return NextResponse.next();
  let ok = false;
  if (mode === 'google') ok = !!(await readSession(req.cookies.get(SESSION_COOKIE)?.value));
  else if (mode === 'password') ok = req.cookies.get(COOKIE)?.value === (await tokenFor(process.env.APP_PASSWORD));
  if (ok) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Please sign in' }, { status: 401 });
  return NextResponse.redirect(new URL('/login', req.url));
}

export const config = { matcher: ['/((?!_next/|favicon|icon).*)'] };
