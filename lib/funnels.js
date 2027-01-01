// FUN-1: funnels. A funnel is one hosted page with a form that puts the person who fills it in into the CRM.
// Four kinds: a free offer, a visit booking, a short quiz and an event sign-up. Public page /f/<code>; the owner
// shares it as a link or QR code, or embeds it in their own website with /funnel.js (lib/funnel-embed-client.js).
//
//   • The owner (or Chief) only supplies words, a picture from their own uploads and one of five colours. The page is
//     a fixed template, every value is escaped, and its Content-Security-Policy runs only the one script below.
//   • Only a published funnel is public. The account always comes from the code's routing row, never from the request.
//   • Rows: as_fnl:<email> (the funnels), as_fnls:<email> (counts), as_fnlc:<code> and as_fnlh:<host> (→ owner).
//   • Nothing is sent to a lead here. Follow-up emails are an ordinary workflow, so each one waits for approval.
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import { reach } from './tenancy.js';
import { isEmail } from './text.js';

const parse = (v, d) => { try { return v == null ? d : (JSON.parse(v) ?? d); } catch { return d; } };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const one = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const list = (v, n, len) => (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((x) => one(x, len)).filter(Boolean).slice(0, n);
const uid = () => crypto.randomBytes(5).toString('hex');

export const TYPES = { offer: 'Free offer', visit: 'Book a visit', quiz: 'Quick quiz', event: 'Event or offer' };
export const COLORS = { orange: '#C2540A', blue: '#1D4ED8', green: '#15803D', plum: '#7E22CE', slate: '#334155' };
const MAX_FUNNELS = 30, MIN_TO_COMPARE = 100;

const KEY = (email) => 'as_fnl:' + email;
const STATS = (email) => 'as_fnls:' + email;
const CODE = (code) => 'as_fnlc:' + code;
const HOST = (host) => 'as_fnlh:' + host;

const drop = async (st, keys) => { if (st.delMany) await st.delMany(keys); else for (const k of keys) { if (st.del) await st.del(k); else await st.put(k, null, Date.now()); } };
const readAll = async (st, email) => parse((await st.get(KEY(email)))?.v, null) || { items: [], domain: null };
async function change(st, email, fn) {
  const { withDataLock } = await import('./backend.js');
  return withDataLock('fnl:' + email, async () => {
    const row = await readAll(st, email);
    const out = await fn(row);
    await st.put(KEY(email), JSON.stringify(row), Date.now());
    return out;
  });
}
// a count can be lost on a race across two processes; it is a view counter, not money
async function bump(st, email, fid, field, variant) {
  const { withDataLock } = await import('./backend.js');
  await withDataLock('fnls:' + email, async () => {
    const all = parse((await st.get(STATS(email)))?.v, {}) || {};
    const s = (all[fid] ||= { A: { views: 0, leads: 0 }, B: { views: 0, leads: 0 } });
    s[variant === 'B' ? 'B' : 'A'][field]++;
    await st.put(STATS(email), JSON.stringify(all), Date.now());
  });
}

const webUrl = (v, { https = false } = {}) => {
  const s = String(v || '').trim().slice(0, 300);
  if (!s) return '';
  let u; try { u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); } catch { return null; }
  if (!(https ? ['https:'] : ['http:', 'https:']).includes(u.protocol) || !u.hostname.includes('.') || u.username || u.password) return null;
  return u.href;
};

export function defaults(type, facts = {}) {
  const biz = facts.biz || 'us', service = (facts.services || [])[0] || 'our services';
  const d = {
    offer: { headline: `Get a free consultation from ${biz}`, sub: `Tell us what you need and we will call you back about ${service}.`, button: 'Get my free consultation' },
    visit: { headline: `Book your ${facts.visit || 'visit'} with ${biz}`, sub: 'Pick a time that suits you. We will confirm it.', button: 'Request this time' },
    quiz: { headline: 'Find the right option for you', sub: 'Answer a few quick questions and we will suggest what fits.', button: 'Send my answers' },
    event: { headline: `Join us at ${biz}`, sub: 'Register now to keep your place.', button: 'Register' },
  }[type];
  return { ...d, bullets: [], thanks: 'Thank you. We have your details and will be in touch.',
    questions: type === 'quiz' ? [{ q: 'What are you looking for?', options: (facts.services || []).slice(0, 4).concat('Something else').slice(0, 5) }, { q: 'When do you need it?', options: ['This week', 'This month', 'Just looking'] }] : [],
    deadline: '', color: 'orange', image: '' };
}

