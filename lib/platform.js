// PLT-1/3: /api/platform/* for the Platform Super Admin: sign-in, tenants, audit and (PLT-3) credits: read the wallet and ledger, grant, adjust, reset, set the allowance; (PLT-4) suspend / reactivate a workspace or one login; (PLT-2.1) assign a plan; (PLT-4.1) create a tenant, add and remove a team login.
// Every change needs the admin's password again, a reason and a request key (the same key twice changes nothing twice).
// Separate from tenant roles: its own token (signed with a key derived from SESSION_SECRET, so a tenant token is never valid here and a
// platform token is never valid on a tenant route), its own database login (DATABASE_PLATFORM_URL, rights only to the plat_* functions in
// lib/platform-sql.js) and no tenant scope. Every request re-checks in the database that the actor is still an active platform admin,
// so deactivating one takes effect on their next request. Needs PostgreSQL: with no DATABASE_PLATFORM_URL every route answers 501.
import crypto from 'node:crypto';
import { connect, platformCaller } from './db.js';
import { monthOf, isComplimentary, COMPLIMENTARY_PLAN } from './credits.js';
import { SAAS_PLANS, planById, entitlements } from './pricing.js';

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

export async function platformRoutes({ method, pathname, query, headers, ip, json, secret, HttpError, checkPassword, hashPassword, throttle, noteAttempt, getQ }) {
  const q = await (getQ ? getQ() : defaultQ());
  if (!q) throw new HttpError(501, 'platform_unavailable', 'The Platform Super Admin needs PostgreSQL and DATABASE_PLATFORM_URL (run npm run db:setup).');
  const call = platformCaller(q), req = crypto.randomUUID();
  // database refusals → HTTP: 42501 not an active platform admin, P0002 not found, 22023 bad input
  const db = async (fn) => {
    try { return await fn(); }
    catch (e) {
      const m = { '42501': [403, 'not_platform_admin', 'This account is not an active platform admin.'], P0002: [404, 'not_found', 'No such account.'], '22023': [400, 'bad_request', String(e.message || '').replace(/^platform: /, '') || 'A required value is missing.'], '23505': [409, 'exists', 'That email already has a login.'], PT402: [402, 'seat_limit', String(e.message || '').replace(/^platform: /, '')] }[e && e.code];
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
  if (sub === '/plans' && get) return { plans: SAAS_PLANS.map((p) => ({ id: p.id, name: p.name })) }; // one plan list: lib/pricing.js
  // every change asks for the admin's password again (and is throttled), then needs a reason in the database function
  const reauth = async (b) => {
    throttle('platform:' + actor, 10);
    const info = await db(() => call('plat_login_info', actor));
    if (!info || !checkPassword(String(b.password || ''), info.hash)) { noteAttempt('platform:' + actor); throw new HttpError(403, 'reauth', 'Enter your password to confirm this change.'); }
  };
  const planOf = (v, dflt = '') => { const p = planById(String(v || dflt).trim().toLowerCase()); if (!p) throw new HttpError(400, 'bad_plan', 'Pick one of: ' + SAAS_PLANS.map((x) => x.id).join(', ') + '.'); return p.id; };
  const temp = () => crypto.randomBytes(9).toString('base64url'); // 12 characters, shown to the admin once; the person changes it after signing in
  if (sub === '/tenants' && method === 'POST') { // a new main account with a plan; the temporary password is returned once
    const b = json(); await reauth(b);
    const pw = temp(), r = await db(() => call('plat_tenant_create', actor, ip, String(b.email || ''), String(b.name || ''), hashPassword(pw), planOf(b.plan, 'free'), monthOf(), String(b.reason || ''), String(b.idempotency_key || ''), req));
    return r.replayed ? r : { ...r, temp: pw };
  }
  if (sub === '/tenants' && get) return db(() => call('plat_list_tenants', actor, query.get('q') || '', num('limit', 50), num('offset', 0)));
  const m = sub.match(/^\/tenants\/([^/]+)(?:\/(.+))?$/);
  if (m) {
    let tenant; try { tenant = decodeURIComponent(m[1]); } catch { throw new HttpError(400, 'bad_request', 'That account address is not valid.'); }
    if (get && !m[2]) return db(() => call('plat_tenant_detail', actor, ip, tenant, req));
    if (get && m[2] === 'credits') return db(() => call('plat_credit_ledger', actor, tenant, num('limit', 50), /^\d+$/.test(query.get('before') || '') ? query.get('before') : null));
    const act = method === 'POST' && (m[2] || '').match(/^credits\/(grant|adjust|reset|allocation)$/), sus = method === 'POST' && (m[2] || '').match(/^(suspend|reactivate)$/), pln = method === 'POST' && m[2] === 'plan';
    const usr = method === 'POST' && m[2] === 'users', rem = method === 'POST' && m[2] === 'users/remove';
    if (act || sus || pln || usr || rem) {
      const b = json(); await reauth(b);
      if (pln) return db(() => call('plat_set_plan', actor, ip, tenant, planOf(b.plan), monthOf(), String(b.reason || ''), String(b.idempotency_key || ''), req)); // an old id (premium, agency) is stored under its current one
      if (rem) return db(() => call('plat_user_remove', actor, ip, tenant, String(b.user || ''), String(b.reason || ''), req));
      if (usr) { // a team login on the owner's workspace; the seat limit comes from the plan (lib/pricing.js) and is checked in the database under a lock
        const w = (await db(() => call('plat_credit_ledger', actor, tenant, 1, null))).wallet;
        const seats = entitlements(isComplimentary(tenant) ? COMPLIMENTARY_PLAN : w && w.plan).seats, pw = temp();
        const r = await db(() => call('plat_user_add', actor, ip, tenant, String(b.email || ''), String(b.name || ''), String(b.role || 'member'), hashPassword(pw), seats > 0 ? seats : null, String(b.reason || ''), req));
        return { ...r, seats: seats > 0 ? seats : null, temp: pw };
      }
      if (sus) return db(() => call('plat_set_suspended', actor, ip, tenant, String(b.user || ''), sus[1] === 'suspend', String(b.reason || ''), req));
      const kind = act[1], amount = kind === 'reset' || b.amount === undefined || b.amount === null || b.amount === '' ? null : Number(b.amount);
      if (amount !== null && !Number.isFinite(amount)) throw new HttpError(400, 'bad_request', 'The amount must be a number.');
      return db(() => call('plat_credit_post', actor, ip, tenant, kind, amount, monthOf(), String(b.reason || ''), String(b.idempotency_key || ''), req));
    }
  }
  if (sub === '/audit' && get) {
    const before = /^\d+$/.test(query.get('before') || '') ? query.get('before') : null;
    return { rows: await db(() => call('plat_audit_read', actor, num('limit', 50), before, query.get('actor') || '', query.get('tenant') || '', query.get('action') || '')) };
  }
  throw new HttpError(404, 'not_found', 'Unknown platform route.');
}
