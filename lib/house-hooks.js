// Platform lifecycle hooks -> House workspace CRM.
// When HOUSE_WORKSPACE_EMAIL is set in .env, platform events (signup, activation, low/empty credits, paid plan)
// upsert the user as a lead in that house workspace's CRM, update stage & tags, and emit workflow trigger events.
// Always no-op when HOUSE_WORKSPACE_EMAIL is unset, never crashes, and never blocks user-facing requests.
import { isEmail } from './text.js';

const parse = (v, d) => { try { return v == null ? d : (JSON.parse(v) ?? d); } catch { return d; } };
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export const HOUSE_EVENTS = ['app.signup', 'app.activated', 'credits.low', 'credits.empty', 'plan.paid'];

export function houseWorkspaceEmail() {
  const e = String(process.env.HOUSE_WORKSPACE_EMAIL || '').trim().toLowerCase();
  return isEmail(e) ? e : '';
}

const EVENT_SPEC = {
  'app.signup':    { stage: 'Signed up',     tag: 'app:signed-up',  status: null,        note: 'Signed up on AIdentify' },
  'app.activated': { stage: 'Activated',     tag: 'app:activated',  status: 'Qualified', note: 'Activated workspace (widget / first AI reply)' },
  'credits.low':   { stage: null,            tag: 'credits:low',    status: null,        note: 'Trial credits running low (<=30 left)' },
  'credits.empty': { stage: 'Credits empty', tag: 'credits:empty',  status: null,        note: 'Credits exhausted (0 left)' },
  'plan.paid':     { stage: 'Paid',          tag: 'app:paid',       status: 'Converted', note: 'Upgraded to a paid plan' },
};

// Stage names differ per workspace (the house pipeline uses e.g. "Signed Up (Not Activated)"), so each event's
// stage is matched against the workspace's own stages, case-insensitively and by keyword. The canonical name
// above is used only when no stage is a close match. Order matters: "not activated" is a signed-up stage.
const STAGE_RULES = {
  'app.signup':    { exact: ['signed up', 'signup', 'signed up (not activated)'], all: [['signed', 'up'], ['signup'], ['registered']], none: [] },
  'app.activated': { exact: ['activated', 'activated (trial)'], all: [['activated'], ['activation']], none: ['not activated', 'not yet activated', 'unactivated'] },
  'credits.empty': { exact: ['credits empty', 'credits low / empty', 'credits low'], all: [['credit']], none: [] },
  'plan.paid':     { exact: ['paid', 'paid customer'], all: [['paid'], ['customer'], ['paying']], none: ['unpaid', 'not paid'] },
};
const stageKey = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
export function resolveHouseStage(event, stages) {
  const spec = EVENT_SPEC[event];
  if (!spec || !spec.stage) return null;
  const list = (Array.isArray(stages) ? stages : []).map((s) => String(s ?? '').trim()).filter(Boolean);
  const rules = STAGE_RULES[event];
  if (!list.length || !rules) return spec.stage;
  const canon = stageKey(spec.stage);
  const same = list.find((s) => stageKey(s) === canon);
  if (same) return same;
  for (const want of rules.exact) { const hit = list.find((s) => stageKey(s) === want); if (hit) return hit; }
  let close = null;
  for (const words of rules.all) { // earlier keyword groups win, wherever the stage sits in the pipeline
    close = list.find((s) => { const k = stageKey(s); return !rules.none.some((w) => k.includes(w)) && words.every((w) => k.includes(w)); });
    if (close) break;
  }
  return close || spec.stage;
}
function firstStage(stages) {
  const list = (Array.isArray(stages) ? stages : []).map((s) => String(s ?? '').trim()).filter(Boolean);
  return list[0] || '';
}

function crmOf(data) {
  data.agents = Array.isArray(data.agents) ? data.agents : [];
  let a = data.agents.find((x) => x && x.kind === 'crm');
  if (!a) {
    a = { id: data.agents.reduce((m, x) => Math.max(m, Number(x && x.id) || 0), 0) + 1, name: 'CRM', kind: 'crm', db: { lead: [], task: [], deal: [] } };
    data.agents.push(a);
  }
  a.db = a.db && typeof a.db === 'object' ? a.db : {};
  a.db.lead = Array.isArray(a.db.lead) ? a.db.lead : [];
  return a;
}

