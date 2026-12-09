// WhatsApp Embedded Signup (Meta). The owner clicks Connect on the page, a Meta popup lets them pick or create their WhatsApp Business
// account and verify their number, and the page hands us a one-time `code` plus the ids. We turn that into a business token, subscribe
// our app to the account's webhooks and register the number. The owner never pastes an id or a token.
// Needs our own Meta app approved as a Tech Provider: META_APP_ID, META_APP_SECRET, META_ES_CONFIG_ID, META_WEBHOOK_VERIFY_TOKEN.
import crypto from 'node:crypto';

const clean = (v) => String(v || '').trim();
export function metaEnv(env = process.env) {
  const appId = clean(env.META_APP_ID), appSecret = clean(env.META_APP_SECRET), configId = clean(env.META_ES_CONFIG_ID);
  return { appId, appSecret, configId, verifyToken: clean(env.META_WEBHOOK_VERIFY_TOKEN), enabled: !!(appId && appSecret && configId) };
}
// What the page may see. Never the secret.
export function embeddedPublic(env = process.env) {
  const m = metaEnv(env);
  return { enabled: m.enabled, app_id: m.enabled ? m.appId : '', config_id: m.enabled ? m.configId : '' };
}
const base = () => (process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com/v21.0').replace(/\/$/, '');
const mockOn = () => String(process.env.CHANNELS_MOCK || '').toLowerCase() === 'on' && String(process.env.AI_MOCK || '').toLowerCase() === 'on';

function fail(message, code, status = 400) { const e = new Error(message); e.code = code; e.status = status; return e; }
async function graph(method, path, { token, query, payload } = {}) {
  const url = new URL(base() + '/' + path);
  for (const [k, v] of Object.entries(query || {})) url.searchParams.set(k, String(v));
  const r = await fetch(url, {
    method, headers: { ...(payload ? { 'content-type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: payload ? JSON.stringify(payload) : undefined, signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw fail((j.error && (j.error.error_user_msg || j.error.message)) || ('Meta answered ' + r.status), 'bad_channel');
  return j;
}

// code + the ids from the popup -> { access_token, phone_number_id, waba_id, pin }. `coexistence` is true when the number stays on the
// WhatsApp Business app (the owner scanned a QR in that app): such a number is already registered, so we do not register it again.
export async function completeSignup({ code, phone_number_id, waba_id, coexistence = false }) {
  const m = metaEnv();
  const pid = clean(phone_number_id), wid = clean(waba_id);
  if (!/^\d{6,20}$/.test(pid) || !/^\d{6,20}$/.test(wid)) throw fail('WhatsApp sign-up did not return a number. Try Connect again.', 'bad_channel');
  const c = clean(code);
  if (!c || c.length > 2000) throw fail('WhatsApp sign-up did not return a code. Try Connect again.', 'bad_channel');
  if (mockOn() && c.startsWith('mock_')) return { access_token: 'mock_' + crypto.randomBytes(12).toString('hex'), phone_number_id: pid, waba_id: wid, pin: '' };
  if (!m.enabled) throw fail('WhatsApp sign-up is not set up on this server (META_APP_ID, META_APP_SECRET, META_ES_CONFIG_ID).', 'not_configured', 503);
  const tok = await graph('GET', 'oauth/access_token', { query: { client_id: m.appId, client_secret: m.appSecret, code: c } });
  if (!tok.access_token) throw fail('Meta did not return an access token. Try Connect again.', 'bad_channel');
  await graph('POST', wid + '/subscribed_apps', { token: tok.access_token });
  let pin = '';
  if (!coexistence) {
    pin = String(crypto.randomInt(100000, 1000000));
    await graph('POST', pid + '/register', { token: tok.access_token, payload: { messaging_product: 'whatsapp', pin } });
  }
  return { access_token: tok.access_token, phone_number_id: pid, waba_id: wid, pin };
}
