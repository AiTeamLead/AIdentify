// MAIL-5: the two public doors of SES email (sending itself is in lib/mailer.js).
//   /p/u/<token>      unsubscribe. The token is encrypted: which business, which address. GET asks, POST does it (mail scanners open links).
//   /api/ses/events   Amazon SNS posts delivery / bounce / complaint events. Only messages signed by Amazon for SES_SNS_TOPIC_ARN count.
// Which business an event belongs to comes from our own as_sesmsg:<id> row, never from the event.
import crypto from 'node:crypto';
import { reach } from './tenancy.js';
import { toHash, SES_MSG_KEY } from './mailer.js';
import { noTrailingSlash } from './text.js';

const env = (k) => String(process.env[k] || '').trim();
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const keyOf = async (secret) => crypto.createHash('sha256').update(String(await secret()) + ':unsubscribe').digest();

export async function unsubscribeUrl(secret, email, to) {
  const base = noTrailingSlash(env('APP_URL'));
  if (!base) return '';
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', await keyOf(secret), iv);
  const enc = Buffer.concat([c.update(JSON.stringify([email, to]), 'utf8'), c.final()]);
  return base + '/p/u/' + Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url');
}
async function openToken(secret, token) {
  try {
    const b = Buffer.from(token, 'base64url'), d = crypto.createDecipheriv('aes-256-gcm', await keyOf(secret), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'));
  } catch { return null; }
}
const page = (inner) => ({ __html: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Unsubscribe</title><body style="font:16px system-ui;max-width:420px;margin:48px auto;padding:0 20px;color:#222">${inner}</body>` });

export async function unsubscribeRoute({ method, pathname, st, secret }) {
  const t = await openToken(secret, pathname.slice('/p/u/'.length));
  if (!t) return page('<h1>This link is not valid</h1><p>Reply to the email and ask to be removed.</p>');
  const [email, to] = t;
  if (method !== 'POST') return page(`<h1>Unsubscribe?</h1><p>${esc(to)} will get no more emails from this business.</p><form method="post"><button style="font:inherit;padding:10px 18px">Unsubscribe</button></form>`);
  const { addOptOut } = await import('./outreach.js');
  await addOptOut(await reach(st, email, 'unsubscribe'), email, to);
  return page(`<h1>Done</h1><p>${esc(to)} is unsubscribed.</p>`);
}

// ---------- Amazon SNS ----------
const SNS_HOST = /^sns\.[a-z0-9-]+\.amazonaws\.com(\.cn)?$/;
const amazonUrl = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && SNS_HOST.test(x.hostname) && !x.port ? x : null; } catch { return null; } };
export const snsStringToSign = (m) => (m.Type === 'Notification' ? ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type'] : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'])
  .filter((k) => m[k] !== undefined).map((k) => k + '\n' + m[k] + '\n').join('');
const certs = new Map();
async function fetchCert(url) {
  if (!certs.has(url)) { const r = await fetch(url, { signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error('certificate not available'); certs.set(url, await r.text()); }
  return certs.get(url);
}
const refuse = (message) => Object.assign(new Error(message), { status: 403, code: 'bad_sns' });

export async function sesEvents({ st, body, cert = fetchCert, get = fetch }) {
  let m; try { m = typeof body === 'string' ? JSON.parse(body) : body; } catch { m = null; }
  if (!m || !env('SES_SNS_TOPIC_ARN') || m.TopicArn !== env('SES_SNS_TOPIC_ARN')) throw refuse('Not the expected topic.');
  const u = amazonUrl(m.SigningCertURL);
  if (!u || !u.pathname.endsWith('.pem')) throw refuse('Untrusted certificate address.');
  const ok = crypto.createVerify(m.SignatureVersion === '2' ? 'RSA-SHA256' : 'RSA-SHA1').update(snsStringToSign(m), 'utf8').verify(await cert(u.href), String(m.Signature || ''), 'base64');
  if (!ok) throw refuse('Bad signature.');
  if (m.Type === 'SubscriptionConfirmation') {
    if (!amazonUrl(m.SubscribeURL)) throw refuse('Untrusted confirmation address.');
    await get(m.SubscribeURL, { signal: AbortSignal.timeout(10000) });
    return { ok: true, confirmed: true };
  }
  let ev; try { ev = JSON.parse(m.Message); } catch { return { ok: true, ignored: true }; }
  const type = ev.eventType || ev.notificationType, id = ev.mail && ev.mail.messageId;
  if (!id || !['Delivery', 'Bounce', 'Complaint'].includes(type)) return { ok: true, ignored: true };
  let ix = null; try { ix = JSON.parse((await st.get(SES_MSG_KEY(id)))?.v || 'null'); } catch { /* unknown */ }
  if (!ix) return { ok: true, ignored: true };
  const s = await reach(st, ix.email, 'ses event');
  const { applyBounces, addOptOut, applyDelivery } = await import('./outreach.js');
  const mine = (list) => (list || []).map((r) => String(r.emailAddress || '').trim().toLowerCase()).filter((a) => toHash(a) === ix.h);
  if (type === 'Delivery') await applyDelivery(s, ix.email, id);
  // a temporary ("Transient") bounce is not a dead address
  if (type === 'Bounce' && ev.bounce && ev.bounce.bounceType === 'Permanent') await applyBounces(s, ix.email, mine(ev.bounce.bouncedRecipients).map((email) => ({ email, reason: 'Bounced: the address does not accept mail' })));
  if (type === 'Complaint') for (const a of mine(ev.complaint && ev.complaint.complainedRecipients)) await addOptOut(s, ix.email, a);
  return { ok: true };
}