export async function emitHouseLifecycle(rawSt, event, payload = {}) {
  const houseEmail = houseWorkspaceEmail();
  if (!houseEmail) return { skipped: true, reason: 'unset' };
  if (!EVENT_SPEC[event]) return { skipped: true, reason: 'unknown_event' };

  const userEmail = String(payload.userEmail || '').trim().toLowerCase();
  if (!isEmail(userEmail)) return { skipped: true, reason: 'bad_user_email' };
  if (userEmail === houseEmail) return { skipped: true, reason: 'self' };

  // Obtain a store scoped to the house workspace (using root system store when available)
  const { store, withDataLock } = await import('./backend.js');
  const { systemStore } = await import('./tenancy.js');
  const st = rawSt && typeof rawSt.forTenant === 'function'
    ? rawSt.forTenant(houseEmail, 'house lifecycle')
    : systemStore(await store(), 'house lifecycle').forTenant(houseEmail, 'house lifecycle');

  const spec = EVENT_SPEC[event];
  const now = Date.now();
  const key = 'as_data:' + houseEmail;

  // Read user record if name/profile not passed
  let name = clip(payload.name || '', 120);
  let phone = clip(payload.phone || payload.profile?.phone || '', 28);
  let company = clip(payload.company || payload.profile?.business || payload.profile?.biz || '', 120);
  const { cleanSignupUtm } = await import('./ghl-lead.js');
  let utm = cleanSignupUtm(payload.utm);
  {
    try {
      const users = parse((await st.get('as_users'))?.v, {}) || {};
      const u = users[userEmail];
      if (u) {
        if (!name) name = clip(u.name || '', 120);
        if (!phone) phone = clip(u.profile?.phone || '', 28);
        if (!company) company = clip(u.profile?.business || u.profile?.biz || '', 120);
        if (!Object.keys(utm).length) utm = cleanSignupUtm(u.utm);
      }
    } catch { /* best-effort enrichment */ }
  }

  const parts = name ? name.split(/\s+/) : [];
  const firstName = parts.shift() || userEmail.split('@')[0].slice(0, 60);
  const lastName = parts.join(' ');

  const res = await withDataLock(houseEmail, async () => {
    const data = parse((await st.get(key))?.v, null) || { agents: [] };
    const a = crmOf(data);
    const leads = a.db.lead;
    const stages = a.db.stages;
    const target = resolveHouseStage(event, stages);
    let lead = leads.find((l) => l && l.email && String(l.email).toLowerCase() === userEmail);
    let isNew = false;

    if (!lead) {
      isNew = true;
      const id = leads.reduce((m, x) => Math.max(m, Number(x && x.id) || 0), 0) + 1;
      lead = {
        id,
        first_name: firstName,
        last_name: lastName,
        email: userEmail,
        phone,
        company,
        source: 'App signup',
        status: spec.status || 'New',
        // a new lead starts in the event's stage, or (credits.low, which sets no stage) in the first stage
        stage: target || firstStage(stages) || 'Signed up',
        score: '',
        tags: [],
        consent: 'Given',
        notes: '',
        at: now,
        upd: now,
        hist: [],
        house_events: {},
      };
      leads.unshift(lead);
    } else {
      if (!lead.first_name && firstName) lead.first_name = firstName;
      if (!lead.last_name && lastName) lead.last_name = lastName;
      if (!lead.phone && phone) lead.phone = phone;
      if (!lead.company && company) lead.company = company;
    }

    // Idempotency: don't re-emit the same lifecycle event for the same user (except plan.paid for a new plan)
    lead.house_events = lead.house_events && typeof lead.house_events === 'object' ? lead.house_events : {};
    const eventKey = event === 'plan.paid' && payload.plan ? event + ':' + payload.plan : event;
    if (lead.house_events[eventKey]) {
      return { skipped: true, reason: 'already_emitted', leadId: lead.id };
    }
    lead.house_events[eventKey] = now;

    const addTags = [spec.tag];
    if (event === 'plan.paid' && payload.plan) addTags.push('plan:' + clip(payload.plan, 30));
    if (Object.keys(utm).length) {
      const previous = lead.utm && typeof lead.utm === 'object' ? lead.utm : {};
      // Signup is a new touch. Later lifecycle events only fill missing attribution, so they do not undo a newer form submission.
      if (event === 'app.signup' || !Object.keys(previous).length) {
        const next = event === 'app.signup' ? { ...utm } : { ...previous, ...utm };
        if (JSON.stringify(previous) !== JSON.stringify(next)) {
          const touches = Array.isArray(lead.utm_history) ? lead.utm_history : [];
          if (!touches.length && Object.keys(previous).length) touches.push({ at: lead.at || now, utm: { ...previous } });
          touches.push({ at: now, utm: { ...next } });
          lead.utm_history = touches.slice(-20);
          if (!lead.first_touch) lead.first_touch = { at: Object.keys(previous).length ? (lead.at || now) : now, source: previous.utm_source || utm.utm_source || 'App signup', utm: { ...(Object.keys(previous).length ? previous : next) } };
          lead.last_touch = { at: now, source: utm.utm_source || 'App signup', utm: { ...next } };
          lead.utm = next;
        }
      }
      if (utm.utm_content) addTags.push(('utm:' + utm.utm_content).replace(/[^a-z0-9:_\- ]/gi, '').slice(0, 40));
      if (utm.utm_source) addTags.push(('utm_source:' + utm.utm_source).replace(/[^a-z0-9:_\- ]/gi, '').slice(0, 40));
      if (utm.utm_campaign) addTags.push(('utm_campaign:' + utm.utm_campaign).replace(/[^a-z0-9:_\- ]/gi, '').slice(0, 40));
    }
    lead.tags = Array.isArray(lead.tags) ? lead.tags : [];
    const seen = new Set(lead.tags.map((t) => String(t).toLowerCase()));
    for (const t of addTags) {
      if (!t || seen.has(t.toLowerCase())) continue;
      if (lead.tags.length >= 20 && /^(app:|utm|utm_source:|utm_campaign:)/.test(t)) {
        // Make room from imported GoHighLevel tags or older attribution tags.
        let i = lead.tags.findIndex((x) => String(x).toLowerCase().startsWith('ghl:'));
        if (i < 0) i = lead.tags.findIndex((x) => /^utm(_source|_campaign)?:/.test(String(x)) && !addTags.some((a) => a.toLowerCase() === String(x).toLowerCase()));
        if (i >= 0) { seen.delete(String(lead.tags[i]).toLowerCase()); lead.tags.splice(i, 1); }
      }
      seen.add(t.toLowerCase()); lead.tags.push(t);
    }
    lead.tags = lead.tags.slice(0, 20);

    const prevStage = lead.stage || '';
    if (target) lead.stage = target;
    if (spec.status) lead.status = spec.status;
    lead.upd = now;
    const detail = payload.detail ? spec.note + ' (' + clip(payload.detail, 120) + ')' : spec.note;
    (lead.hist ||= []).push({ at: now, t: detail });

    data.rev = (Number(data.rev) || 0) + 1;
    await st.put(key, JSON.stringify(data), now);
    return { skipped: false, leadId: lead.id, isNew, prevStage, newStage: lead.stage, addedTags: addTags };
  });

  if (res.skipped) return res;

  try {
    const { emitCrmEvent } = await import('./workflows.js');
    await emitCrmEvent(st, houseEmail, { type: event, lead_id: res.leadId, source: 'house', plan: payload.plan || '' });
    if (res.isNew) await emitCrmEvent(st, houseEmail, { type: 'lead.created', lead_id: res.leadId, source: 'App signup' });
    if (res.newStage && res.newStage !== res.prevStage) {
      await emitCrmEvent(st, houseEmail, { type: 'stage.changed', lead_id: res.leadId, from: res.prevStage, to: res.newStage, source: 'house' });
    }
    for (const tag of res.addedTags) {
      await emitCrmEvent(st, houseEmail, { type: 'tag.added', lead_id: res.leadId, tag, source: 'house' });
    }
  } catch (e) {
    console.error('[house-hook] emitCrmEvent', event, e.message);
  }

  return { ok: true, event, leadId: res.leadId, isNew: res.isNew };
}

// Non-blocking fire-and-forget wrapper for request handlers.
export function notifyHouseLifecycle(rawSt, event, payload = {}) {
  if (!houseWorkspaceEmail()) return;
  Promise.resolve()
    .then(() => emitHouseLifecycle(rawSt, event, payload))
    .catch((e) => console.error('[house-hook]', event, e?.message || e));
}
