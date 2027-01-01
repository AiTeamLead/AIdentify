// PLAN-1: the AI credit wallet.
//
// One row per account, as_credits:<email>. A credit is a fixed amount of real provider cost (CREDIT_USD, default $0.0025),
// taken from the cost the provider reports for each call (OpenRouter's usage.cost, else a token estimate), so the limit
// stays correct whichever model is set. Tokens in and out are counted next to it for display.
//   Free     a one-time trial (150 credits, pricing.js). It never refills; older free wallets are topped up to it.
//   Paid     a monthly allowance that resets on the 1st (APP_TIMEZONE, default IST), plus extra credits that do not expire.
// Debits go trial, then monthly, then extra. With nothing left, AI calls are refused with 402 credits_exhausted: a free
// account is asked to upgrade, a paid account to wait for the reset or buy extra credits. The rest of the app keeps working.
// Counted: owners on the platform key. Not counted: staff, owners calling with their own provider key, the mock AI
// (unless CREDITS_ENFORCE=1, which the tests use). An agency client's use is debited from the agency owner's shared wallet.
// No payment happens here: Upgrade and Buy extra credits save a request, and staff activate it (POST /api/credits/grant).
// COMPLIMENTARY_EMAILS (server env, comma list): those accounts always carry the Agency plan, for company test accounts.
// They get the plan's normal allowance, not unlimited credits. The list is only ever set by whoever runs the server.
import { LlmError, platformAiOn } from './llm.js';
import { reach } from './tenancy.js';
import { SAAS_PLANS, EXTRA_PACKS, planById, entitlements } from './pricing.js';

const env = (k, d = '') => String(process.env[k] ?? d).trim();
const posNum = (k, d) => { const v = Number(env(k)); return env(k) !== '' && Number.isFinite(v) && v > 0 ? v : d; };
const parse = (s, d) => { try { return JSON.parse(s) ?? d; } catch { return d; } };
const round4 = (n) => Math.round(n * 1e4) / 1e4;
export const WALLET = 'as_credits:';
export const REQUESTS = 'as_creq:';
export const LOW_AT = 0.8; // warn when this share of the trial or the month is used

export const creditUsd = () => posNum('CREDIT_USD', 0.0025);
export const imageCostUsd = () => posNum('IMAGE_COST_USD', 0.03); // pictures do not report a cost: a flat estimate (12 credits)
export const creditsOn = () => env('CREDITS_ENFORCE') === '1' || platformAiOn();
// cost of one call in USD: the provider's real charge, else the same conservative estimate the shared pool uses
export const costUsd = (u) => (typeof u.cost === 'number' ? u.cost : ((u.in || 0) * 3 + (u.out || 0) * 15) / 1e6);

const tz = () => env('APP_TIMEZONE', 'Asia/Kolkata');
export const monthOf = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: tz(), year: 'numeric', month: '2-digit', day: '2-digit' }).format(t).slice(0, 7);
function nextReset(month) { // '2026-12' → { iso: '2027-01-01', label: '1 January' }
  const [y, m] = month.split('-').map(Number), d = new Date(Date.UTC(y, m, 1));
  return { iso: d.toISOString().slice(0, 10), label: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d) };
}

export const COMPLIMENTARY_PLAN = 'enterprise';
export const complimentaryEmails = () => env('COMPLIMENTARY_EMAILS').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean);
export const isComplimentary = (email) => !!email && complimentaryEmails().includes(String(email).trim().toLowerCase());
// a listed account reads as Agency whatever its stored plan is; the change is written down once in its grants
function applyComplimentary(w, owner) {
  if (isComplimentary(owner) && (planById(w.plan) || {}).id !== COMPLIMENTARY_PLAN) {
    w.plan = COMPLIMENTARY_PLAN;
    w.grants = [...(w.grants || []), { at: Date.now(), by: 'env:COMPLIMENTARY_EMAILS', plan: COMPLIMENTARY_PLAN }].slice(-20);
  }
  return w;
}

