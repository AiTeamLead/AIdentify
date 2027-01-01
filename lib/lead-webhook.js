// Signed inbound lead webhook: POST /api/webhooks/leads/:token
// Per-workspace secret token lets external forms (GoHighLevel, Meta Instant Forms, Zapier/Make, custom sites)
// push leads directly into the workspace CRM with dedupe/upsert, UTM tags, consent flags, and workflow triggers.
import crypto from 'node:crypto';
import { reach } from './tenancy.js';
import { isEmail, noTrailingSlash } from './text.js';

const WH_KEY = (email) => 'as_leadwh:' + email;
const TOK_KEY = (token) => 'as_leadwh_tok:' + token;
const TOKEN_RE = /^[a-f0-9]{32,64}$/;
const parse = (v, d) => { try { return v == null ? d : (JSON.parse(v) ?? d); } catch { return d; } };
const clip = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const digits = (s) => String(s || '').replace(/\D/g, '');
const cleanUtm = (s) => String(s ?? '').trim().replace(/[^a-z0-9_.\-+ ]/gi, '').slice(0, 60);
const normTag = (s) => String(s ?? '').trim().replace(/[^a-z0-9:_\- ]/gi, '').slice(0, 40);

const hits = new Map();
function rateLimit(key, max, HttpError) {
  if (String(process.env.RATE_LIMIT || '').toLowerCase() === 'off') return;
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < 60000);
  if (list.length >= max) throw new HttpError(429, 'rate_limited', 'Too many webhook requests. Wait a minute and try again.');
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) hits.clear();
}

function appOrigin(headers = {}) {
  const set = String(process.env.APP_URL || '').trim();
  if (set) return noTrailingSlash(set);
  const host = headers.host || 'localhost:3000';
  const proto = String(headers['x-forwarded-proto'] || (/^(localhost|127\.)/.test(host) ? 'http' : 'https')).split(',')[0].trim();
  return proto + '://' + host;
}

export async function getLeadWebhook(st, email, headers = {}) {
  let row = parse((await st.get(WH_KEY(email)))?.v, null);
  if (!row || !TOKEN_RE.test(row.token || '')) {
    row = await rotateLeadWebhook(st, email);
  }
  return {
    token: row.token,
    url: appOrigin(headers) + '/api/webhooks/leads/' + row.token,
    createdAt: row.createdAt || Date.now(),
    rotatedAt: row.rotatedAt || null,
  };
}

export async function rotateLeadWebhook(st, email) {
  const prev = parse((await st.get(WH_KEY(email)))?.v, null);
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const row = { token, createdAt: prev?.createdAt || now, rotatedAt: prev ? now : null };
  await st.put(WH_KEY(email), JSON.stringify(row), now);
  await st.put(TOK_KEY(token), JSON.stringify({ email }), now);
  if (prev?.token && TOKEN_RE.test(prev.token) && prev.token !== token) {
    if (st.del) await st.del(TOK_KEY(prev.token));
    else await st.put(TOK_KEY(prev.token), null, now);
  }
  return row;
}

export async function forgetLeadWebhook(st, email) {
  const prev = parse((await st.get(WH_KEY(email)))?.v, null);
  const now = Date.now();
  if (prev?.token && TOKEN_RE.test(prev.token)) {
    if (st.del) await st.del(TOK_KEY(prev.token));
    else await st.put(TOK_KEY(prev.token), null, now);
  }
  if (st.del) await st.del(WH_KEY(email));
  else await st.put(WH_KEY(email), null, now);
}

function parseBoolFlag(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'boolean') return v;
  const s = String(v).trim().toLowerCase();
  if (['true', 'yes', 'y', '1', 'on', 'given', 'opted_in', 'opted-in', 'agreed', 'subscribed'].includes(s)) return true;
  if (['false', 'no', 'n', '0', 'off', 'opted_out', 'opted-out', 'opt_out', 'opt-out', 'unsubscribed', 'stop'].includes(s)) return false;
  return null;
}

export function parseWebhookBody(rawBody, contentType = '') {
  const text = String(rawBody || '').trim();
  if (!text) return {};
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('application/x-www-form-urlencoded') || (!ct.includes('json') && !text.startsWith('{') && !text.startsWith('[') && text.includes('='))) {
    const out = {};
    for (const [k, v] of new URLSearchParams(text)) {
      if (k in out) out[k] = Array.isArray(out[k]) ? [...out[k], v] : [out[k], v];
      else out[k] = v;
    }
    return out;
  }
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return null;
  }
}

