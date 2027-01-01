// Helpers for HighLevel's standard workflow Webhook action payload.
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const AIDENTIFY_FORM = 'yZ7GUMb4VONHi1dPlfLr';
export const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const digits = (s) => String(s || '').replace(/[^0-9]/g, '');
export const cleanUtm = (s) => String(s ?? '').trim().replace(/[^a-z0-9_.+ -]/gi, '').slice(0, 60);
const fieldKey = (k) => String(k || '').toLowerCase().replace(/^contact[.]/, '').replace(/[^a-z0-9]/g, '');
const parse = (v, d) => { try { return JSON.parse(v) ?? d; } catch { return d; } };

export function asObj(v) {
  if (typeof v === 'string' && v.trim().startsWith('{')) v = parse(v, null);
  return isObj(v) ? v : null;
}
export function customEntries(v) {
  const out = {};
  const put = (k, val) => {
    if (k && !['__proto__', 'constructor', 'prototype'].includes(String(k))) out[String(k)] = val;
  };
  if (typeof v === 'string' && /^[[{]/.test(v.trim())) v = parse(v, null);
  if (Array.isArray(v)) {
    for (const f of v) {
      if (!isObj(f)) continue;
      const val = f.value !== undefined ? f.value : f.field_value !== undefined ? f.field_value : f.fieldValue;
      for (const k of [f.name, f.fieldKey, f.key, f.label, f.id]) if (k) put(k, val);
    }
  } else if (isObj(v)) {
    for (const [k, val] of Object.entries(v)) put(k, val);
  }
  return out;
}
export function valueText(v) {
  if (v === undefined || v === null) return '';
  if (Array.isArray(v)) return v.map(valueText).filter(Boolean).join(', ');
  if (typeof v === 'object') return '';
  return String(v).trim();
}
export function customValue(sources, names) {
  for (const key of names.map(fieldKey)) {
    for (const obj of sources) {
      if (!isObj(obj)) continue;
      for (const [k, v] of Object.entries(obj)) {
        if (fieldKey(k) !== key || v === undefined || v === null) continue;
        if (typeof v === 'boolean' || valueText(v) !== '') return v;
      }
    }
  }
  return undefined;
}
export function utmFromUrl(v) {
  const out = {};
  if (typeof v !== 'string' || !v.trim()) return out;
  try {
    const u = new URL(v.trim(), 'https://aidentify.site/');
    for (const k of UTM_KEYS) {
      const val = cleanUtm(u.searchParams.get(k) || '');
      if (val) out[k] = val;
    }
  } catch { /* ignore malformed URLs */ }
  return out;
}
export const scalarUtm = (v) => (v === undefined || v === null || typeof v === 'object' ? '' : cleanUtm(v));
export function attributionUtm(a) {
  const out = {};
  if (!a) return out;
  const urls = [a.url, a.pageUrl, a.page_url].map(utmFromUrl);
  for (const k of UTM_KEYS) {
    const camel = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
    const vals = [a[k], a[camel], ...urls.map((u) => u[k])];
    // HighLevel stores utm_campaign as "campaign" on attribution objects.
    if (k === 'utm_campaign') vals.push(a.campaign);
    const val = vals.map(scalarUtm).find(Boolean);
    if (val) out[k] = val;
  }
  return out;
}
function urlHost(v) {
  try { return typeof v === 'string' && v ? new URL(v).hostname.toLowerCase() : ''; } catch { return ''; }
}
export function isAIdentifySubmission(root, current) {
  const formIds = [root.form_id, root.formId, asObj(root.submission)?.formId, asObj(root.submission)?.form_id];
  if (formIds.includes(AIDENTIFY_FORM)) return true;
  if (!current) return false;
  if ([current.mediumId, current.formId, current.form_id].includes(AIDENTIFY_FORM)) return true;
  return [current.url, current.pageUrl, current.page_url].some((u) => ['aidentify.site', 'www.aidentify.site'].includes(urlHost(u)));
}
export function isGhlPayload(root) {
  if (!isObj(root)) return false;
  return ['contact_id', 'contact_source', 'attributionSource', 'lastAttributionSource', 'attribution_source', 'last_attribution_source'].some((k) => root[k] !== undefined)
    || (isObj(root.location) && (isObj(root.workflow) || root.full_name !== undefined))
    || (isObj(root.workflow) && root.workflow.id !== undefined)
    || customValue([root], FIELDS.all) !== undefined;
}
export const FIELDS = {
  whatsapp: ['WhatsApp opt-in', 'whats_app_opt_in', 'whatsapp_opt_in', 'whatsappOptIn', 'whatsapp_consent', 'whatsappConsent', 'wa_opt_in', 'waOptIn', 'aJJrnStT56Scld75m4n6', 'Send me setup tips and replies on WhatsApp. I can reply STOP any time.'],
  business: ['What kind of business?', 'EB Business Type', 'eb_business_type', 'business_type', 'businessType', 'SwcyvVYizCnxKHcQr5T3'],
  useCase: ['What do you want AI agents to do for you?', 'EB Use Case', 'eb_use_case', 'use_case', 'useCase', 'ez9tNZRs9akV8tEYzJeE'],
  heard: ['How did you hear about us?', 'EB Heard From', 'eb_heard_from', 'heard_from', 'heardFrom', 'kVT8FRck95mKfCXVV5Lw'],
  consent: ['I agree to receive onboarding emails and product updates from AIdentify. I can unsubscribe any time.', 'I agree to receive onboarding emails and product updates from AIdentify.', 'Terms and Conditions', 'T & C', 'consent checkbox', 'terms_and_conditions'],
};
FIELDS.all = [
  'What kind of business?', 'EB Business Type', 'What do you want AI agents to do for you?', 'EB Use Case',
  'How did you hear about us?', 'EB Heard From', 'WhatsApp opt-in',
];

export function checkboxFlag(v) {
  if (v === undefined || v === null) return null;
  if (typeof v === 'boolean') return v;
  const t = valueText(v);
  if (!t || t === '[]') return null;
  const low = t.toLowerCase();
  if (['false', 'no', 'n', '0', 'off', 'opted_out', 'opted-out', 'opt_out', 'opt-out', 'unsubscribed', 'stop'].includes(low)) return false;
  return true;
}

// Indian numbers: drop a trunk 0 and store ten digits with +91. Leave other international numbers as they are.
export function normalizeIndianPhone(p, country = '') {
  const raw = String(p ?? '').trim().split(' ').filter(Boolean).join(' ');
  if (!raw) return '';
  const c = String(country || '').trim().toLowerCase();
  const india = !c || ['in', 'ind', 'india', '+91', '91'].includes(c);
  const d = digits(raw);
  if (raw.startsWith('+')) return /^910?[6-9][0-9]{9}$/.test(d) ? '+91' + d.slice(-10) : raw;
  if (/^00910?[6-9][0-9]{9}$/.test(d) || /^910?[6-9][0-9]{9}$/.test(d)) return '+91' + d.slice(-10);
  if (!india) return raw;
  if (/^0[1-9][0-9]{9}$/.test(d)) return '+91' + d.slice(1);
  if (/^[6-9][0-9]{9}$/.test(d)) return '+91' + d;
  return raw;
}

export function cleanSignupUtm(v) {
  const out = {};
  if (!v) return out;
  for (const k of UTM_KEYS) {
    const raw = typeof v.get === 'function' ? v.get(k) : isObj(v) ? v[k] : '';
    const val = scalarUtm(raw);
    if (val) out[k] = val;
  }
  return out;
}