// PLT-3: a platform admin can set one account's monthly allowance (wallet.allowance); only a paid plan has a month to apply it to
const allowanceOf = (w) => { const base = (planById(w.plan) && planById(w.plan).credits.monthly) || 0; return base > 0 && Number.isFinite(w.allowance) && w.allowance >= 0 ? w.allowance : base; };

export function newWallet(now = Date.now()) {
  return { v: 1, plan: 'free', trial: { granted: planById('free').credits.trial, used: 0 }, month: monthOf(now), used: 0, extra: 0,
    tokens: { in: 0, out: 0, calls: 0 }, totals: { credits: 0, calls: 0 }, grants: [] };
}
// a new month refills the allowance and the counter; the free trial and extra credits are untouched
export function settle(w, now = Date.now()) {
  const known = planById(w.plan); if (known) w.plan = known.id; // PLT-2: a wallet saved as premium/agency becomes pro/enterprise on its next save
  // a wallet granted less than today's trial gets the difference; a larger old grant (400) is left as it is
  const trialNow = planById('free').credits.trial;
  if (w.plan === 'free' && w.trial && w.trial.granted < trialNow) w.trial.granted = trialNow;
  const m = monthOf(now);
  if (w.month !== m) { w.month = m; w.used = 0; w.tokens = { in: 0, out: 0, calls: 0 }; }
  return w;
}
export function leftOf(w) {
  const trial = Math.max(0, w.trial.granted - w.trial.used), monthly = Math.max(0, allowanceOf(w) - w.used), extra = Math.max(0, w.extra);
  return { trial: round4(trial), monthly: round4(monthly), extra: round4(extra), total: round4(trial + monthly + extra) };
}
// takes credits from the trial, then the month, then the extras; what cannot be covered is dropped, never negative
export function debit(w, credits) {
  let rest = Math.max(0, Number(credits) || 0); const l = leftOf(w);
  const t = Math.min(rest, l.trial); w.trial.used = round4(w.trial.used + t); rest -= t;
  const m = Math.min(rest, l.monthly); w.used = round4(w.used + m); rest -= m;
  const e = Math.min(rest, l.extra); w.extra = round4(w.extra - e);
  w.totals.credits = round4(w.totals.credits + credits); w.totals.calls += 1;
  return w;
}

const plain = (n) => Math.floor(n + 1e-9);
export function view(w, now = Date.now()) {
  settle(w, now);
  const plan = planById(w.plan) || planById('free'), allowance = allowanceOf(w), l = leftOf(w), paid = plan.id !== 'free';
  const reset = nextReset(w.month);
  const left = plain(l.total), exhausted = l.total < 1;
  const share = paid ? (allowance ? w.used / allowance : 1) : (w.trial.granted ? w.trial.used / w.trial.granted : 1);
  const state = exhausted ? 'exhausted' : share >= LOW_AT && l.extra < 1 ? 'low' : 'ok';
  const reason = !exhausted ? '' : paid ? 'month_used' : 'trial_used';
  const message = reason === 'trial_used' ? 'You’ve used your free trial credits. Upgrade to keep going.'
    : reason === 'month_used' ? `You’ve used this month’s credits. They reset on ${reset.label}, or you can buy extra credits.`
      : state === 'low' ? (paid ? `You’ve used most of this month’s credits. They reset on ${reset.label}.` : 'You’ve used most of your free trial credits. Upgrade to keep going.') : '';
  return {
    plan: { id: plan.id, name: plan.name, priceInr: plan.priceInr, gstInr: plan.gstInr },
    creditUsd: creditUsd(), left, state, reason, message,
    meter: { left, of: paid ? Math.max(allowance, left) : w.trial.granted, label: paid ? 'credits left' : 'free trial credits left' },
    trial: { granted: w.trial.granted, used: round4(w.trial.used), left: plain(l.trial), oneTime: true },
    monthly: paid ? { allowance, used: round4(w.used), left: plain(l.monthly), resetsOn: reset.iso, resetsLabel: reset.label } : null,
    extra: { left: plain(l.extra) },
    tokens: { ...w.tokens }, month: w.month,
    packs: EXTRA_PACKS, plans: SAAS_PLANS.map(({ id, name, priceInr, gstInr }) => ({ id, name, priceInr, gstInr })),
  };
}

