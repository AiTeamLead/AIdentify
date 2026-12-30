// Marketing plans (MKT): Chief writes one plan (audience, offer, posts, outreach, ad wording), the owner approves it once, and the
// app creates the post drafts and outreach campaigns. Approving a plan sends and posts NOTHING: each item then waits for its own approval.
// Leads arrive through the plan's tracked booking link, and the report is counted from the account's own records only.
// Stored per account as "as_mkt:<email>". "Campaign" in this app already means an outreach send, hence "plan".
import crypto from 'node:crypto';
import { addApproval, withApprovals } from './appr-store.js';

const KEY = (email) => 'as_mkt:' + email;
const parse = (v, d) => { try { return v == null ? d : (JSON.parse(v) ?? d); } catch { return d; } };
const clip = (s, n) => String(s ?? '').trim().slice(0, n);
const NETS = ['Instagram', 'Facebook', 'LinkedIn', 'X'];
const MAX_POSTS = 8, KEEP = 30, MAX_MONEY = 1e8;
const rupees = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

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
  return `${base}/book/${c.formToken || ''}?utm_source=${source}&utm_campaign=${planId}`;
}
const withLink = (text, c, id, source) => String(text || '').replaceAll('{{link}}', trackedLink(c, id, source));

function cleanPosts(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_POSTS).map((p, i) => {
    const text = clip(p?.text, 2500);
    const networks = [...new Set((Array.isArray(p?.networks) ? p.networks : []).map((n) => NETS.find((x) => x.toLowerCase() === String(n).trim().toLowerCase())).filter(Boolean))];
    if (text.length < 3 || !networks.length) throw new Error(`Post ${i + 1} needs its text and at least one network (Instagram, Facebook, LinkedIn or X).`);
    return { text, networks, when: clip(p.when, 40), image: clip(p.image, 500) };
  });
}
function cleanOutreach(o) {
  if (!o || typeof o !== 'object') return null;
  const out = {
    audience: clip(o.audience, 80) || 'last_upload', channels: (Array.isArray(o.channels) ? o.channels : []).map((x) => String(x).toLowerCase()).filter((x) => x === 'whatsapp' || x === 'email'),
    whatsapp_message: clip(o.whatsapp_message, 600), email_subject: clip(o.email_subject, 150), email_body: clip(o.email_body, 1500), send_at: clip(o.send_at, 40),
    consent: o.consent === true, // only when the owner said these people agreed to be messaged
  };
  return out.whatsapp_message || out.email_body ? out : null;
}
const cleanAd = (a) => (a && (a.headline || a.text) ? { headline: clip(a.headline, 100), text: clip(a.text, 600), daily_budget: Math.min(MAX_MONEY, Math.max(0, Number(a.daily_budget) || 0)) } : null);

// The whole plan in plain lines: what the owner reads before approving.
export function planText(p, c) {
  const lines = [`Goal: ${p.goal}`];
  if (p.audience) lines.push(`Audience: ${p.audience}`);
  if (p.offer) lines.push(`Offer: ${p.offer}`);
  if (p.startDate || p.endDate) lines.push(`Dates: ${p.startDate || '?'} to ${p.endDate || '?'}`);
  p.posts.forEach((x, i) => lines.push('', `Post ${i + 1} (${x.networks.join(', ')}${x.when ? ', ' + x.when : ''}):`, withLink(x.text, c, p.id, 'social')));
  const o = p.outreach;
  if (o) {
    lines.push('', `Message to people in the CRM (${o.audience}${o.consent ? '; you confirmed they agreed to be messaged' : ''}):`);
    if (o.whatsapp_message) lines.push('WhatsApp: ' + withLink(o.whatsapp_message, c, p.id, 'whatsapp'));
    if (o.email_body) lines.push('Email: ' + o.email_subject, withLink(o.email_body, c, p.id, 'email'));
  }
  if (p.ad) lines.push('', 'Ad (you run it yourself in Meta Ads):', p.ad.headline, p.ad.text, 'Ad link: ' + trackedLink(c, p.id, 'meta_ad'), ...(p.ad.daily_budget ? [`Suggested budget: ${rupees(p.ad.daily_budget)} a day`] : []));
  if (!process.env.APP_URL) lines.push('', 'Note: APP_URL is not set, so the links above work only on this server.');
  lines.push('', 'Approving creates the post drafts and message campaigns. Each one still waits for your approval before anything is sent or posted.');
  return lines.join('\n');
}

// Save a new plan (or replace one that was not fully launched) and put ONE approval for it in the queue.
export async function savePlan(st, email, input = {}) {
  const c = await clinicOf(st, email);
  if (!c?.role) throw new Error('Set up the business in the owner app first.');
  const name = clip(input.name, 80), goal = clip(input.goal, 300);
  if (!name || !goal) throw new Error('Give the plan a name and a goal.');
  const posts = cleanPosts(input.posts), outreach = cleanOutreach(input.outreach), ad = cleanAd(input.ad);
  if (!posts.length && !outreach && !ad) throw new Error('The plan needs at least one post, one message or one ad.');
  const approvalId = 'a' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
  const { plan, replaced } = await change(st, email, (list) => {
    let p = input.id ? list.find((x) => x.id === input.id) : null;
    if (input.id && !p) throw new Error('No plan with that id. Call marketing_plan_list, or leave id out for a new plan.');
    if (p?.status === 'launched') throw new Error('That plan is already launched. Make a new plan.');
    const old = p?.approvalId || '';
    if (!p) { p = { id: 'mp' + crypto.randomBytes(5).toString('hex'), created: { posts: {}, outreach: '' }, spend: 0, at: Date.now() }; list.unshift(p); }
    Object.assign(p, { name, goal, audience: clip(input.audience, 300), offer: clip(input.offer, 300), startDate: clip(input.start_date, 20), endDate: clip(input.end_date, 20), posts, outreach, ad, status: 'awaiting_approval', approvalId, upd: Date.now() });
    return { plan: { ...p }, replaced: old };
  });
  // the older wording must not stay approvable
  if (replaced) await withApprovals(st, email, (all) => { const a = all.find((x) => x.id === replaced); if (a?.status === 'pending') Object.assign(a, { status: 'declined', done: Date.now(), result: 'Replaced by a newer version of the plan.' }); });
  const approval = { id: approvalId, aid: 'assistant', app: 'marketing', kind: 'mplan', planId: plan.id, summary: clip('Marketing plan: ' + plan.name, 200), body: planText(plan, c), status: 'pending', at: Date.now() };
  await addApproval(st, email, approval);
  return { plan, approval };
}

