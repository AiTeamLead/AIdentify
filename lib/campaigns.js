// Marketing plans (MKT): Chief writes one plan (audience, offer, posts, outreach) and the owner approves it once (MKT-7).
// The approval shows every word, picture, time and how many people; approving it publishes the posts and starts the
// campaigns. An item asks again only if it differs from what was shown (new people, another From address).
// Leads arrive through the plan's tracked booking link, and the report is counted from the account's own records only.
// Stored per account as "as_mkt:<email>". "Campaign" in this app already means an outreach send, hence "plan".
import crypto from 'node:crypto';
import { addApproval, withApprovals } from './appr-store.js';
import { templateProblem, limits } from './outreach.js';
import { waOutLimits } from './whatsapp-cloud.js';
import { sesOn, sesFrom } from './mailer.js';
import { resolveSender } from './ses-sender.js';

const KEY = (email) => 'as_mkt:' + email;
const parse = (v, d) => { try { return v == null ? d : (JSON.parse(v) ?? d); } catch { return d; } };
const clip = (s, n) => String(s ?? '').trim().slice(0, n);
const NETS = ['Instagram', 'Facebook', 'LinkedIn', 'X'];
const MAX_POSTS = 8, KEEP = 30;
const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/;
const POST_LEAD = 2 * 3600e3; // queueSocialPost treats anything sooner as "now"
const postTooSoon = (when) => !!when && !(Date.parse(when) > Date.now() + POST_LEAD);
// '' or a full date-time with a timezone, in the future: a vague or past time must never quietly become "now"
function checkTime(v, what, lead) {
  const s = clip(v, 40);
  if (s && !(ISO.test(s) && Date.parse(s) > Date.now() + lead)) throw new Error(`${what}: give a future date and time with its timezone, like 2027-08-05T10:00:00+05:30${lead ? ', at least 2 hours from now' : ''}, or leave it empty.`);
  return s;
}

export async function listPlans(st, email) { return parse((await st.get(KEY(email)))?.v, []) || []; }
async function change(st, email, fn) {
  const { withDataLock } = await import('./backend.js');
  return withDataLock('mkt:' + email, async () => {
    const list = await listPlans(st, email);
    const out = await fn(list);
    await st.put(KEY(email), JSON.stringify(list.slice(0, KEEP)), Date.now());
    return out;
  });
}
const clinicOf = async (st, email) => parse((await st.get('as_clinic:' + email))?.v, null);

// The booking link that marks who came from this plan. `source` says which part of the plan they clicked.
export function trackedLink(c, planId, source) {
  const base = String(process.env.APP_URL || '').replace(/\/$/, '');
  const page = c.planFunnel ? '/f/' + c.planFunnel : '/book/' + (c.formToken || ''); // FUN-1: the owner can send plan traffic to a funnel
  return `${base}${page}?utm_source=${source}&utm_campaign=${planId}`;
}
const withLink = (text, c, id, source) => String(text || '').replaceAll('{{link}}', trackedLink(c, id, source));

function cleanPosts(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_POSTS).map((p, i) => {
    const text = clip(p?.text, 2500);
    const networks = [...new Set((Array.isArray(p?.networks) ? p.networks : []).map((n) => NETS.find((x) => x.toLowerCase() === String(n).trim().toLowerCase())).filter(Boolean))];
    if (text.length < 3 || !networks.length) throw new Error(`Post ${i + 1} needs its text and at least one network (Instagram, Facebook, LinkedIn or X).`);
    return { text, networks, when: checkTime(p.when, `Post ${i + 1}`, POST_LEAD), image: clip(p.image, 500) };
  });
}
function cleanOutreach(o) {
  if (!o || typeof o !== 'object') return null;
  const out = {
    audience: clip(o.audience, 80) || 'last_upload',
    whatsapp_message: clip(o.whatsapp_message, 600), email_subject: clip(o.email_subject, 150), email_body: clip(o.email_body, 1500), send_at: checkTime(o.send_at, 'Send time', 0),
    consent: o.consent === true, // only when the owner said these people agreed to be messaged
  };
  const has = { whatsapp: !!out.whatsapp_message, email: !!out.email_body };
  const asked = (Array.isArray(o.channels) ? o.channels : []).map((x) => String(x).toLowerCase()).filter((x) => x in has);
  out.channels = asked.length ? [...new Set(asked)] : Object.keys(has).filter((k) => has[k]);
  if (!out.channels.length) return null;
  for (const ch of out.channels) {
    const wa = ch === 'whatsapp';
    const problem = templateProblem({ subject: wa ? '' : out.email_subject, body: (wa ? out.whatsapp_message : out.email_body).replaceAll('{{link}}', 'https://example.com/book'), channel: ch });
    if (problem) throw new Error(`${wa ? 'WhatsApp message' : 'Email'}: ${problem}`);
  }
  return out;
}