// Every field the owner or Chief can set. Unknown fields are dropped; a bad address is refused, not repaired.
export function cleanFunnel(input, prior) {
  const b = input || {}, c = { ...(prior.content || {}) };
  const fail = (m) => { throw Object.assign(new Error(m), { status: 400 }); };
  for (const [k, n] of [['headline', 90], ['sub', 220], ['button', 40], ['thanks', 220]]) if (b[k] !== undefined) c[k] = one(b[k], n);
  if (b.bullets !== undefined) c.bullets = list(b.bullets, 5, 90);
  if (b.questions !== undefined) c.questions = (Array.isArray(b.questions) ? b.questions : []).map((q) => ({ q: one(q?.q, 120), options: list(q?.options, 6, 60) })).filter((q) => q.q && q.options.length > 1).slice(0, 4);
  if (b.deadline !== undefined) c.deadline = /^\d{4}-\d{2}-\d{2}$/.test(b.deadline) ? b.deadline : '';
  if (b.color !== undefined) c.color = COLORS[b.color] ? b.color : 'orange';
  if (b.image !== undefined) c.image = /^\/api\/media\/[A-Za-z0-9_-]+\.(png|jpe?g|webp|gif)$/.test(b.image) ? b.image : '';
  if (!c.headline || !c.button) fail('A funnel needs a headline and a button label.');
  if (prior.type === 'quiz' && !c.questions.length) fail('A quiz needs at least one question with two or more answers.');
  const out = { ...prior, content: c };
  if (b.name !== undefined) out.name = one(b.name, 60) || prior.name;
  if (b.returnUrl !== undefined) { const u = webUrl(b.returnUrl); if (u === null) fail('The website address is not valid.'); out.returnUrl = u; }
  if (b.payment !== undefined) { // the owner's own payment link; the app never marks it paid
    const link = webUrl(b.payment?.link, { https: true });
    if (link === null) fail('The payment link must be a full https:// address.');
    out.payment = link ? { link, label: one(b.payment.label, 40) || 'Pay now' } : null;
  }
  if (b.metaPixelId !== undefined) {
    const pid = String(b.metaPixelId ?? '').trim();
    if (pid && !/^\d{5,20}$/.test(pid)) fail('Meta Pixel ID should be digits only (5-20 digits).');
    out.metaPixelId = pid;
  }
  if (b.variantB !== undefined) {
    const v = b.variantB || {}, B = { headline: one(v.headline, 90), sub: one(v.sub, 220), button: one(v.button, 40) };
    out.variantB = B.headline || B.sub || B.button ? B : null;
  }
  out.updatedAt = Date.now();
  return out;
}

const funnelView = (f, stats) => {
  const s = stats[f.id] || { A: { views: 0, leads: 0 }, B: { views: 0, leads: 0 } };
  const rate = (x) => (x.views ? Math.round((x.leads / x.views) * 1000) / 10 : 0);
  const total = { views: s.A.views + s.B.views, leads: s.A.leads + s.B.leads };
  return { ...f, path: '/f/' + f.code, stats: { ...total, rate: rate(total), A: { ...s.A, rate: rate(s.A) }, B: { ...s.B, rate: rate(s.B) },
    comparable: !!f.variantB && s.A.views >= MIN_TO_COMPARE && s.B.views >= MIN_TO_COMPARE } };
};

export async function listFunnels(st, email) {
  const row = await readAll(st, email), stats = parse((await st.get(STATS(email)))?.v, {}) || {};
  return { funnels: row.items.map((f) => funnelView(f, stats)), domain: row.domain, types: TYPES, colors: COLORS };
}