// One decision on a plan. Approving creates drafts only. Every created item is remembered, so a retry creates nothing twice.
export async function onPlanDecision({ st, email, a, approve, secret }) {
  const plan = (await listPlans(st, email)).find((p) => p.id === a.planId);
  if (!plan || plan.approvalId !== a.id) return { ok: false, message: 'This plan has changed. Approve its newest version.' };
  const set = (patch) => change(st, email, (list) => { const p = list.find((x) => x.id === plan.id); if (p) Object.assign(p, patch, { upd: Date.now() }); });
  if (!approve) { await set({ status: 'rejected' }); return { ok: true, message: 'Plan rejected. Nothing was created.' }; }
  const c = await clinicOf(st, email);
  const created = { posts: { ...plan.created?.posts }, outreach: plan.created?.outreach || '' };
  const done = [], problems = [];
  const { queueSocialPost } = await import('./clinic.js');
  const { withDataLock, HttpError } = await import('./backend.js');
  for (const [i, post] of plan.posts.entries()) {
    const key = crypto.createHash('sha256').update(post.networks.join() + '|' + post.text).digest('hex').slice(0, 16);
    if (created.posts[key]) continue;
    try {
      const r = await queueSocialPost(st, email, { text: withLink(post.text, c, plan.id, 'social'), platforms: post.networks, image: post.image, when: post.when, aid: 'assistant' }, withDataLock);
      created.posts[key] = r.post.id;
      await set({ created });
    } catch (e) { problems.push(`Post ${i + 1}: ${e.message}`); }
  }
  const n = Object.keys(created.posts).length;
  if (n) done.push(`${n} post draft${n === 1 ? '' : 's'} waiting on Social Media`);
  const o = plan.outreach;
  if (o && !created.outreach) {
    try {
      const { chiefOutreachStart } = await import('./outreach.js');
      const said = await chiefOutreachStart({ st, email, userName: '', secret, HttpError }, {
        ...o, channels: o.channels.length ? o.channels : undefined, campaign_name: plan.name,
        whatsapp_message: withLink(o.whatsapp_message, c, plan.id, 'whatsapp'), email_body: withLink(o.email_body, c, plan.id, 'email'),
      });
      if (String(said).startsWith('Queued')) { created.outreach = said; done.push('messages waiting for approval in CRM › Campaigns'); await set({ created }); }
      else problems.push('Messages: ' + said);
    } catch (e) { problems.push('Messages: ' + e.message); }
  }
  await set({ created, status: problems.length ? 'partly_launched' : 'launched', launchedAt: Date.now() });
  const message = [done.length ? done.join('; ') + '.' : '', ...problems, plan.ad ? 'The ad wording and link are in the plan: run it in Meta Ads and tell Chief what you spent.' : '', 'Nothing has been sent or posted yet.'].filter(Boolean).join(' ');
  return { ok: !problems.length, message: clip(message, 900) };
}

export async function setSpend(st, email, id, amount) {
  const spend = Number(amount);
  if (!Number.isFinite(spend) || spend < 0 || spend > MAX_MONEY) throw new Error('Give the total ad spend in rupees.');
  return change(st, email, (list) => { const p = list.find((x) => x.id === id); if (!p) throw new Error('No plan with that id.'); p.spend = spend; p.upd = Date.now(); return { ...p }; });
}

// MKT-6: a click-to-WhatsApp ad carries its headline, not our plan id: the owner copies the plan's headline into the ad.
export async function planForAd(st, email, referral) {
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const head = norm(referral?.headline);
  return head ? (await listPlans(st, email)).find((p) => p.status !== 'rejected' && norm(p.ad?.headline) === head)?.id || '' : '';
}

// What one plan brought, counted from records. Cost per lead and return appear only when a spend was entered.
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
  const spend = Number(plan.spend) || 0;
  return {
    leads: since.size, bookings, paidInvoices: paid.length, revenue, spend,
    costPerLead: spend > 0 && since.size ? Math.round(spend / since.size) : null,
    roiPercent: spend > 0 ? Math.round(((revenue - spend) / spend) * 100) : null,
  };
}
export async function report(st, email, id) {
  const c = await clinicOf(st, email);
  if (!c?.role) return [];
  const { invoiceTotal } = await import('./clinic.js');
  return (await listPlans(st, email)).filter((p) => !id || p.id === id)
    .map((p) => ({ id: p.id, name: p.name, goal: p.goal, status: p.status, link: trackedLink(c, p.id, 'share'), ...resultsOf(c, p, invoiceTotal) }));
}
