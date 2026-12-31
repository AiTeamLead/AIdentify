// MAIL-6: the owner's own From address through SES. The app emails a code to the address (proof that THIS account
// controls it: SES identities are shared by every business, so SES's own check is not enough), then registers it with
// SES (v2 API). Optional domain DKIM records improve delivery and are required when the domain's DMARC is strict.
// Free addresses (gmail, yahoo...) cannot be sent as: their mail keeps the server's address, with replies to them.
// One row per account, as_sender:<account>.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { s3Sign } from './media.js';
import { isFreeMail } from './mail-presets.js';
import { isEmail } from './text.js';

const env = (k, d = '') => (process.env[k] ?? d).toString().trim();
const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
export const senderKey = (email) => 'as_sender:' + email;
export const dnsApi = { resolveTxt: (name) => dns.resolveTxt(name) }; // tests replace it
const CODE_MS = 15 * 60e3, CODES_PER_HOUR = 5, TRIES = 5;
const bad = (message, code = 'bad_sender') => Object.assign(new Error(message), { bad: true, code });
const domainOf = (a) => String(a).split('@')[1] || '';
const read = async (st, email) => parse((await st.get(senderKey(email)))?.v, null) || {};
const write = (st, email, row) => st.put(senderKey(email), JSON.stringify(row), Date.now());
const hash = (email, address, code) => crypto.createHash('sha256').update([email, address, code].join('\n')).digest('hex');