export async function createFunnel(st, email, input) {
  const type = TYPES[input?.type] ? input.type : 'offer';
  const { siteFacts } = await import('./clinic.js');
  const facts = (await siteFacts(st, email)) || {};
  const now = Date.now(), code = uid();
  const base = { id: uid(), code, type, name: one(input?.name, 60) || TYPES[type], status: 'draft', createdAt: now, content: defaults(type, facts), returnUrl: webUrl(facts.website) || '', metaPixelId: '', payment: null, variantB: null };
  const given = Object.fromEntries(Object.entries(input || {}).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)));
  const f = cleanFunnel(given, base);
  await change(st, email, (row) => {
    if (row.items.length >= MAX_FUNNELS) throw Object.assign(new Error(`You have ${MAX_FUNNELS} funnels. Delete one first.`), { status: 400 });
    row.items.unshift(f);
  });
  await st.put(CODE(code), JSON.stringify({ email }), now);
  return f;
}

const find = (row, id) => { const f = row.items.find((x) => x.id === id); if (!f) throw Object.assign(new Error('That funnel was not found.'), { status: 404 }); return f; };

// The booking link a marketing plan uses (lib/campaigns.js trackedLink reads c.planFunnel).
async function setPlanFunnel(st, email, code, on) {
  const { withDataLock } = await import('./backend.js');
  await withDataLock(email, async () => {
    const c = parse((await st.get('as_clinic:' + email))?.v, null);
    if (!c) return;
    if (on) c.planFunnel = code; else if (c.planFunnel === code) delete c.planFunnel; else return;
    await st.put('as_clinic:' + email, JSON.stringify(c), Date.now());
  });
}

async function followup(st, email, f) {
  const { insertDraftWorkflow, workflowRoutes } = await import('./workflows.js');
  if (f.followupId) { // a second click must not mean every lead gets the emails twice
    const { workflows = [] } = await workflowRoutes({ method: 'GET', pathname: '/api/workflows', b: {}, st, email, HttpError: Error });
    const had = workflows.find((w) => w.id === f.followupId);
    if (had) return had;
  }
  const wait = (days) => ({ type: 'wait', days, hours: 0, until: 'no_reply', autonomy: 'auto' });
  const mail = (subject, body) => ({ type: 'send_email', subject, body, autonomy: 'needs_approval' });
  const steps = [
    mail('Thank you for getting in touch', 'Hi {{name}},\n\nThank you for your interest. Is there a good time to talk about what you need?'),
    wait(2), mail('Can we help?', 'Hi {{name}},\n\nJust checking whether you still want our help. Reply to this email and we will arrange it.'),
    wait(5), mail('Last note from us', 'Hi {{name}},\n\nWe will not keep writing. If you want to go ahead later, just reply.'),
  ].map((s, i) => ({ id: 's' + (i + 1), ...s }));
  // "funnel:<code>" is only in the event of people who ticked the consent box (lib/clinic.js captureLead)
  const wf = await insertDraftWorkflow(st, email, { name: 'Follow up: ' + f.name, trigger: { type: 'form.submitted', source: 'funnel:' + f.code }, steps });
  await change(st, email, (row) => { find(row, f.id).followupId = wf.id; });
  return wf;
}

/* ---------------- custom domain ---------------- */
// Ownership is proved by a DNS TXT record. Pointing the domain at the server and its certificate are done on the
// hosting side by a person, so it counts as live only after the domain itself answers our ping.
export const dnsApi = { txt: (name) => dns.resolveTxt(name) };
export async function reachable(host, fetchImpl = fetch) {
  try { const r = await fetchImpl(`https://${host}/funnel-ping`, { redirect: 'error', signal: AbortSignal.timeout(6000) }); return (await r.text()).trim() === 'aidentify-funnels'; } catch { return false; }
}
const cleanHost = (v) => { const h = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, ''); return /^(?=.{4,200}$)([a-z0-9-]{1,63}\.)+[a-z]{2,}$/.test(h) ? h : ''; };
const appHost = () => { try { return new URL(process.env.APP_URL).hostname.toLowerCase(); } catch { return ''; } };