const sha = (v) => crypto.createHash('sha256').update(v).digest('hex').slice(0, 16);
// who the messages would go to now, per channel, as hashes (the approval remembers them)
async function audienceOf(st, email, o) {
  const { chiefAudience } = await import('./clinic.js');
  const { people } = await chiefAudience(st, email, o.audience);
  const list = (ch) => people.map((p) => (ch === 'whatsapp' ? String(p.phone || '').replace(/\D/g, '') : String(p.email || '').trim().toLowerCase())).filter(Boolean).map(sha);
  return Object.fromEntries(o.channels.map((ch) => [ch, list(ch)]));
}
// the address plan email leaves from now ('' when it cannot be told: a mailbox server, or not confirmed yet)
async function emailFromNow(st, email) {
  if (!sesOn()) return '';
  return resolveSender(st, email).then((s) => s.from || sesFrom(), () => '');
}

// The whole plan in plain lines: what the owner reads before approving.
export function planText(p, c) {
  const lines = [`Goal: ${p.goal}`];
  if (p.audience) lines.push(`Audience: ${p.audience}`);
  if (p.offer) lines.push(`Offer: ${p.offer}`);
  if (p.startDate || p.endDate) lines.push(`Dates: ${p.startDate || '?'} to ${p.endDate || '?'}`);
  p.posts.forEach((x, i) => lines.push('', `Post ${i + 1} (${x.networks.join(', ')}, ${x.when || 'published as soon as you approve'}):`, withLink(x.text, c, p.id, 'social'), x.image ? 'Picture: ' + x.image : 'No picture.'));
  const o = p.outreach;
  if (o) {
    lines.push('', `Message to people in the CRM (${o.audience}${o.consent ? '; you confirmed they agreed to be messaged' : ''}):`);
    const n = (ch) => ((o.seen || {})[ch] || []).length;
    lines.push(o.send_at ? 'Starts: ' + o.send_at : 'Starts as soon as you approve.');
    if (o.channels.includes('whatsapp')) lines.push(`WhatsApp to ${n('whatsapp')} people, at most ${waOutLimits().perDay} a day, with a “Reply STOP” line: ` + withLink(o.whatsapp_message, c, p.id, 'whatsapp'));
    if (o.channels.includes('email')) lines.push(`Email to ${n('email')} people${o.from ? ' from ' + o.from : ''}, at most ${limits().perDay} a day, with an unsubscribe line: ` + o.email_subject, withLink(o.email_body, c, p.id, 'email'));
  }
  lines.push('', 'Approve once: the posts are published and the messages are sent as written above. You are asked again only if something changes.');
  return lines.join('\n');
}

