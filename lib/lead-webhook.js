// Signed inbound lead webhook: POST /api/webhooks/leads/:token
// Per-workspace secret token lets external forms (GoHighLevel, Meta Instant Forms, Zapier/Make, custom sites)
// push leads directly into the workspace CRM with dedupe/upsert, UTM tags, consent flags, and workflow triggers.
import crypto from 'node:crypto';
import { reach } from './tenancy.js';
import { isEmail, noTrailingSlash } from './text.js';
import { UTM_KEYS, FIELDS, isObj, asObj, customEntries, valueText, customValue, scalarUtm, attributionUtm, isAIdentifySubmission, isGhlPayload, checkboxFlag, normalizeIndianPhone } from './ghl-lead.js';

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

export function normalizeWebhookPayload(payload, query, options = {}) {
  const root = payload && typeof payload === 'object' ? payload : {};
  const contact = isObj(root.contact) ? root.contact : null;
  const customData = asObj(root.customData) || asObj(root.custom_data);
  const firstAttribution = asObj(root.attributionSource) || asObj(root.attribution_source) || asObj(contact?.attributionSource) || asObj(contact?.attribution_source);
  const lastAttribution = asObj(root.lastAttributionSource) || asObj(root.last_attribution_source) || asObj(contact?.lastAttributionSource) || asObj(contact?.last_attribution_source);
  const attribution = firstAttribution || lastAttribution;
  const customFields = { ...customEntries(contact?.customFields), ...customEntries(root.custom_fields), ...customEntries(root.customFields) };
  const sources = [root, customData, contact, attribution].filter(Boolean);
  const fieldSources = [root, customData, customFields, contact].filter(Boolean);
  const ghl = isGhlPayload(root) || (contact ? isGhlPayload(contact) : false);

  const str = (list, keys) => {
    for (const obj of list) {
      if (!obj || typeof obj !== 'object') continue;
      for (const k of keys) {
        const hit = obj[k] !== undefined ? k : Object.keys(obj).find((ok) => ok.toLowerCase() === k.toLowerCase());
        const v = hit ? obj[hit] : undefined;
        if (v !== undefined && v !== null && typeof v !== 'object' && String(v).trim() !== '') return v;
      }
    }
    return '';
  };

  const firstRaw = clip(str(sources, ['first_name', 'firstName', 'firstname']), 80);
  const lastRaw = clip(str(sources, ['last_name', 'lastName', 'lastname']), 80);
  const fullRaw = clip(str([root, customData, contact].filter(Boolean), ['name', 'full_name', 'fullName', 'contact_name', 'contactName']), 120);
  let first_name = firstRaw, last_name = lastRaw;
  if (!first_name && fullRaw) {
    const parts = fullRaw.split(/\s+/);
    first_name = parts.shift() || '';
    if (!last_name && parts.length) last_name = parts.join(' ');
  }

  const contactSources = [root, customData, customFields, contact].filter(Boolean);
  const emailRaw = valueText(pickField(contactSources, ['email', 'email_address', 'emailAddress'])).toLowerCase();
  let phoneInput = pickField(contactSources, ['phone', 'phone_number', 'phoneNumber', 'mobile', 'whatsapp', 'whatsapp_number']);
  if (!phoneInput) phoneInput = customValue(contactSources, ['WhatsApp number']) || '';
  const phoneRaw = clip(typeof phoneInput === 'object' ? '[object Object]' : phoneInput, 28);
  const country = valueText(root.country || contact?.country || '');

  const business_type = clip(valueText(customValue(fieldSources, FIELDS.business)), 120);
  const use_case = clip(valueText(customValue(fieldSources, FIELDS.useCase)), 1500);
  const heard_from = clip(valueText(customValue(fieldSources, FIELDS.heard)), 300);
  const company = clip(str(fieldSources, ['company', 'company_name', 'companyName', 'business_name', 'businessName']) || business_type, 120);
  const notesRaw = clip(str(sources, ['notes', 'message', 'comments']) || use_case, 1500);

  const q = (k) => (query && typeof query.get === 'function' ? String(query.get(k) || '') : '');
  const direct = {};
  for (const k of UTM_KEYS) {
    const camel = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    const keys = k === 'utm_campaign' ? [k, camel, 'campaign'] : [k, camel];
    const v = scalarUtm(str([root, customData, customFields, contact].filter(Boolean), keys));
    if (v) direct[k] = v;
  }
  const lastUtm = attributionUtm(lastAttribution);
  const firstUtm = attributionUtm(firstAttribution);
  const attributed = Object.keys(lastUtm).length ? lastUtm : firstUtm;
  const utm = {};
  for (const k of UTM_KEYS) utm[k] = direct[k] || attributed[k] || cleanUtm(q(k));

  const sourceRaw = clip(str(sources, ['source', 'lead_source', 'leadSource']) || utm.utm_source || str(contactSources, ['contact_source']) || 'Webhook', 60);

  let emailConsentFlag = null;
  const consentRaw = pickField(contactSources, ['marketing_consent', 'email_consent', 'emailConsent', 'marketingConsent', 'consent', 'terms_and_conditions', 'termsAndConditions', 'opt_in', 'optIn']);
  if (consentRaw !== '') {
    emailConsentFlag = parseBoolFlag(consentRaw);
    if (emailConsentFlag === null) {
      const t = valueText(consentRaw);
      if (Array.isArray(consentRaw) || /^(i agree|agree|accepted|terms_and_conditions)\b/i.test(t)) emailConsentFlag = checkboxFlag(consentRaw);
    }
  } else {
    emailConsentFlag = checkboxFlag(customValue(fieldSources, FIELDS.consent));
  }
  const currentAttribution = [lastAttribution, firstAttribution].find((a) => a && Object.keys(a).length);
  const house = String(process.env.HOUSE_WORKSPACE_EMAIL || '').trim().toLowerCase();
  const houseReceiver = !options.ownerEmail || !house || options.ownerEmail.toLowerCase() === house;
  // Our form has a required email-consent checkbox, which HighLevel does not always include in the standard payload.
  if (emailConsentFlag === null && houseReceiver && isAIdentifySubmission(root, currentAttribution)) emailConsentFlag = true;
  const dnd = root.dnd ?? contact?.dnd;
  if (ghl && dnd === true) emailConsentFlag = false;

  const waRaw = customValue(fieldSources, FIELDS.whatsapp);
  let waConsentFlag = checkboxFlag(waRaw);
  if (Array.isArray(waRaw) && waRaw.length === 0) waConsentFlag = null;

  const extraTags = [];
  const addItems = [];
  if (utm.utm_content) addItems.push('utm:' + utm.utm_content);
  if (utm.utm_source) addItems.push('utm_source:' + utm.utm_source);
  if (utm.utm_campaign) addItems.push('utm_campaign:' + utm.utm_campaign);
  addItems.push('source:webhook');
  if (waConsentFlag === true) addItems.push('wa:optin');

  const rawTags = pickField([root, customData, contact, attribution].filter(Boolean), ['tags']);
  if (Array.isArray(rawTags)) extraTags.push(...rawTags.map(valueText));
  else if (typeof rawTags === 'string' && rawTags.trim()) extraTags.push(...rawTags.split(','));
  const importedTags = extraTags.map(normTag).filter(Boolean);
  const externalTags = ghl
    ? importedTags.map((t) => /^ghl:/i.test(t) ? normTag(t) : normTag('ghl:' + t))
    : importedTags;
  const tags = ghl ? [...addItems.map(normTag), ...externalTags] : [...importedTags, ...addItems.map(normTag)];

  // Collect extra/custom fields safely
  const known = new Set([
    'name', 'full_name', 'fullname', 'contact_name', 'first_name', 'firstname', 'last_name', 'lastname',
    'email', 'email_address', 'emailaddress', 'phone', 'phone_number', 'phonenumber', 'mobile', 'whatsapp', 'whatsapp_number',
    'company', 'company_name', 'companyname', 'business_name', 'businessname', 'notes', 'message', 'comments',
    'source', 'lead_source', 'leadsource', 'tags', 'contact', 'customdata', 'attributionsource', 'lastattributionsource', 'last_attribution_source', 'attribution_source', 'customfields', 'custom_fields', 'whatsapp opt-in',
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
    tags: [...new Set(tags.filter(Boolean))].slice(0, 20),
    ghl,
    importedTags: ghl ? importedTags.filter((t) => !/^ghl:/i.test(t)) : [],
    attributionTouch: !Object.keys(direct).length && Object.keys(attributed).length > 0,
    country,
    use_case,
    details: Object.fromEntries(Object.entries({ business_type, use_case, heard_from }).filter(([, v]) => v)),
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

  const leadIn = normalizeWebhookPayload(parsed, query, { ownerEmail });
  if (leadIn.email && !isEmail(leadIn.email)) throw new HttpError(400, 'bad_request', 'email is not a valid email address.');
  if (leadIn.phone && !/^\+?[0-9 ()\-.]{6,28}$/.test(leadIn.phone)) throw new HttpError(400, 'bad_request', 'phone is not a valid phone number.');
  if (!leadIn.email && !leadIn.phone) throw new HttpError(400, 'bad_request', 'Provide at least an email or a phone number.');
  leadIn.phone = normalizeIndianPhone(leadIn.phone, leadIn.country);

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
    let existing = (leadIn.email && leads.find((l) => l && l.email && String(l.email).toLowerCase() === leadIn.email))
      || (pk && leads.find((l) => l && l.phone && phoneKey(l.phone) === pk))
      || undefined;

    const mergeTags = (cur = [], add = []) => {
      const seen = new Set(cur.map((t) => String(t).toLowerCase()));
      const res = [...cur];
      for (const t of add) {
        if (seen.has(t.toLowerCase())) continue;
        if (res.length >= 20) {
          // Keep the newest attribution tag even when the lead has reached the tag limit.
          if (!/^(utm|utm_source|utm_campaign):/.test(t)) continue;
          const prefix = t.slice(0, t.indexOf(':') + 1);
          const old = res.findIndex((x) => String(x).toLowerCase().startsWith(prefix) && !add.some((a) => a.toLowerCase() === String(x).toLowerCase()));
          if (old < 0) continue;
          seen.delete(String(res[old]).toLowerCase());
          res.splice(old, 1);
        }
        seen.add(t.toLowerCase()); res.push(t);
      }
      return res.slice(0, 20);
    };

    const utmClean = Object.fromEntries(Object.entries(leadIn.utm).filter(([, v]) => v));
    let isNew = false;
    const hasUtm = Object.keys(utmClean).length > 0;

    if (existing) {
      if (leadIn.ghl && leadIn.importedTags.length) {
        const imported = new Set(leadIn.importedTags.map((t) => t.toLowerCase()));
        existing.tags = (Array.isArray(existing.tags) ? existing.tags : []).map((t) => imported.has(String(t).toLowerCase()) ? normTag('ghl:' + t) : t);
        existing.tags = [...new Set(existing.tags)];
      }
      const history = Array.isArray(existing.contact_history) ? existing.contact_history : [];
      // Confirm conflicts before changing a value: never copy an email or phone that belongs to another lead.
      for (const field of ['email', 'phone']) {
        const next = leadIn[field];
        if (!next) continue;
        const prev = String(existing[field] || '');
        const same = field === 'email' ? prev.toLowerCase() === next.toLowerCase() : prev && phoneKey(prev) === phoneKey(next);
        if (same) {
          if (field === 'phone' && prev !== next && (normalizeIndianPhone(prev) === next)) existing.phone = next;
          continue;
        }
        const conflict = leads.some((l) => l && l !== existing && l[field] && (field === 'email'
          ? String(l.email).toLowerCase() === next.toLowerCase()
          : phoneKey(l.phone) === phoneKey(next)));
        if (conflict) continue;
        {
          if (prev) history.push({ at: now, field, previous: prev, current: next });
          existing[field] = next;
        }
      }
      if (history.length) existing.contact_history = history.slice(-20);

      if (!existing.first_name && leadIn.first_name) existing.first_name = leadIn.first_name;
      if (!existing.last_name && leadIn.last_name) existing.last_name = leadIn.last_name;
      if (!existing.company && leadIn.company) existing.company = leadIn.company;
      if (leadIn.notes && !(leadIn.use_case && leadIn.notes === leadIn.use_case && existing.use_case === leadIn.use_case)) {
        existing.notes = existing.notes ? clip(existing.notes + '\n' + leadIn.notes, 2000) : leadIn.notes;
      }
      Object.assign(existing, leadIn.details);
      existing.tags = mergeTags(Array.isArray(existing.tags) ? existing.tags : [], leadIn.tags);
      // Consent: never overwrite an existing 'Opted out' back to 'Given' via webhook
      if (existing.consent !== 'Opted out') {
        if (leadIn.emailConsentFlag === true) existing.consent = 'Given';
        else if (leadIn.emailConsentFlag === false) existing.consent = 'Opted out';
      }
      if (leadIn.emailConsentFlag !== null) existing.email_consent = existing.consent === 'Opted out' ? false : leadIn.emailConsentFlag;
      if (leadIn.waConsentFlag !== null && existing.consent !== 'Opted out') existing.whatsapp_opt_in = leadIn.waConsentFlag;
      if (hasUtm) {
        const previous = existing.utm && typeof existing.utm === 'object' ? existing.utm : {};
        // A complete new touch replaces the old touch, so values from an earlier ad do not remain mixed into it.
        const replace = leadIn.attributionTouch || !!utmClean.utm_campaign && (utmClean.utm_campaign !== previous.utm_campaign);
        const next = replace ? { ...utmClean } : { ...previous, ...utmClean };
        if (JSON.stringify(previous) !== JSON.stringify(next)) {
          const touches = Array.isArray(existing.utm_history) ? existing.utm_history : [];
          if (!touches.length && Object.keys(previous).length) touches.push({ at: existing.at || now, utm: { ...previous } });
          touches.push({ at: now, utm: { ...next } });
          existing.utm_history = touches.slice(-20);
          if (!existing.first_touch && Object.keys(previous).length) existing.first_touch = { at: existing.at || now, source: previous.utm_source || existing.source || 'Webhook', utm: { ...previous } };
          existing.last_touch = { at: now, source: leadIn.source, utm: { ...next } };
        }
        existing.utm = next;
      }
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
        ...leadIn.details,
        ...(hasUtm ? { utm: utmClean } : {}),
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
