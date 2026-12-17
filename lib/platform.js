// PLT-1: /api/platform/* for the Platform Super Admin (read-only for now: sign-in, tenants, audit).
// Separate from tenant roles: its own token (signed with a key derived from SESSION_SECRET, so a tenant token is never valid here and a
// platform token is never valid on a tenant route), its own database login (DATABASE_PLATFORM_URL, rights only to the plat_* functions in
// lib/platform-sql.js) and no tenant scope. Every request re-checks in the database that the actor is still an active platform admin,
// so deactivating one takes effect on their next request. Needs PostgreSQL: with no DATABASE_PLATFORM_URL every route answers 501.
import crypto from 'node:crypto';
import { connect, platformCaller } from './db.js';

const env = (k) => String(process.env[k] ?? '').trim();
const TTL_MS = 30 * 60e3;
const NO_HASH = 'scrypt$00$' + '00'.repeat(32); // checked for an unknown email too, so a wrong email costs the same time as a wrong password

let pooled = null; // shortcut: one shared connection per process; add a pool if the dashboard ever needs concurrency
const defaultQ = async () => {
  const url = env('DATABASE_PLATFORM_URL');
  if (!url) return null;
  return (pooled ||= connect(url).then((c) => c.q, (e) => { pooled = null; throw e; }));
};

const hmac = async (secret, body) => crypto.createHmac('sha256', crypto.createHmac('sha256', await secret()).update('platform-admin-token-v1').digest()).update(body).digest('base64url');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

export async function signPlatformToken(secret, email, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ t: 'pa', e: email, x: now + TTL_MS })).toString('base64url');
  return body + '.' + await hmac(secret, body);
}
async function readPlatformToken(secret, headers, HttpError, now = Date.now()) {
  const h = headers.authorization || headers.Authorization || '';
  const [body, sig] = (h.startsWith('Bearer ') ? h.slice(7) : '').split('.');
  if (!body || !sig || !same(sig, await hmac(secret, body))) throw new HttpError(401, 'signed_out');
  let p; try { p = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { throw new HttpError(401, 'signed_out'); }
  if (p.t !== 'pa' || !p.e || !(p.x > now)) throw new HttpError(401, 'expired');
  return String(p.e);
}

export async function platformRoutes({ method, pathname, query, headers, ip, json, secret, HttpError, checkPassword, throttle, noteAttempt, getQ }) {
  const q = await (getQ ? getQ() : defaultQ());
  if (!q) throw new HttpError(501, 'platform_unavailable', 'The Platform Super Admin needs PostgreSQL and DATABASE_PLATFORM_URL (run npm run db:setup).');
  const call = platformCaller(q), req = crypto.randomUUID();
  // database refusals → HTTP: 42501 not an active platform admin, P0002 not found, 22023 bad input
  const db = async (fn) => {
    try { return await fn(); }
    catch (e) {
      const m = { '42501': [403, 'not_platform_admin', 'This account is not an active platform admin.'], P0002: [404, 'not_found', 'No such account.'], '22023': [400, 'bad_request', 'A required value is missing.'] }[e && e.code];
      if (m) throw new HttpError(...m);
      throw e;
    }
  };
  const sub = pathname.slice('/api/platform'.length), get = method === 'GET';
  const audit = (actor, action) => call('plat_audit_add', actor, ip, action, '', '', null, null, '', req).catch(() => {}); // a failed audit line must not hide the login result

  if (sub === '/login' && method === 'POST') {
    const b = json(), email = String(b.email || '').trim().toLowerCase();
    throttle('platform:' + ip, 30); throttle('platform:' + email, 10);
    const info = await db(() => call('plat_login_info', email));
    if (!checkPassword(String(b.password || ''), info ? info.hash : NO_HASH) || !info) {
      noteAttempt('platform:' + ip); noteAttempt('platform:' + email);
      if (info) await audit(email, 'platform_login_failed');
      throw new HttpError(401, 'bad_login', 'Your email or password is incorrect.');
    }
    await audit(email, 'platform_login');
    return { token: await signPlatformToken(secret, email), email, name: info.name };
  }

  const actor = await readPlatformToken(secret, headers, HttpError);
  const me = await db(() => call('plat_me', actor));
  const num = (k, d) => { const n = Number(query.get(k)); return Number.isFinite(n) && n >= 0 && query.get(k) !== null ? Math.floor(n) : d; };
  if (sub === '/me' && get) return { admin: me };
  if (sub === '/tenants' && get) return db(() => call('plat_list_tenants', actor, query.get('q') || '', num('limit', 50), num('offset', 0)));
  if (sub.startsWith('/tenants/') && get) return db(() => call('plat_tenant_detail', actor, ip, decodeURIComponent(sub.slice('/tenants/'.length)), req));
  if (sub === '/audit' && get) {
    const before = /^\d+$/.test(query.get('before') || '') ? query.get('before') : null;
    return { rows: await db(() => call('plat_audit_read', actor, num('limit', 50), before, query.get('actor') || '', query.get('tenant') || '', query.get('action') || '')) };
  }
  throw new HttpError(404, 'not_found', 'Unknown platform route.');
}