async function domainAction(st, email, action, value) {
  if (action === 'remove') {
    const old = await change(st, email, (row) => { const d = row.domain; row.domain = null; return d; });
    if (old && parse((await st.get(HOST(old.host)))?.v, null)?.email === email) await drop(st, [HOST(old.host)]);
    return;
  }
  if (action === 'add') {
    const host = cleanHost(value);
    if (!host || host === appHost()) throw Object.assign(new Error('Type a domain you own, such as go.yourbusiness.com.'), { status: 400 });
    await change(st, email, (row) => { row.domain = { host, token: 'aidentify-verify=' + crypto.randomBytes(12).toString('hex'), owned: false, live: false }; });
    return;
  }
  const d = (await readAll(st, email)).domain;
  if (!d) throw Object.assign(new Error('Add your domain first.'), { status: 400 });
  let owned = false;
  try { owned = (await dnsApi.txt('_aidentify.' + d.host)).some((r) => r.join('') === d.token); } catch { /* record not there yet */ }
  const live = owned && (await reachable(d.host));
  await change(st, email, (row) => { if (row.domain?.host === d.host) Object.assign(row.domain, { owned, live, checkedAt: Date.now() }); });
  if (owned) await st.put(HOST(d.host), JSON.stringify({ email }), Date.now());
}

/* ---------------- owner API (signed in) ---------------- */
export async function funnelRoutes({ method, pathname, json, st, email, HttpError }) {
  if (pathname !== '/api/funnels' && !pathname.startsWith('/api/funnels/')) return undefined;
  const act = pathname.slice('/api/funnels'.length + 1);
  try {
    if (method === 'GET' && !act) return await listFunnels(st, email);
    if (method !== 'POST') throw new HttpError(405, 'method_not_allowed');
    const b = json();
    if (act === 'create') return { funnel: await createFunnel(st, email, b), ...(await listFunnels(st, email)) };
    if (act === 'domain') { await domainAction(st, email, String(b.action || 'check'), b.host); return await listFunnels(st, email); }
    const cur = find(await readAll(st, email), String(b.id || ''));
    if (act === 'preview') return { html: await renderPage(cleanFunnel(b.changes || {}, cur), await facts(st, email), { preview: true, variant: b.variant }) };
    if (act === 'qr') { const QR = (await import('qrcode')).default; const url = String(b.url || ''); if (!url.endsWith('/f/' + cur.code)) throw new HttpError(400, 'bad_request', 'That is not this funnel’s link.'); return { qr: await QR.toDataURL(url, { width: 360, margin: 2 }) }; }
    if (act === 'followup') return { workflow: await followup(st, email, cur) };
    if (act === 'delete') {
      await change(st, email, (row) => { row.items = row.items.filter((x) => x.id !== cur.id); });
      await drop(st, [CODE(cur.code)]);
      await setPlanFunnel(st, email, cur.code, false);
    } else if (act === 'save' || act === 'publish' || act === 'unpublish') {
      await change(st, email, (row) => {
        const i = row.items.findIndex((x) => x.id === cur.id);
        const next = act === 'save' ? cleanFunnel(b.changes || {}, row.items[i]) : { ...row.items[i], status: act === 'publish' ? 'published' : 'draft', updatedAt: Date.now() };
        row.items[i] = next;
      });
      if (act !== 'save') await audit(st, email, act === 'publish' ? 'Published funnel' : 'Took funnel offline', cur.name);
      if (act === 'unpublish') await setPlanFunnel(st, email, cur.code, false);
    } else if (act === 'plan') await setPlanFunnel(st, email, cur.code, !!b.on && cur.status === 'published');
    else throw new HttpError(404, 'not_found');
    return await listFunnels(st, email);
  } catch (e) {
    if (e.status && !(e instanceof HttpError)) throw new HttpError(e.status, e.status === 404 ? 'not_found' : 'bad_request', e.message);
    throw e;
  }
}
async function audit(st, email, what, name) {
  const { withDataLock } = await import('./backend.js');
  await withDataLock('fnl:' + email, async () => {
    const row = await readAll(st, email);
    row.log = [{ at: Date.now(), what, name }, ...(row.log || [])].slice(0, 100);
    await st.put(KEY(email), JSON.stringify(row), Date.now());
  });
}
const facts = async (st, email) => { const { siteFacts } = await import('./clinic.js'); return (await siteFacts(st, email)) || {}; };

