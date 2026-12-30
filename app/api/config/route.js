import { NextResponse } from 'next/server';
import { SESSION_COOKIE, authMode, readSession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// Behind sign-in (middleware). Tells the page whether to talk to the Google Sheet
// backend from the browser (needed when the Apps Script only allows your company's accounts),
// and who is signed in.
export async function GET(req) {
  const url = process.env.APPS_SCRIPT_URL || '';
  const browser = process.env.APPS_SCRIPT_MODE === 'browser' || (process.env.APPS_SCRIPT_MODE !== 'server' && url.includes('/a/macros/'));
  const sheetUrl = process.env.SHEET_URL || '';
  const mode = authMode();
  const user = mode === 'google' ? (await readSession(req.cookies.get(SESSION_COOKIE)?.value))?.email || '' : '';
  const base = { sheetUrl, user, canSignOut: mode === 'google' || mode === 'password' };
  if (!url || !browser) return NextResponse.json({ ...base, browser: false });
  return NextResponse.json({ ...base, browser: true, url, token: process.env.APPS_SCRIPT_TOKEN || '' });
}
