// WA-CONNECT: WhatsApp Embedded Signup. The owner presses Connect; the page hands the server a code and the ids; the server turns that
// into a business token, subscribes the app, registers the number and stores the creds sealed. Meta is a local stub here.
// UNVERIFIED against real Meta: Tech Provider approval, the popup itself and the real webhook delivery need a human (see the plan).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from './helpers.mjs';
import { signSha256 } from '../lib/channels.js';
import { embeddedPublic } from '../lib/whatsapp-signup.js';

const PW = 'Embedded-pass-123!';
const APP_SECRET = 'meta-app-secret-for-tests-1';
const VERIFY = 'meta-webhook-verify-1';
const calls = [];

function stubMeta() {
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      calls.push({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), auth: req.headers.authorization || '', body: body ? JSON.parse(body) : null });
      res.setHeader('content-type', 'application/json');
      if (u.pathname === '/oauth/access_token') {
        if (u.searchParams.get('code') === 'bad-code') { res.statusCode = 400; return res.end(JSON.stringify({ error: { message: 'Invalid verification code format.' } })); }
        return res.end(JSON.stringify({ access_token: 'EAAB-stub-business-token-' + u.searchParams.get('code') }));
      }
      if (u.pathname.endsWith('/messages')) return res.end(JSON.stringify({ messages: [{ id: 'wamid.STUB1' }] }));
      return res.end(JSON.stringify({ success: true }));
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, base: 'http://127.0.0.1:' + srv.address().port })));
}
async function req(s, method, p, body, token) {
  const r = await fetch(s.base + p, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let d = null; try { d = await r.json(); } catch { /* not json */ }
  return { status: r.status, d };
}
async function raw(s, method, p, body, headers = {}) {
  const r = await fetch(s.base + p, { method, headers, body });
  const text = await r.text();
  let d = text; try { d = JSON.parse(text); } catch { /* plain text */ }
  return { status: r.status, d, text };
}
const hook = (pid, from, text, id) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { metadata: { phone_number_id: pid }, contacts: [{ wa_id: from, profile: { name: 'Meera' } }], messages: [{ from, id, timestamp: '1700000000', type: 'text', text: { body: text } }] } }] }] });

test('embeddedPublic never exposes the app secret and is off without all three values', () => {
  assert.deepEqual(embeddedPublic({}), { enabled: false, app_id: '', config_id: '' });
  assert.deepEqual(embeddedPublic({ META_APP_ID: '111', META_APP_SECRET: 's'.repeat(10), META_ES_CONFIG_ID: '222' }), { enabled: true, app_id: '111', config_id: '222' });
  assert.equal(JSON.stringify(embeddedPublic({ META_APP_ID: '111', META_APP_SECRET: 'topsecret-value', META_ES_CONFIG_ID: '222' })).includes('topsecret'), false);
});