/* ---------------- public page ---------------- */
// The one script a funnel page runs: quiz one question at a time, the visitor's time zone, and telling the
// embedding page that the form was filled in.
const PAGE_JS = `var f=document.querySelector('form');if(f){var t=f.querySelector('input[name=tz]');if(t)t.value=new Date().getTimezoneOffset();
var s=[].slice.call(f.querySelectorAll('.step'));if(s.length>1&&!f.querySelector('[role=alert]')){var i=0,show=function(n){i=n;s.forEach(function(e,k){e.hidden=k!==n})};show(0);
f.addEventListener('change',function(e){if(e.target.type==='radio'&&i<s.length-1)show(i+1)})}}
var d=document.querySelector('[data-done]');if(d&&window.parent!==window)window.parent.postMessage({aidentifyFunnel:'done',code:d.getAttribute('data-done')},'*');
var x=document.querySelector('[data-close]');if(x){if(window.parent===window)x.hidden=true;else x.onclick=function(){window.parent.postMessage({aidentifyFunnel:'close',code:x.getAttribute('data-close')},'*')}}`;
const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const cleanUtmVal = (v) => String(v ?? '').trim().replace(/[^a-z0-9_.\-+ ]/gi, '').slice(0, 60);
const extractUtm = (get) => {
  const u = {};
  for (const k of UTM_KEYS) { const v = cleanUtmVal(get(k)); if (v) u[k] = v; }
  return u;
};
function pixelFor(pixelId, isLead = false) {
  const id = /^\d{5,20}$/.test(String(pixelId || '')) ? String(pixelId) : '';
  if (!id) return null;
  const js = `!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${id}');fbq('track','PageView');${isLead ? "fbq('track','Lead');" : ''}`;
  const hash = crypto.createHash('sha256').update(js).digest('base64');
  const noscript = `<noscript><img height="1" width="1" style="display:none" src="https://www.facebook.com/tr?id=${id}&ev=${isLead ? 'Lead' : 'PageView'}&noscript=1" alt=""></noscript>`;
  return { js, hash, noscript };
}
// the owner's preview is a sandboxed frame with no origin of its own, where 'self' matches nothing
const csp = (preview, px = null) => `default-src 'none'; style-src 'unsafe-inline'; img-src 'self'${preview ? ' http: https:' : ''}${px ? ' https://www.facebook.com' : ''}; ${px ? "connect-src https://www.facebook.com; " : ''}script-src 'sha256-${crypto.createHash('sha256').update(PAGE_JS).digest('base64')}'${px ? ` 'sha256-${px.hash}' https://connect.facebook.net` : ''}; base-uri 'none'`;