// Save a new plan (or replace one that was not fully launched) and put ONE approval for it in the queue.
export async function savePlan(st, email, input = {}) {
  const c = await clinicOf(st, email);
  if (!c?.role) throw new Error('Set up the business in the owner app first.');
  const name = clip(input.name, 80), goal = clip(input.goal, 300);
  if (!name || !goal) throw new Error('Give the plan a name and a goal.');
  const posts = cleanPosts(input.posts), outreach = cleanOutreach(input.outreach);
  if (!posts.length && !outreach) throw new Error('The plan needs at least one post or one message.');
  const words = [...posts.map((x) => x.text), outreach?.whatsapp_message, outreach?.email_body];
  if (!process.env.APP_URL && words.some((t) => t?.includes('{{link}}'))) throw new Error('This app has no public web address yet, so a booking link would not work for customers. Write the plan without {{link}}, and tell the owner to ask whoever runs the app to set the address.');
  if (outreach) {
    outreach.seen = await audienceOf(st, email, outreach);
    if (outreach.channels.includes('email')) outreach.from = await emailFromNow(st, email);
  }
  const approvalId = 'a' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const { plan, replaced } = await change(st, email, (list) => {
    let p = input.id ? list.find((x) => x.id === input.id) : null;
    if (input.id && !p) throw new Error('No plan with that id. Call marketing_plan_list, or leave id out for a new plan.');
    if (p?.status === 'launched') throw new Error('That plan is already launched. Make a new plan.');
    const old = p?.approvalId || '';
    if (!p) { p = { id: 'mp' + crypto.randomBytes(5).toString('hex'), created: { posts: {}, outreach: {} }, at: Date.now() }; list.unshift(p); }
    Object.assign(p, { name, goal, audience: clip(input.audience, 300), offer: clip(input.offer, 300), startDate: clip(input.start_date, 20), endDate: clip(input.end_date, 20), posts, outreach, status: 'awaiting_approval', approvalId, upd: Date.now() });
    return { plan: { ...p }, replaced: old };
  });
  // the older wording must not stay approvable
  if (replaced) await withApprovals(st, email, (all) => { const a = all.find((x) => x.id === replaced); if (a?.status === 'pending') Object.assign(a, { status: 'declined', done: Date.now(), result: 'Replaced by a newer version of the plan.' }); });
  const approval = { id: approvalId, aid: 'assistant', app: 'marketing', kind: 'mplan', planId: plan.id, summary: clip('Marketing plan: ' + plan.name, 200), body: planText(plan, c), status: 'pending', at: Date.now() };
  await addApproval(st, email, approval);
  return { plan, approval };
}

// The owner's plan approval covers an item it showed: decide that item's own approval, so it runs and is on the record.
async function approveWithPlan({ st, email, id, plan, secret }) {
  const { decideApproval } = await import('./orchestrator.js');
  const { clinicAfterDecision } = await import('./clinic.js');
  const { withDataLock } = await import('./backend.js');
  await withApprovals(st, email, (all) => { const x = all.find((y) => y.id === id); if (x) x.plan = plan.id; });
  const out = await decideApproval({ st, email, id, approve: true, secret });
  const note = out.approval && await clinicAfterDecision(st, email, out.approval, withDataLock, secret);
  if (!out.approval || out.approval.status !== 'done') throw new Error((out.approval && out.approval.result) || 'it could not be started');
  return note || out.approval.result || '';
}

// One decision on a plan. Every created item is remembered, so a retry creates nothing twice.
export async function onPlanDecision({ st, email, a, approve, secret }) {
  const plan = (await listPlans(st, email)).find((p) => p.id === a.planId);
  if (!plan || plan.approvalId !== a.id) return { ok: false, message: 'This plan has changed. Approve its newest version.' };
  const set = (patch) => change(st, email, (list) => { const p = list.find((x) => x.id === plan.id); if (p) Object.assign(p, patch, { upd: Date.now() }); });
  if (!approve) { await set({ status: 'rejected' }); return { ok: true, message: 'Plan rejected. Nothing was created.' }; }
  const c = await clinicOf(st, email);
  const created = { posts: { ...plan.created?.posts }, outreach: { ...plan.created?.outreach } };
  const done = [], problems = [], run = !a.auto; // only the owner's own approval carries through
  let posted = 0, started = 0;
  const { queueSocialPost } = await import('./clinic.js');
  const { withDataLock, HttpError } = await import('./backend.js');
  for (const [i, post] of plan.posts.entries()) {
    const key = crypto.createHash('sha256').update(post.networks.join() + '|' + post.text).digest('hex').slice(0, 16);
    if (created.posts[key]) continue;
    if (postTooSoon(post.when)) { problems.push(`Post ${i + 1}: its time has passed or is under 2 hours away. Ask Chief for a new time.`); continue; }
    try {
      const r = await queueSocialPost(st, email, { text: withLink(post.text, c, plan.id, 'social'), platforms: post.networks, image: post.image, when: post.when, aid: 'assistant' }, withDataLock);
      created.posts[key] = r.post.id;
      await set({ created });
      // a post that was already waiting may differ (picture, time): it keeps its own approval
      if (run && !r.existing) { await approveWithPlan({ st, email, id: r.approval.id, plan, secret }); posted++; }
    } catch (e) { problems.push(`Post ${i + 1}: ${e.message}`); }
  }
  const waiting = Object.keys(created.posts).length - posted - Object.keys(plan.created?.posts || {}).length;
  if (posted) done.push(`${posted} post${posted === 1 ? '' : 's'} publishing or scheduled (see Social Media)`);
  if (waiting > 0) done.push(`${waiting} post${waiting === 1 ? '' : 's'} waiting for approval on Social Media`);
  const o = plan.outreach;
  // one channel at a time, so a retry repeats only the channel that made nothing
  for (const ch of o?.channels || []) {
    if (created.outreach[ch]) continue;
    const label = ch === 'whatsapp' ? 'WhatsApp' : 'Email';
    try {
      const { chiefOutreachStart } = await import('./outreach.js');
      const ids = [];
      const said = String(await chiefOutreachStart({ st, email, userName: '', secret, HttpError }, {
        ...o, channels: [ch], campaign_name: `${plan.name} (${label})`,
        whatsapp_message: withLink(o.whatsapp_message, c, plan.id, 'whatsapp'), email_body: withLink(o.email_body, c, plan.id, 'email'),
      }, ids));
      const queued = said.startsWith('Queued');
      // a campaign that was saved but not submitted already exists: making it again would double it
      if (queued || said.includes('could not be submitted')) { created.outreach[ch] = true; await set({ created }); }
      if (!queued) { problems.push(`${label}: ${said}`); continue; }
      const seen = new Set((o.seen || {})[ch] || []), now = (await audienceOf(st, email, o))[ch] || [];
      const changed = !o.seen || now.some((k) => !seen.has(k)) ? 'there are people in the list who were not there when you read the plan'
        : ch === 'email' && sesOn() && o.from !== await emailFromNow(st, email) ? 'the address it would be sent from has changed' : '';
      if (!run || changed) { done.push(`${label} campaign waiting for approval in CRM › Campaigns${changed ? ' because ' + changed : ''}`); continue; }
      for (const id of ids) await approveWithPlan({ st, email, id, plan, secret });
      started++;
    } catch (e) { problems.push(`${label}: ${e.message}`); }
  }
  await set({ created, status: problems.length ? 'partly_launched' : 'launched', launchedAt: Date.now() });
  if (started) done.push(`${started} message campaign${started === 1 ? '' : 's'} started (see CRM › Campaigns)`);
  const message = [done.length ? done.join('; ') + '.' : '', ...problems, !posted && !started ? 'Nothing has been sent or posted yet.' : ''].filter(Boolean).join(' ');
  return { ok: !problems.length, message: clip(message, 900) };
}