function pickField(sources, keys) {
  for (const obj of sources) {
    if (!obj || typeof obj !== 'object') continue;
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') return obj[k];
      const hit = Object.keys(obj).find((ok) => ok.toLowerCase() === k.toLowerCase());
      if (hit && obj[hit] !== undefined && obj[hit] !== null && String(obj[hit]).trim() !== '') return obj[hit];
    }
  }
  return '';
}

export function normalizeWebhookPayload(payload, query) {
  const root = payload && typeof payload === 'object' ? payload : {};
  const contact = root.contact && typeof root.contact === 'object' ? root.contact : null;
  const customData = root.customData && typeof root.customData === 'object' ? root.customData : null;
  const attribution = (root.attributionSource && typeof root.attributionSource === 'object' ? root.attributionSource : null)
    || (contact?.attributionSource && typeof contact.attributionSource === 'object' ? contact.attributionSource : null);
  const sources = [root, customData, contact, attribution].filter(Boolean);

  const firstRaw = clip(pickField(sources, ['first_name', 'firstName', 'firstname']), 80);
  const lastRaw = clip(pickField(sources, ['last_name', 'lastName', 'lastname']), 80);
  const fullRaw = clip(pickField(sources, ['name', 'full_name', 'fullName', 'contact_name']), 120);
  let first_name = firstRaw, last_name = lastRaw;
  if (!first_name && fullRaw) {
    const parts = fullRaw.split(/\s+/);
    first_name = parts.shift() || '';
    if (!last_name && parts.length) last_name = parts.join(' ');
  }

  const emailRaw = String(pickField(sources, ['email', 'email_address', 'emailAddress']) || '').trim().toLowerCase();
  const phoneRaw = clip(pickField(sources, ['phone', 'phone_number', 'phoneNumber', 'mobile', 'whatsapp', 'whatsapp_number']), 28);
  const company = clip(pickField(sources, ['company', 'company_name', 'companyName', 'business_name', 'businessName', 'EB Business Type', 'business_type', 'businessType']), 120);
  const notesRaw = clip(pickField(sources, ['notes', 'message', 'comments', 'EB Use Case', 'use_case', 'useCase']), 1500);

  const q = (k) => (query && typeof query.get === 'function' ? String(query.get(k) || '') : '');
  const utm = {
    utm_source: cleanUtm(pickField(sources, ['utm_source', 'utmSource']) || q('utm_source')),
    utm_medium: cleanUtm(pickField(sources, ['utm_medium', 'utmMedium']) || q('utm_medium')),
    utm_campaign: cleanUtm(pickField(sources, ['utm_campaign', 'utmCampaign', 'campaign']) || q('utm_campaign')),
    utm_content: cleanUtm(pickField(sources, ['utm_content', 'utmContent']) || q('utm_content')),
    utm_term: cleanUtm(pickField(sources, ['utm_term', 'utmTerm']) || q('utm_term')),
  };

  const sourceRaw = clip(pickField(sources, ['source', 'lead_source', 'leadSource']) || utm.utm_source || 'Webhook', 60);

  const emailConsentFlag = parseBoolFlag(pickField(sources, ['marketing_consent', 'email_consent', 'emailConsent', 'marketingConsent', 'consent', 'terms_and_conditions', 'termsAndConditions', 'opt_in', 'optIn']));
  const waConsentFlag = parseBoolFlag(pickField(sources, ['whatsapp_opt_in', 'whatsappOptIn', 'whatsapp_consent', 'whatsappConsent', 'wa_opt_in', 'waOptIn']));

  const extraTags = [];
  const rawTags = pickField(sources, ['tags']);
  if (Array.isArray(rawTags)) extraTags.push(...rawTags);
  else if (typeof rawTags === 'string' && rawTags.trim()) extraTags.push(...rawTags.split(','));
  if (utm.utm_content) extraTags.push('utm:' + utm.utm_content);
  if (utm.utm_source) extraTags.push('utm_source:' + utm.utm_source);
  if (utm.utm_campaign) extraTags.push('utm_campaign:' + utm.utm_campaign);
  extraTags.push('source:webhook');
  if (waConsentFlag === true) extraTags.push('wa:optin');

  // Collect extra/custom fields safely
  const known = new Set([
    'name', 'full_name', 'fullname', 'contact_name', 'first_name', 'firstname', 'last_name', 'lastname',
    'email', 'email_address', 'emailaddress', 'phone', 'phone_number', 'phonenumber', 'mobile', 'whatsapp', 'whatsapp_number',
    'company', 'company_name', 'companyname', 'business_name', 'businessname', 'notes', 'message', 'comments',
    'source', 'lead_source', 'leadsource', 'tags', 'contact', 'customdata', 'attributionsource',
    'utm_source', 'utmsource', 'utm_medium', 'utmmedium', 'utm_campaign', 'utmcampaign', 'utm_content', 'utmcontent', 'utm_term', 'utmterm',
    'marketing_consent', 'email_consent', 'emailconsent', 'marketingconsent', 'consent', 'terms_and_conditions', 'termsandconditions', 'opt_in', 'optin',
    'whatsapp_opt_in', 'whatsappoptin', 'whatsapp_consent', 'whatsappconsent', 'wa_opt_in', 'waoptin',
  ]);
  const extra = {};
  for (const obj of [root, customData].filter(Boolean)) {
    for (const [k, v] of Object.entries(obj)) {
      if (known.has(k.toLowerCase()) || v === undefined || v === null || v === '' || typeof v === 'object') continue;
      if (Object.keys(extra).length >= 25) break;
      extra[clip(k, 60)] = clip(v, 300);
    }
  }

  return {
    first_name,
    last_name,
    email: emailRaw,
    phone: phoneRaw,
    company,
    notes: notesRaw,
    source: sourceRaw,
    utm,
    emailConsentFlag,
    waConsentFlag,
    tags: [...new Set(extraTags.map(normTag).filter(Boolean))].slice(0, 20),
    extra,
  };
}

