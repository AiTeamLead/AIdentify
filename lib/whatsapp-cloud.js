// WhatsApp Cloud API (Meta). The one place a WhatsApp message leaves the app.
// Used by approved replies (lib/channels.js), the owner app's approved drafts (lib/clinic.js) and outreach campaigns (lib/outreach.js).
// Each account connects its own number: phone_number_id + access_token (+ waba_id for templates), stored sealed in lib/channels.js.
import crypto from 'node:crypto';

const digits = (s) => String(s || '').replace(/\D/g, '');
const num = (v, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : d; };
const base = () => (process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com/v21.0').replace(/\/$/, '');

// Conservative defaults for a new number (Meta starts accounts at a low daily tier). The owner raises them with env vars.
export function waOutLimits(env = process.env) {
  return { perHour: num(env.WA_OUT_PER_HOUR, 60), perDay: num(env.WA_OUT_PER_DAY, 250), gapMs: num(env.WA_OUT_GAP_MS, 1500) };
}

export const waCreds = (creds) => (creds && creds.whatsapp && creds.whatsapp.phone_number_id && creds.whatsapp.access_token ? creds.whatsapp : null);
export const waConnected = (creds) => !!waCreds(creds);
export const isMock = (wa) => !!(wa && (wa.mock || String(wa.access_token).startsWith('mock_')));

function fail(message, code, status) { const e = new Error(message); if (code) e.code = code; if (status) e.status = status; return e; }

export async function graph(wa, path, { method = 'POST', payload } = {}) {
  const r = await fetch(base() + '/' + path, {
    method, headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + wa.access_token },
    body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const meta = j && j.error ? j.error : {};
    const err = fail(meta.error_user_msg || meta.message || j.message || ('Provider answered ' + r.status), meta.code ? 'wa_' + meta.code : 'provider', r.status >= 500 || r.status === 429 ? 502 : 400);
    err.subcode = meta.error_subcode || 0;
    throw err;
  }
  return j;
}

// Send one message. `template` = an approved template name; `vars` fill its {{1}}, {{2}} ... in order. Without a template it is a
// free-text message, which Meta only delivers inside the 24 hour window after the customer wrote.
export async function sendWhatsAppCloud(creds, { to, text, template, templateLang, vars }) {
  const wa = waCreds(creds);
  if (!wa) throw fail('WhatsApp is not connected. Nothing was sent.', 'not_connected');
  const dest = digits(to);
  if (dest.length < 8 || dest.length > 15) throw fail('That is not a valid WhatsApp number. Nothing was sent.', 'bad_number');
  const mode = template ? 'template' : 'session';
  if (isMock(wa)) return { id: 'mock-wa-' + crypto.randomBytes(5).toString('hex'), mode, via: 'mock', template: template || '' };
  const payload = template
    ? { messaging_product: 'whatsapp', to: dest, type: 'template', template: { name: template, language: { code: templateLang || 'en' }, ...(Array.isArray(vars) && vars.length ? { components: [{ type: 'body', parameters: vars.map((v) => ({ type: 'text', text: String(v ?? '').slice(0, 1000) })) }] } : {}) } }
    : { messaging_product: 'whatsapp', to: dest, type: 'text', text: { body: String(text || '').slice(0, 4000) } };
  const j = await graph(wa, wa.phone_number_id + '/messages', { payload });
  return { id: (j.messages && j.messages[0] && j.messages[0].id) || 'sent', mode, via: 'whatsapp', template: template || '' };
}