/* ----- storage ----- */
// atomic: st.update re-reads and re-applies fn if another request wrote first
async function mutate(st, owner, fn) {
  st = await reach(st, owner, 'wallet'); // TEN-1: a client spends its agency's wallet through the proven link
  let out;
  const text = await st.update(WALLET + owner, (cur) => { const w = applyComplimentary(settle(parse(cur, null) || newWallet()), owner); out = fn(w); return JSON.stringify(w); });
  return { w: parse(text, null), out };
}
export async function readWallet(st, owner) { st = await reach(st, owner, 'wallet'); return applyComplimentary(settle(parse((await st.get(WALLET + owner))?.v, null) || newWallet()), owner); }
// an agency client spends the agency owner's shared wallet (the agency id is the owner's email)
export async function walletOwnerOf(st, email) {
  const users = parse((await st.get('as_users'))?.v, {}) || {}, u = users[email];
  return u && u.kind === 'client' && u.agency ? String(u.agency).toLowerCase() : email;
}

export async function creditCheck(st, email) {
  if (!creditsOn() || !email) return;
  const v = view(await readWallet(st, await walletOwnerOf(st, email)));
  if (v.state !== 'exhausted') return;
  const e = new LlmError(v.message, 402, 'credits_exhausted'); e.credits = { reason: v.reason, resetsOn: v.monthly && v.monthly.resetsOn };
  throw e;
}
export async function creditRecord(st, email, u) {
  if (!creditsOn() || !email || !u || u.byok) return;
  const credits = costUsd(u) / creditUsd();
  try {
    const owner = await walletOwnerOf(st, email);
    let crossedLow = false, crossedEmpty = false, trialLeft = 0;
    await mutate(st, owner, (w) => {
      const before = leftOf(w);
      debit(w, credits);
      const after = leftOf(w);
      w.tokens.in += u.in || 0; w.tokens.out += u.out || 0; w.tokens.calls += 1;
      if (w.plan === 'free' && before.trial > 30 && after.trial <= 30 && after.trial > 0) { crossedLow = true; trialLeft = Math.round(after.trial); }
      if (before.total > 0 && after.total <= 0) crossedEmpty = true;
    });
    if (crossedLow || crossedEmpty) {
      const { notifyHouseLifecycle } = await import('./house-hooks.js');
      if (crossedLow) notifyHouseLifecycle(null, 'credits.low', { userEmail: owner, detail: trialLeft + ' trial credits left' });
      if (crossedEmpty) notifyHouseLifecycle(null, 'credits.empty', { userEmail: owner });
    }
  } catch (e) { console.error('Credits:', e.message); }
}
// a plan that sells several client workspaces (Enterprise: 5) caps them; plans with one keep the old, uncapped behaviour
export async function workspaceCap(st, email) {
  const w = parse((await st.get(WALLET + email))?.v, null);
  const n = entitlements(isComplimentary(email) ? COMPLIMENTARY_PLAN : w && w.plan).workspaces;
  return n > 1 ? n : null;
}

// PLT-4: Enterprise holds 5 staff logins beyond the owner; plans without seats keep the old, uncapped behaviour (same rule as workspaceCap)
export async function seatCap(st, email) {
  const w = parse((await st.get(WALLET + email))?.v, null);
  const n = entitlements(isComplimentary(email) ? COMPLIMENTARY_PLAN : w && w.plan).seats;
  return n > 0 ? n : null;
}

export async function grantWallet(st, email, { plan, add, by }) {
  const { w } = await mutate(st, email, (x) => {
    if (plan) x.plan = plan;
    if (add) x.extra = round4(x.extra + add);
    x.grants = [...(x.grants || []), { at: Date.now(), by, ...(plan ? { plan } : {}), ...(add ? { add } : {}) }].slice(-20);
  });
  if (plan && plan !== 'free') {
    const { notifyHouseLifecycle } = await import('./house-hooks.js');
    notifyHouseLifecycle(null, 'plan.paid', { userEmail: email, plan });
  }
  return view(w);
}