const shell = (title, color, body, preview = false, px = null) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${csp(preview, px)}"><title>${esc(title)}</title>${px ? `<script>${px.js}</script>${px.noscript}` : ''}
<style>*{box-sizing:border-box}body{margin:0;background:#f7f5f2;color:#161514;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:520px;margin:0 auto;padding:24px 20px 40px}.biz{font-weight:700;color:${color};margin:0 0 8px}h1{font-size:clamp(24px,6vw,32px);line-height:1.2;margin:0 0 10px}
p{margin:0 0 14px}img{display:block;width:100%;max-height:260px;object-fit:cover;border-radius:14px;margin:0 0 16px}ul{padding-left:20px;margin:0 0 16px}
label{display:block;font-weight:600;margin:12px 0 4px}input[type=text],input[type=tel],input[type=email],input[type=datetime-local],textarea{width:100%;min-height:46px;padding:10px 12px;border:1px solid #d6d1ca;border-radius:10px;font:inherit;background:#fff;color:inherit}
fieldset{border:0;padding:0;margin:12px 0}legend{font-weight:700;margin-bottom:8px}.opt{display:flex;gap:10px;align-items:center;font-weight:500;padding:11px 12px;border:1px solid #d6d1ca;border-radius:10px;background:#fff;margin:8px 0}
.ok{display:flex;gap:10px;align-items:flex-start;font-weight:400;font-size:14px;margin:14px 0}.ok input{margin-top:4px}.btn{display:block;width:100%;min-height:50px;border:0;border-radius:11px;background:${color};color:#fff;font:inherit;font-weight:700;cursor:pointer;text-align:center;text-decoration:none;padding:13px;margin-top:12px}
.alt{background:#fff;color:${color};border:1px solid ${color}}.trap{position:absolute;left:-9999px}.small{font-size:13px;color:#66625b;margin-top:14px}</style></head>
<body><main>${body}</main><script>${PAGE_JS}</script></body></html>`;

export function consentText(biz) { return `I agree that ${biz || 'this business'} may contact me about this and send me follow-up messages. I can ask them to stop at any time.`; }
const closed = (c) => c.deadline && Date.now() > Date.parse(c.deadline + 'T23:59:59Z') + 12 * 3600e3; // end of that day anywhere

export function renderPage(f, who = {}, { variant = 'A', preview = false, embed = false, campaign = '', utm = {}, error = '', values = {} } = {}) {
  const val = (k, n) => (values[k] ? ` value="${esc(String(values[k]).slice(0, n))}"` : '');
  const v = variant === 'B' && f.variantB ? 'B' : 'A';
  const c = { ...f.content, ...(v === 'B' ? Object.fromEntries(Object.entries(f.variantB).filter(([, x]) => x)) : {}) };
  const color = COLORS[c.color] || COLORS.orange, biz = who.biz || '';
  const head = `${biz ? `<p class="biz">${esc(biz)}</p>` : ''}${c.image ? `<img src="${esc(c.image)}" alt="">` : ''}<h1>${esc(c.headline)}</h1>${c.sub ? `<p>${esc(c.sub)}</p>` : ''}${c.bullets?.length ? `<ul>${c.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : ''}`;
  if (f.type === 'event' && closed(c)) return shell(c.headline, color, head + '<p><strong>Sign-up for this has closed.</strong></p>');
  const questions = (c.questions || []).map((q, i) => `<fieldset class="step"><legend>${esc(q.q)}</legend>${q.options.map((o) => `<label class="opt"><input type="radio" name="q${i}" value="${esc(o)}"${values['q' + i] === o ? ' checked' : ''}> ${esc(o)}</label>`).join('')}</fieldset>`).join('');
  const when = f.type === 'visit' ? `<label for="when">Preferred date and time</label><input id="when" name="when" type="datetime-local" required${val('when', 16)}>` : '';
  const details = `<div class="step">${error ? `<p role="alert"><strong>${esc(error)}</strong></p>` : ''}<label for="name">Your name</label><input id="name" name="name" type="text" required maxlength="80" autocomplete="name"${val('name', 80)}>
<label for="phone">Mobile number</label><input id="phone" name="phone" type="tel" required maxlength="20" autocomplete="tel"${val('phone', 20)}>
<label for="email">Email (optional)</label><input id="email" name="email" type="email" maxlength="200" autocomplete="email"${val('email', 200)}>${when}
<label class="ok"><input type="checkbox" name="consent" value="yes"${values.consent ? ' checked' : ''}> <span>${esc(consentText(biz))}</span></label>
<button class="btn" type="${preview ? 'button' : 'submit'}">${esc(c.button)}</button></div>`;
  const form = `<form method="post" action="/f/${f.code}">${f.type === 'quiz' ? questions : ''}${details}
<div class="trap" aria-hidden="true"><input type="text" name="website_url" tabindex="-1" autocomplete="off"></div>
<input type="hidden" name="v" value="${v}"><input type="hidden" name="tz" value=""><input type="hidden" name="embed" value="${embed ? 1 : ''}"><input type="hidden" name="campaign" value="${esc(campaign || utm.utm_campaign || '')}">${UTM_KEYS.map((k) => utm[k] ? `<input type="hidden" name="${k}" value="${esc(utm[k])}">` : '').join('')}</form>`;
  const px = preview ? null : pixelFor(f.metaPixelId, false);
  return shell(c.headline, color, head + (f.type === 'event' && c.deadline ? `<p class="small">Register by ${esc(c.deadline)}.</p>` : '') + form, preview, px);
}

function thanksPage(f, who, embed) {
  const c = f.content, color = COLORS[c.color] || COLORS.orange;
  const pay = f.payment ? `<a class="btn" href="${esc(f.payment.link)}" target="_blank" rel="noopener noreferrer">${esc(f.payment.label)}</a><p class="small">Payment opens on a separate page run by ${esc(who.biz || 'the business')}’s payment provider.</p>` : '';
  const next = embed ? `<button class="btn alt" type="button" data-close="${f.code}">Close</button>` : f.returnUrl ? `<a class="btn alt" href="${esc(f.returnUrl)}" target="_top" rel="noopener">Continue to our website</a>` : '';
  const px = pixelFor(f.metaPixelId, true);
  return shell('Thank you', color, `<div data-done="${f.code}"><h1>Done</h1><p>${esc(c.thanks)}</p>${pay}${next}</div>`, false, px);
}

// GET and POST /f/<code>. Unpublished, deleted and unknown codes all look the same.
export async function funnelPublic({ method, code, body, query, ip, st, HttpError, withDataLock }) {
  const gone = () => new HttpError(404, 'not_found', 'This page is not available.');
  const hit = parse((await st.get(CODE(code)))?.v, null);
  if (!hit?.email) throw gone();
  st = await reach(st, hit.email, 'routing row'); // TEN-1: the routing row names the account; work on that account only
  const email = hit.email;
  const f = (await readAll(st, email)).items.find((x) => x.code === code);
  if (!f || f.status !== 'published') throw gone();
  const who = await facts(st, email);
  const q = (k) => String(query?.get?.(k) || '');
  const campaignOf = (v) => (/^[a-z0-9_-]{1,40}$/i.test(v || '') ? v : '');
  if (method === 'GET') {
    // a direct visitor keeps the same version: it comes from their address, so no cookie is needed
    const variant = !f.variantB ? 'A' : q('v') === 'A' || q('v') === 'B' ? q('v') : crypto.createHash('sha256').update(code + ip).digest()[0] % 2 ? 'B' : 'A';
    await bump(st, email, f.id, 'views', variant);
    const utm = extractUtm(q);
    return { __html: renderPage(f, who, { variant, embed: q('embed') === '1', campaign: campaignOf(q('utm_campaign')), utm }) };
  }
  if (method !== 'POST') throw new HttpError(405, 'method_not_allowed');
  const b = Object.fromEntries(new URLSearchParams(String(body || '')));
  const utm = extractUtm((k) => b[k] || q(k));
  const embed = b.embed === '1', variant = b.v === 'B' && f.variantB ? 'B' : 'A';
  if (b.website_url) return { __html: thanksPage(f, who, embed) }; // a robot filled the hidden box: say thanks, save nothing
  const answers = (f.content.questions || []).map((x, i) => (b['q' + i] ? `${x.q} ${one(b['q' + i], 60)}` : '')).filter(Boolean);
  let when = 0;
  if (f.type === 'visit' && b.when) { // the field has no time zone: the page sends the visitor's offset
    const local = Date.parse(b.when + 'Z'), tz = Number(b.tz);
    when = local ? local + (Number.isFinite(tz) && Math.abs(tz) <= 900 && b.tz !== '' ? tz * 60000 : 0) : 0;
  }
  try {
    if (f.type === 'event' && closed(f.content)) throw new Error('Sign-up for this has closed.');
    if (b.email && !isEmail(String(b.email).trim())) throw new Error('That email address is not valid.');
    if (f.type === 'visit' && !when) throw new Error('Pick a date and time.');
    const { captureLead } = await import('./clinic.js');
    await captureLead(st, email, {
      name: b.name, phone: b.phone, email: b.email, when, campaign: campaignOf(b.campaign || utm.utm_campaign),
      message: [f.name, ...answers].join('\n'), source: 'Website funnel',
      funnel: { code, name: f.name, variant },
      consent: b.consent === 'yes' ? consentText(who.biz) : '',
      utm,
    }, { HttpError, withDataLock, ip });
  } catch (e) {
    if (e.status === 429) throw e;
    return { __html: renderPage(f, who, { variant, embed, campaign: campaignOf(b.campaign || utm.utm_campaign), utm, error: e.message, values: b }) };
  }
  await bump(st, email, f.id, 'leads', variant);
  return { __html: thanksPage(f, who, embed) };
}

// Account deletion: the routing rows live outside the account's own keys.
export async function forgetFunnels(st, email) {
  const row = await readAll(st, email);
  const keys = row.items.map((f) => CODE(f.code));
  if (row.domain && parse((await st.get(HOST(row.domain.host)))?.v, null)?.email === email) keys.push(HOST(row.domain.host));
  if (keys.length) await drop(st, keys);
}
export async function funnelHostOwner(st, host) { return parse((await st.get(HOST(host)))?.v, null)?.email || ''; }