test('Embedded Signup: code in, token out, app subscribed, number registered, creds sealed, send uses the new token', { timeout: 120000 }, async () => {
  const meta = await stubMeta();
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on', WHATSAPP_API_BASE: meta.base, META_APP_ID: '1234567890', META_APP_SECRET: APP_SECRET, META_ES_CONFIG_ID: '99887766', META_WEBHOOK_VERIFY_TOKEN: VERIFY });
  try {
    const A = (await req(s, 'POST', '/api/auth/signup', { email: 'es-a@example.com', name: 'A', password: PW })).d.token;
    const B = (await req(s, 'POST', '/api/auth/signup', { email: 'es-b@example.com', name: 'B', password: PW })).d.token;
    const before = (await req(s, 'GET', '/api/channels', undefined, A)).d.channels.whatsapp;
    assert.equal(before.connected, false);
    assert.deepEqual(before.embedded, { enabled: true, app_id: '1234567890', config_id: '99887766' });
    assert.equal(JSON.stringify(before).includes(APP_SECRET), false);

    // a bad code is refused and nothing is saved
    const bad = await req(s, 'POST', '/api/channels/whatsapp/embedded', { code: 'bad-code', phone_number_id: '111222333', waba_id: '444555666' }, A);
    assert.equal(bad.status, 400, JSON.stringify(bad.d));
    assert.equal((await req(s, 'GET', '/api/channels', undefined, A)).d.channels.whatsapp.connected, false);
    // ids that are not numbers never reach Meta
    assert.equal((await req(s, 'POST', '/api/channels/whatsapp/embedded', { code: 'c', phone_number_id: 'x', waba_id: 'y' }, A)).status, 400);

    calls.length = 0;
    const ok = await req(s, 'POST', '/api/channels/whatsapp/embedded', { code: 'code-a', phone_number_id: '111222333', waba_id: '444555666' }, A);
    assert.equal(ok.status, 200, JSON.stringify(ok.d));
    assert.equal(ok.d.whatsapp.connected, true);
    assert.equal(ok.d.whatsapp.via, 'embedded');
    const ex = calls.find((c) => c.path === '/oauth/access_token');
    assert.equal(ex.query.client_id, '1234567890'); assert.equal(ex.query.client_secret, APP_SECRET); assert.equal(ex.query.code, 'code-a');
    const sub = calls.find((c) => c.path === '/444555666/subscribed_apps');
    assert.equal(sub.auth, 'Bearer EAAB-stub-business-token-code-a');
    const reg = calls.find((c) => c.path === '/111222333/register');
    assert.equal(reg.auth, 'Bearer EAAB-stub-business-token-code-a');
    assert.match(reg.body.pin, /^\d{6}$/); assert.equal(reg.body.messaging_product, 'whatsapp');

    const view = JSON.stringify((await req(s, 'GET', '/api/channels', undefined, A)).d);
    assert.equal(view.includes('EAAB-stub'), false, 'the token is never returned');
    assert.equal(JSON.stringify(ok.d).includes('EAAB-stub'), false);
    assert.equal(s.log().includes('EAAB-stub'), false, 'nor logged');

    // the same number cannot be claimed by another account
    const dup = await req(s, 'POST', '/api/channels/whatsapp/embedded', { code: 'code-b', phone_number_id: '111222333', waba_id: '444555666' }, B);
    assert.equal(dup.status, 409, JSON.stringify(dup.d));

    // coexistence (the number stays on the WhatsApp Business app): subscribed, but not registered again
    calls.length = 0;
    const co = await req(s, 'POST', '/api/channels/whatsapp/embedded', { code: 'code-b', phone_number_id: '777888999', waba_id: '121212121', coexistence: true }, B);
    assert.equal(co.status, 200, JSON.stringify(co.d));
    assert.ok(calls.some((c) => c.path === '/121212121/subscribed_apps'));
    assert.equal(calls.some((c) => c.path.endsWith('/register')), false);

    // sending uses the stored business token (a template, so no 24 hour window is needed)
    calls.length = 0;
    const sent = await req(s, 'POST', '/api/channels/send', { channel: 'whatsapp', to: '919800022288', template: 'hello_world', confirm: true }, A);
    assert.equal(sent.status, 200, JSON.stringify(sent.d));
    const m = calls.find((c) => c.path === '/111222333/messages');
    assert.equal(m.auth, 'Bearer EAAB-stub-business-token-code-a');
    assert.equal(m.body.type, 'template'); assert.equal(m.body.template.name, 'hello_world');

    // the one app-level webhook: GET verify, signed POST (signed with the APP secret, not a per-account one)
    const ch = await fetch(s.base + '/api/channels/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=' + VERIFY + '&hub.challenge=chal-123');
    assert.equal(ch.status, 200); assert.equal(await ch.text(), 'chal-123');
    assert.equal((await fetch(s.base + '/api/channels/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=wrong-token-xx&hub.challenge=nope')).status, 403);
    const one = JSON.stringify(hook('111222333', '919800022288', 'Do you do SEO in Pune?', 'wamid.IN1'));
    const bs = await raw(s, 'POST', '/api/channels/whatsapp/webhook', one, { 'content-type': 'application/json', 'x-hub-signature-256': signSha256('some-other-secret', one) });
    assert.equal(bs.status, 401, 'a wrong signature is refused');
    const good = await raw(s, 'POST', '/api/channels/whatsapp/webhook', one, { 'content-type': 'application/json', 'x-hub-signature-256': signSha256(APP_SECRET, one) });
    assert.equal(good.status, 200, good.text);
    assert.equal((await req(s, 'GET', '/api/channels', undefined, A)).d.conversations.filter((c) => c.channel === 'whatsapp').length, 1);

    // one delivery that names two embedded numbers is split to the right accounts
    const two = JSON.stringify({ object: 'whatsapp_business_account', entry: [...hook('111222333', '919800033300', 'for A', 'wamid.A2').entry, ...hook('777888999', '919800044400', 'for B', 'wamid.B1').entry] });
    const both = await raw(s, 'POST', '/api/channels/whatsapp/webhook', two, { 'content-type': 'application/json', 'x-hub-signature-256': signSha256(APP_SECRET, two) });
    assert.equal(both.status, 200, both.text);
    assert.equal(both.d.received, 2);
    const peersA = (await req(s, 'GET', '/api/channels', undefined, A)).d.conversations.map((c) => c.peer);
    const peersB = (await req(s, 'GET', '/api/channels', undefined, B)).d.conversations.map((c) => c.peer);
    assert.ok(peersA.includes('919800033300') && !peersA.includes('919800044400'));
    assert.ok(peersB.includes('919800044400') && !peersB.includes('919800033300'));

    // disconnect still works
    assert.equal((await req(s, 'POST', '/api/channels/disconnect', { which: 'whatsapp' }, A)).status, 200);
    assert.equal((await req(s, 'GET', '/api/channels', undefined, A)).d.channels.whatsapp.connected, false);
  } finally { await s.stop(); meta.srv.close(); }
});

test('without the Meta app settings: Connect is off, the endpoint says why, and a mock code still works in tests', { timeout: 60000 }, async () => {
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on' });
  try {
    const A = (await req(s, 'POST', '/api/auth/signup', { email: 'es-off@example.com', name: 'Off', password: PW })).d.token;
    assert.equal((await req(s, 'GET', '/api/channels', undefined, A)).d.channels.whatsapp.embedded.enabled, false);
    const no = await req(s, 'POST', '/api/channels/whatsapp/embedded', { code: 'real-looking-code', phone_number_id: '111222333', waba_id: '444555666' }, A);
    assert.equal(no.status, 503, JSON.stringify(no.d));
    assert.match(no.d.message, /not set up/i);
    const mock = await req(s, 'POST', '/api/channels/whatsapp/embedded', { code: 'mock_code', phone_number_id: '111222333', waba_id: '444555666' }, A);
    assert.equal(mock.status, 200, JSON.stringify(mock.d));
    assert.equal(mock.d.whatsapp.mock, true);
    // the pages carry the Connect button and load the shared script
    const clinic = await (await fetch(s.base + '/wa-signup.js')).text();
    assert.match(clinic, /WA_EMBEDDED_SIGNUP/);
  } finally { await s.stop(); }
});