/* ----- routes: /api/credits ----- */
export async function creditRoutes({ method, pathname, json, st, who, isStaff, HttpError }) {
  if (pathname !== '/api/credits' && !pathname.startsWith('/api/credits/')) return undefined;
  const customersOnly = () => { if (isStaff(who.role)) throw new HttpError(403, 'customers_only', 'Credits belong to a customer account.'); };
  const listOf = async (email) => parse((await st.get(REQUESTS + email))?.v, []) || [];
  if (pathname === '/api/credits' && method === 'GET') {
    customersOnly();
    const owner = await walletOwnerOf(st, who.email);
    return { ...view(await readWallet(st, owner)), enforced: creditsOn(), shared: owner !== who.email, requests: await listOf(who.email) };
  }
  if (pathname === '/api/credits/request' && method === 'POST') {
    customersOnly();
    const b = json(), kind = String(b.kind || '');
    let row;
    if (kind === 'upgrade') {
      const p = planById(String(b.plan || ''));
      if (!p || p.id === 'free') throw new HttpError(400, 'bad_plan', 'Pick Standard, Premium or Agency.');
      row = { kind, plan: p.id };
    } else if (kind === 'extra') {
      const k = EXTRA_PACKS.find((x) => x.id === String(b.pack || ''));
      if (!k) throw new HttpError(400, 'bad_pack', 'Pick one of the extra-credit packs.');
      row = { kind, pack: k.id, credits: k.credits, priceInr: k.priceInr };
    } else throw new HttpError(400, 'bad_request', 'Ask for an upgrade or extra credits.');
    row = { id: Date.now().toString(36), ...row, at: Date.now(), status: 'open', by: who.email };
    const list = [...(await listOf(who.email)), row].slice(-20);
    await st.put(REQUESTS + who.email, JSON.stringify(list), Date.now());
    return { ok: true, request: row, message: 'Request saved. Nothing was charged. We’ll contact you to switch it on.' };
  }
  if (pathname === '/api/credits/requests' && method === 'GET') {
    if (who.role !== 'admin') throw new HttpError(403, 'admin_only', 'Only an admin can see credit requests.');
    const rows = await st.listPrefix(REQUESTS);
    return { requests: rows.flatMap((r) => (parse(r.v, []) || []).filter((x) => x.status === 'open').map((x) => ({ ...x, account: r.k.slice(REQUESTS.length) }))).sort((a, b) => b.at - a.at) };
  }
  if (pathname === '/api/credits/grant' && method === 'POST') {
    if (who.role !== 'admin') throw new HttpError(403, 'admin_only', 'Only an admin can grant credits.');
    const b = json(), email = String(b.email || '').trim().toLowerCase();
    const users = parse((await st.get('as_users'))?.v, {}) || {};
    if (!email || !users[email]) throw new HttpError(404, 'no_account', 'No account with that email.');
    const asked = b.plan == null || b.plan === '' ? '' : String(b.plan), add = b.add == null || b.add === '' ? 0 : Number(b.add);
    if (asked && !planById(asked)) throw new HttpError(400, 'bad_plan', 'Plans are Free trial, Standard, Premium and Agency.');
    const plan = asked ? planById(asked).id : ''; // always stored under the current id, even when an old one (premium, agency) was sent
    if (add && (!Number.isFinite(add) || add < 1 || add > 1e6 || Math.floor(add) !== add)) throw new HttpError(400, 'bad_credits', 'Add a whole number of credits, 1 to 1,000,000.');
    if (!plan && !add) throw new HttpError(400, 'bad_request', 'Give a plan, a number of credits to add, or both.');
    return { ok: true, email, ...(await grantWallet(st, email, { plan, add, by: who.email })) };
  }
  return undefined;
}