// ---------- SES v2 API ----------
const region = () => env('SES_REGION') || (/^email-smtp\.([a-z0-9-]+)\.amazonaws\.com$/i.exec(env('SES_SMTP_HOST')) || [])[1] || '';
export const sesApiReady = () => Boolean(env('SES_ACCESS_KEY_ID') && env('SES_SECRET_ACCESS_KEY') && region());
async function ses(method, path, body) {
  if (!sesApiReady()) throw bad('Sending from your own address is not set up on this server yet. Ask whoever runs the app.', 'sender_setup');
  const r0 = region(), c = { key: env('SES_ACCESS_KEY_ID'), secret: env('SES_SECRET_ACCESS_KEY'), region: r0, host: `email.${r0}.amazonaws.com` };
  const text = body ? JSON.stringify(body) : '';
  const signed = s3Sign(c, method, 'v2/email/identities' + path, { service: 'ses', body: text, headers: body ? { 'content-type': 'application/json' } : {} });
  const url = env('SES_API_URL') ? env('SES_API_URL') + new URL(signed.url).pathname : signed.url; // tests: a local stub
  const r = await fetch(url, { method, headers: signed.headers, ...(body ? { body: text } : {}), signal: AbortSignal.timeout(15000) });
  const d = await r.json().catch(() => ({}));
  if (r.ok) return d;
  const type = String(r.headers.get('x-amzn-errortype') || d.__type || '').split(/[:#]/).filter(Boolean)[0] || '';
  throw Object.assign(new Error('SES ' + r.status + ' ' + type + ': ' + String(d.message || d.Message || '').slice(0, 200)), { type });
}
const identity = (id) => ses('GET', '/' + id).catch((e) => { if (e.type === 'NotFoundException') return null; throw e; });
async function ensureIdentity(id, { resend = false } = {}) {
  const cur = await identity(id);
  if (cur && (cur.VerifiedForSendingStatus || !resend)) return cur;
  if (cur) await ses('DELETE', '/' + id); // SES only sends its confirmation link again for a new identity
  await ses('POST', '', { EmailIdentity: id }).catch((e) => { if (e.type !== 'AlreadyExistsException') throw e; });
  return identity(id);
}

// does the domain tell receivers to spam or reject mail it did not sign?
export async function strictDmarc(domain) {
  const parts = String(domain).split('.');
  for (const name of parts.length > 2 ? [domain, parts.slice(-2).join('.')] : [domain]) {
    let rows = [];
    try { rows = await dnsApi.resolveTxt('_dmarc.' + name); }
    catch (e) { if (!['ENOTFOUND', 'ENODATA'].includes(e.code)) throw bad('Could not read the mail settings of ' + domain + '. Try again in a minute.'); }
    const rec = rows.map((r) => r.join('')).find((t) => /^v=DMARC1/i.test(t));
    if (rec) return /;\s*(p|sp)\s*=\s*(quarantine|reject)/i.test(rec);
  }
  return false;
}
const records = (domain, tokens) => (tokens || []).map((t) => ({ type: 'CNAME', name: `${t}._domainkey.${domain}`, value: `${t}.dkim.amazonses.com` }));
const view = (row) => ({ address: row.address || '', stage: !row.address ? 'none' : !row.proven ? 'code' : row.ready ? 'ready' : row.needsDns ? 'dns' : 'link', domainVerified: Boolean(row.domainOk), records: records(domainOf(row.address || ''), row.tokens) });

// asks SES where things stand and remembers it, so sending never waits on AWS
async function refresh(row) {
  const domain = domainOf(row.address);
  const [one, dom] = [await identity(row.address), await identity(domain)];
  row.domainOk = Boolean(dom && dom.VerifiedForSendingStatus);
  if (dom) row.tokens = (dom.DkimAttributes || {}).Tokens || row.tokens;
  row.needsDns = !row.domainOk && await strictDmarc(domain);
  row.ready = row.domainOk || (Boolean(one && one.VerifiedForSendingStatus) && !row.needsDns);
  if (row.needsDns && !row.tokens) row.tokens = ((await ensureIdentity(domain)).DkimAttributes || {}).Tokens || [];
  return row;
}

export async function startSender(st, email, address) {
  address = String(address || '').trim().toLowerCase();
  if (!isEmail(address) || /[/?#%]/.test(address)) throw bad('Enter a valid email address.');
  if (isFreeMail(address)) throw bad('Mail cannot be sent as a free address such as Gmail or Yahoo. Your emails go out from our address with your business name, and replies come to you.', 'free_mail');
  if (!sesApiReady()) throw bad('Sending from your own address is not set up on this server yet. Ask whoever runs the app.', 'sender_setup');
  const row = await read(st, email), now = Date.now(), sent = (row.sent || []).filter((t) => now - t < 3600e3);
  if (sent.length >= CODES_PER_HOUR) throw bad('Too many codes were sent. Try again in an hour.', 'too_many');
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  const { sendSystemEmail } = await import('./mailer.js');
  await sendSystemEmail({ to: address, subject: 'Your code to send email as ' + address, body: `Your code is ${code}. It works for 15 minutes.\n\nType it in the app to send your business email from ${address}. If you did not ask for this, ignore this email.` });
  // the address in use stays in use until the new one is proven
  await write(st, email, { ...row, sent: [...sent, now], pending: { address, h: hash(email, address, code), exp: now + CODE_MS, tries: 0 } });
  return { address, stage: 'code', records: [] };
}
export async function verifySender(st, email, code) {
  const row = await read(st, email), p = row.pending;
  if (!p || p.exp < Date.now()) throw bad('That code has expired. Send a new one.', 'code_expired');
  if (p.tries >= TRIES) throw bad('Too many wrong codes. Send a new one.', 'too_many');
  if (hash(email, p.address, String(code || '').replace(/\D/g, '')) !== p.h) { p.tries++; await write(st, email, row); throw bad('That code is not right. Check the email and try again.', 'bad_code'); }
  await ensureIdentity(p.address, { resend: true }); // AWS emails its own confirmation link
  const next = await refresh({ address: p.address, proven: true, sent: row.sent });
  await write(st, email, next);
  return view(next);
}
export async function senderStatus(st, email) {
  const row = await read(st, email);
  if (row.pending && row.pending.exp > Date.now()) return { address: row.pending.address, stage: 'code', records: [] };
  if (row.proven && !row.ready && sesApiReady()) await write(st, email, await refresh(row));
  return view(row);
}
// shows the DNS records, and checks them again
export async function senderDomain(st, email) {
  const row = await read(st, email);
  if (!row.proven) throw bad('Confirm your email address first.');
  row.tokens = ((await ensureIdentity(domainOf(row.address))).DkimAttributes || {}).Tokens || [];
  await write(st, email, await refresh(row));
  return view(row);
}
export async function removeSender(st, email) {
  await write(st, email, { sent: (await read(st, email)).sent });
  return view({});
}

// Which From this account may use now -> { from: '' (the server's address) or the owner's, replyTo }; throws why not.
export async function resolveSender(st, email) {
  const row = await read(st, email);
  const c = parse((await st.get('as_clinic:' + email))?.v, null) || {}, contact = String((c.profile || {}).contactEmail || '').trim().toLowerCase();
  const reply = isEmail(contact) ? contact : '';
  if (row.proven && row.ready) return { from: row.address, replyTo: reply || row.address };
  const mine = row.address || reply || email;
  if (!row.proven && isFreeMail(mine)) return { from: '', replyTo: mine };
  const why = row.needsDns ? `Add the DNS records for ${domainOf(row.address)} (Settings, Your sending email), then try again.`
    : row.proven ? `Open the confirmation link Amazon sent to ${row.address}, then check again in Settings, Your sending email.`
      : `Confirm ${mine} in Settings, Your sending email, before sending from it.`;
  throw Object.assign(new Error(why), { code: 'sender_needed' });
}

export async function senderRoutes({ method, pathname, json, st, email, HttpError }) {
  const sub = pathname.slice('/api/sender'.length).replace(/^\//, ''), body = () => json() || {};
  const run = { 'GET ': () => senderStatus(st, email), 'POST start': () => startSender(st, email, body().address), 'POST verify': () => verifySender(st, email, body().code),
    'POST domain': () => senderDomain(st, email), 'POST remove': () => removeSender(st, email) }[method + ' ' + sub];
  if (!run) return undefined;
  try { return await run(); }
  catch (e) {
    if (e.bad) throw new HttpError(e.code === 'too_many' ? 429 : 400, e.code, e.message);
    console.error('Sender:', e.message);
    throw new HttpError(502, 'sender_failed', 'The email service did not answer. Try again in a minute.');
  }
}