// What one plan brought, counted from records.
export function resultsOf(c, plan, invoiceTotal) {
  const mine = (x) => x.campaign === plan.id;
  // a person is one phone number or email, whether they are on file as a contact, an enquiry or both
  const keyOf = (x) => String(x.phone || '').replace(/\D/g, '').slice(-10) || String(x.email || '').toLowerCase() || 'id' + x.id;
  const since = new Map();
  for (const e of (c.enquiries || []).filter(mine)) since.set(keyOf(e), Math.min(since.get(keyOf(e)) ?? Infinity, Date.parse(e.at) || 0));
  for (const p of (c.patients || []).filter(mine)) since.set(keyOf(p), Math.min(since.get(keyOf(p)) ?? Infinity, Date.parse(p.campaignAt) || 0));
    const paid = (c.invoices || []).filter((inv) => {
    const p = inv.status === 'paid' && (c.patients || []).find((x) => x.id === inv.patientId);
    return p && since.has(keyOf(p)) && Date.parse(inv.issuedAt) >= since.get(keyOf(p));
  });
  // from the tracked link, or booked later (by the owner or the front desk) for someone the plan brought
  const bookings = (c.appointments || []).filter((a) => {
    if (a.status !== 'booked' && a.status !== 'completed') return false;
    if (mine(a)) return true;
    const p = !a.campaign && (c.patients || []).find((x) => x.id === a.patientId);
    return !!p && since.has(keyOf(p)) && Date.parse(a.at) >= since.get(keyOf(p));
  }).length;
  const revenue = paid.reduce((s, inv) => s + invoiceTotal(inv), 0);
  return { leads: since.size, bookings, paidInvoices: paid.length, revenue };
}
export async function report(st, email, id) {
  const c = await clinicOf(st, email);
  if (!c?.role) return [];
  const { invoiceTotal } = await import('./clinic.js');
  return (await listPlans(st, email)).filter((p) => !id || p.id === id)
    .map((p) => ({ id: p.id, name: p.name, goal: p.goal, status: p.status, link: trackedLink(c, p.id, 'share'), ...resultsOf(c, p, invoiceTotal) }));
}