function phoneKey(p) {
  const d = digits(p);
  if (d.length < 7) return '';
  return d.length > 10 ? d.slice(-10) : d;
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

export async function handleInboundLeadWebhook({ token, rawBody, contentType, query, ip, st, withDataLock, HttpError }) {
  if (!TOKEN_RE.test(String(token || ''))) throw new HttpError(404, 'not_found', 'Webhook not found.');
  rateLimit('leadwh:ip:' + (ip || 'unknown'), 60, HttpError);
  rateLimit('leadwh:tok:' + token, 120, HttpError);

  const hit = parse((await st.get(TOK_KEY(token)))?.v, null);
  if (!hit?.email) throw new HttpError(404, 'not_found', 'Webhook not found.');
  const ownerEmail = hit.email;
  const scopedSt = await reach(st, ownerEmail, 'lead webhook');

  const parsed = parseWebhookBody(rawBody, contentType);
  if (parsed === null) throw new HttpError(400, 'bad_json', 'Request body is not valid JSON.');

  const leadIn = normalizeWebhookPayload(parsed, query);
  if (leadIn.email && !isEmail(leadIn.email)) throw new HttpError(400, 'bad_request', 'email is not a valid email address.');
  if (leadIn.phone && !/^\+?[0-9 ()\-.]{6,28}$/.test(leadIn.phone)) throw new HttpError(400, 'bad_request', 'phone is not a valid phone number.');
  if (!leadIn.email && !leadIn.phone) throw new HttpError(400, 'bad_request', 'Provide at least an email or a phone number.');

  if (!leadIn.first_name) {
    leadIn.first_name = leadIn.email ? leadIn.email.split('@')[0].slice(0, 60) : clip(leadIn.phone, 40);
  }

  const key = 'as_data:' + ownerEmail;
  const now = Date.now();
  const out = await withDataLock(ownerEmail, async () => {
    const data = parse((await scopedSt.get(key))?.v, null) || { agents: [] };
    const a = crmOf(data);
    const leads = a.db.lead;
    const pk = phoneKey(leadIn.phone);
    let existing = leads.find((l) => l && (
      (leadIn.email && l.email && String(l.email).toLowerCase() === leadIn.email) ||
      (pk && l.phone && phoneKey(l.phone) === pk)
    ));

    const mergeTags = (cur = [], add = []) => {
      const seen = new Set(cur.map((t) => String(t).toLowerCase()));
      const res = [...cur];
      for (const t of add) {
        if (!seen.has(t.toLowerCase())) { seen.add(t.toLowerCase()); res.push(t); }
      }
      return res.slice(0, 20);
    };

    const utmClean = Object.fromEntries(Object.entries(leadIn.utm).filter(([, v]) => v));
    let isNew = false;

    if (existing) {
      if (!existing.first_name && leadIn.first_name) existing.first_name = leadIn.first_name;
      if (!existing.last_name && leadIn.last_name) existing.last_name = leadIn.last_name;
      if (!existing.email && leadIn.email) existing.email = leadIn.email;
      if (!existing.phone && leadIn.phone) existing.phone = leadIn.phone;
      if (!existing.company && leadIn.company) existing.company = leadIn.company;
      if (leadIn.notes) existing.notes = existing.notes ? clip(existing.notes + '\n' + leadIn.notes, 2000) : leadIn.notes;
      existing.tags = mergeTags(existing.tags || [], leadIn.tags);
      // Consent: never overwrite an existing 'Opted out' back to 'Given' via webhook
      if (existing.consent !== 'Opted out') {
        if (leadIn.emailConsentFlag === true) existing.consent = 'Given';
        else if (leadIn.emailConsentFlag === false) existing.consent = 'Opted out';
      }
      if (leadIn.emailConsentFlag !== null) existing.email_consent = leadIn.emailConsentFlag;
      if (leadIn.waConsentFlag !== null && existing.consent !== 'Opted out') existing.whatsapp_opt_in = leadIn.waConsentFlag;
      if (Object.keys(utmClean).length) existing.utm = { ...(existing.utm || {}), ...utmClean };
      if (Object.keys(leadIn.extra).length) existing.webhook_fields = { ...(existing.webhook_fields || {}), ...leadIn.extra };
      existing.upd = now;
      (existing.hist ||= []).push({ at: now, t: 'Updated via inbound lead webhook' + (utmClean.utm_content ? ' (' + utmClean.utm_content + ')' : '') });
    } else {
      isNew = true;
      const stageList = (Array.isArray(a.db.stages) ? a.db.stages : []).map((s) => String(s ?? '').trim()).filter(Boolean);
      const stages = stageList.length ? stageList : ['New lead'];
      const id = leads.reduce((m, x) => Math.max(m, Number(x && x.id) || 0), 0) + 1;
      existing = {
        id,
        first_name: leadIn.first_name,
        last_name: leadIn.last_name,
        email: leadIn.email,
        phone: leadIn.phone,
        company: leadIn.company,
        source: leadIn.source,
        status: 'New',
        stage: stages[0],
        score: '',
        tags: leadIn.tags,
        consent: leadIn.emailConsentFlag === true ? 'Given' : leadIn.emailConsentFlag === false ? 'Opted out' : 'Unknown',
        ...(leadIn.emailConsentFlag !== null ? { email_consent: leadIn.emailConsentFlag } : {}),
        ...(leadIn.waConsentFlag !== null ? { whatsapp_opt_in: leadIn.waConsentFlag } : {}),
        ...(Object.keys(utmClean).length ? { utm: utmClean } : {}),
        ...(Object.keys(leadIn.extra).length ? { webhook_fields: leadIn.extra } : {}),
        notes: leadIn.notes,
        at: now,
        upd: now,
        hist: [{ at: now, t: 'Created via inbound lead webhook' + (utmClean.utm_content ? ' (' + utmClean.utm_content + ')' : '') }],
      };
      leads.unshift(existing);
    }

    data.rev = (Number(data.rev) || 0) + 1;
    await scopedSt.put(key, JSON.stringify(data), now);
    return { lead: existing, isNew };
  });

  // Fire the same workflow events as native funnels
  try {
    const { emitCrmEvent } = await import('./workflows.js');
    await emitCrmEvent(scopedSt, ownerEmail, { type: 'form.submitted', lead_id: out.lead.id, source: leadIn.source });
    if (out.isNew) await emitCrmEvent(scopedSt, ownerEmail, { type: 'lead.created', lead_id: out.lead.id, source: leadIn.source });
  } catch (e) {
    console.error('[lead-webhook] emitCrmEvent:', e.message);
  }

  return { ok: true, id: out.lead.id, created: out.isNew, updated: !out.isNew };
}
