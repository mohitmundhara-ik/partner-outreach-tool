export const COOKIE = 'ik_auth';
export const SESSION_COOKIE = 'ik_session';
export const SESSION_DAYS = 7;

// Which sign-in the app uses. Google sign-in wins when a client ID is set; the old shared
// password is only a fallback. With neither, the app is open only when it has no live backend
// (demo mode with fictional rows); with a live backend it stays locked.
export function authMode() {
  if (process.env.GOOGLE_CLIENT_ID) return 'google';
  if (process.env.APP_PASSWORD) return 'password';
  return process.env.APPS_SCRIPT_URL ? 'locked' : 'open';
}

export function allowedDomain() {
  return (process.env.ALLOWED_DOMAIN || 'interviewkickstart.com').toLowerCase();
}

export async function tokenFor(password) {
  const data = new TextEncoder().encode('ik-outreach:' + password);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function secret() {
  const s = process.env.SESSION_SECRET || '';
  if (!s) throw new Error('SESSION_SECRET is not set');
  return s;
}

const b64u = {
  enc: (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (str) => Uint8Array.from(atob(str.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)),
};

async function hmac(text) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u.enc(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))));
}

// Signed cookie value: base64url(JSON {email, exp}) + "." + HMAC.
export async function makeSession(email) {
  const body = b64u.enc(new TextEncoder().encode(JSON.stringify({ email, exp: Date.now() + SESSION_DAYS * 864e5 })));
  return body + '.' + (await hmac(body));
}

export async function readSession(value) {
  if (!value || !value.includes('.')) return null;
  const [body, sig] = value.split('.');
  let expected;
  try { expected = await hmac(body); } catch { return null; }
  if (sig.length !== expected.length) return null;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  if (diff) return null;
  try {
    const s = JSON.parse(new TextDecoder().decode(b64u.dec(body)));
    if (!s.email || !(s.exp > Date.now())) return null;
    if (!s.email.toLowerCase().endsWith('@' + allowedDomain())) return null;
    return s;
  } catch { return null; }
}
