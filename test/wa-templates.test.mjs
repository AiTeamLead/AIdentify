// WA-TPL: a cold WhatsApp contact can only get an approved template. Submitting a campaign registers the wording with Meta; after the owner
// approves, sending waits until Meta approves the template, then goes out as a template message with the business name in {{1}}.
// Meta is a local stub. UNVERIFIED against real Meta: real review times, rejections and the exact template wording rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startServer } from './helpers.mjs';
import { signSha256 } from '../lib/channels.js';
import { buildTemplate, templateName, varFor } from '../lib/whatsapp-templates.js';

const CRON = 'cron-test-secret', PW = 'Template-pass-123!';
const BODY = 'Hello {{business_name}} team, we would love to help your business grow this month.';
const calls = [];
let review = 'PENDING', reason = '';

function stubMeta() {
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      calls.push({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body: body ? JSON.parse(body) : null });
      res.setHeader('content-type', 'application/json');
      if (u.pathname.endsWith('/message_templates') && req.method === 'POST') return res.end(JSON.stringify({ id: 'tpl1', status: 'PENDING', category: 'MARKETING' }));
      if (u.pathname.endsWith('/message_templates')) return res.end(JSON.stringify({ data: [{ name: u.searchParams.get('name'), status: review, rejected_reason: reason || 'NONE', language: 'en' }] }));
      if (u.pathname.endsWith('/messages')) return res.end(JSON.stringify({ messages: [{ id: 'wamid.' + calls.length }] }));
      return res.end(JSON.stringify({ success: true }));
    });
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ srv, base: 'http://127.0.0.1:' + srv.address().port })));
}

test('buildTemplate turns {{business_name}} into {{1}}, writes the sender in, and never starts or ends with a variable', () => {
  const t = buildTemplate({ body: '{{business_name}}, we help firms like {{business_name}}. {{sender_name}} here' }, 'Rao Studio', 'Acme');
  assert.equal(t.vars, 1);
  assert.match(t.text, /^Hello \{\{1\}\}, we help/);
  assert.match(t.text, /Rao Studio here/);
  assert.match(t.text, /— Rao Studio$/);
  assert.equal(buildTemplate({ body: 'We help firms grow, ok?' }, 'X').vars, 0);
  assert.equal(varFor({ name: '  Acme\nTraders ' }), 'Acme Traders');
  assert.equal(varFor({}), 'there');
  assert.match(templateName({ id: 'AB12-cd', tplHash: 'FFEE00112233' }), /^aaas_ab12cd_ffee00$/);
});

test('a campaign waits for Meta to approve the template, then sends template messages; a rejection pauses it with the reason', { timeout: 180000 }, async () => {
  const meta = await stubMeta();
  const s = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on', WHATSAPP_API_BASE: meta.base, CRON_SECRET: CRON, WA_OUT_PER_HOUR: '20', WA_OUT_GAP_MS: '0', WA_TPL_CHECK_MS: '0', OUTREACH_DNS_STUB: '{}', OUTREACH_GAP_MS: '0', OUTREACH_BOUNCE_SCAN: 'off' });
  try {
    const api = async (p, body, t) => { const r = await fetch(s.base + p, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json', ...(t ? { authorization: 'Bearer ' + t } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: r.status, d: await r.json().catch(() => null) }; };
    const tick = async () => (await (await fetch(s.base + '/api/cron/tick', { method: 'POST', headers: { authorization: 'Bearer ' + CRON } })).json());
    const tok = (await api('/api/auth/signup', { email: 'tpl-owner@mybiz.test', name: 'Owner', password: PW })).d.token;
    // real (not mock) credentials, so the stub Graph server is what answers
    const link = await api('/api/channels/whatsapp', { phone_number_id: '100200300', access_token: 'EAAB-real-looking-token-1', app_secret: 'wa-secret-aaaaaa', verify_token: 'verify-token-aaaa', waba_id: '555666777' }, tok);
    assert.equal(link.status, 200, JSON.stringify(link.d));
    const make = async (name, csv) => { const r = await api('/api/outreach/campaigns', { name, goal: 'demo', channel: 'whatsapp', body: BODY, csv }, tok); assert.equal(r.status, 200, JSON.stringify(r.d)); return r.d; };
    const get = async (id) => (await api(`/api/outreach/campaigns/${id}`, undefined, tok)).d;

    // 1) submit registers the wording with Meta (marketing, body with an example for {{1}}, STOP footer)
    review = 'PENDING'; reason = '';
    const A = await make('Template push', 'Business,Phone\nAcme,98765 43210\nZen,98765 43211');
    calls.length = 0;
    // consent is required for WhatsApp and is written to the audit entry and the approval
    const noConsent = await api(`/api/outreach/campaigns/${A.id}/submit`, {}, tok);
    assert.equal(noConsent.status, 400); assert.match(noConsent.d.message, /agreed to receive WhatsApp/);
    const sub = await api(`/api/outreach/campaigns/${A.id}/submit`, { consent: true }, tok);
    assert.equal(sub.status, 200, JSON.stringify(sub.d));
    assert.equal(sub.d.approval.consent, true);
    assert.equal((await get(A.id)).audit.some((e) => e.ev === 'submitted' && e.consent === true), true);
    const created = calls.find((c) => c.method === 'POST' && c.path.endsWith('/message_templates'));
    assert.ok(created, 'the template was sent to Meta');
    assert.equal(created.path, '/555666777/message_templates');
    assert.equal(created.body.category, 'MARKETING');
    assert.match(created.body.components[0].text, /\{\{1\}\}/);
    assert.deepEqual(created.body.components[0].example.body_text, [['Acme']]);
    assert.equal(created.body.components[1].type, 'FOOTER');
    assert.equal((await get(A.id)).tpl.status, 'PENDING');

    // 2) owner approves; Meta has not: nothing is sent yet
    const ap = await api('/api/agents/approval', { id: sub.d.approval.id, decision: 'approve' }, tok);
    assert.equal(ap.status, 200, JSON.stringify(ap.d));
    assert.equal((await get(A.id)).status, 'awaiting_template');
    calls.length = 0;
    await tick();
    assert.equal(calls.some((c) => c.path.endsWith('/messages')), false, 'no message before Meta approves');
    assert.equal((await get(A.id)).counts.sent, 0);
    // the wording cannot be changed while it waits
    assert.equal((await api(`/api/outreach/campaigns/${A.id}/template`, { body: BODY + ' Reply now.' }, tok)).status, 400);

    // 3) Meta approves; the next tick sees it (the re-check is throttled to once a minute in production; the test sets it to 0)
    review = 'APPROVED';
    await tick(); await tick();
    const c = await get(A.id);
    assert.equal(c.status, 'done', JSON.stringify(c));
    const sends = calls.filter((x) => x.path.endsWith('/messages'));
    assert.equal(sends.length, 2);
    assert.equal(sends[0].body.type, 'template');
    assert.equal(sends[0].body.template.name, created.body.name);
    assert.equal(sends[0].body.template.language.code, 'en');
    assert.deepEqual(sends[0].body.template.components[0].parameters, [{ type: 'text', text: 'Acme' }]);
    assert.equal(sends.some((x) => x.body.type === 'text'), false, 'a cold contact never gets free text');

    // receipts: Meta reports delivered, read, failed; STOP stops the number for good
    const hookBody = (value) => JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { metadata: { phone_number_id: '100200300' }, ...value } }] }] });
    const post = async (raw) => (await fetch(s.base + '/api/channels/whatsapp/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': signSha256('wa-secret-aaaaaa', raw) }, body: raw })).status;
    const msgIds = sends.map((x, i) => 'wamid.' + (calls.indexOf(x) + 1));
    assert.equal(await post(hookBody({ statuses: [{ id: msgIds[0], status: 'delivered', recipient_id: '919876543210' }, { id: msgIds[0], status: 'read', recipient_id: '919876543210' }, { id: msgIds[1], status: 'failed', recipient_id: '919876543211', errors: [{ code: 131026, title: 'Message undeliverable' }] }] })), 200);
    const afterR = await get(A.id);
    assert.deepEqual(afterR.receipts, { delivered: 1, read: 1, failed: 1 });
    assert.equal(afterR.rows.find((r) => r.name === 'Acme').wa, 'read');
    assert.match(afterR.rows.find((r) => r.name === 'Zen').reason, /Message undeliverable/);
    assert.equal(await post(hookBody({ statuses: [{ id: msgIds[0], status: 'delivered' }] })), 200); // an older state never lowers a newer one
    assert.equal((await get(A.id)).rows.find((r) => r.name === 'Acme').wa, 'read');
    assert.equal(await post(hookBody({ contacts: [{ wa_id: '98111222330', profile: { name: 'Ann' } }], messages: [{ from: '919811122233', id: 'wamid.IN1', timestamp: '1700000000', type: 'text', text: { body: 'STOP' } }] })), 200);
    const again = await make('After stop', 'Business,Phone\nAnn,98111 22233\nCy,98111 55566');
    assert.equal(again.counts.pending, 1); assert.equal(again.counts.invalid, 1, 'the number that wrote STOP is skipped');

    // 4) a rejected template stops the submit with Meta's reason
    review = 'REJECTED'; reason = 'INVALID_FORMAT';
    const B = await make('Rejected push', 'Business,Phone\nDee,98222 33344');
    const subB = await api(`/api/outreach/campaigns/${B.id}/submit`, { consent: true }, tok);
    assert.equal(subB.status, 200, 'a new template starts PENDING; the rejection arrives later');
    review = 'REJECTED';
    const apB = await api('/api/agents/approval', { id: subB.d.approval.id, decision: 'approve' }, tok);
    assert.equal(apB.status, 200, JSON.stringify(apB.d));
    await tick();
    const cb = await get(B.id);
    assert.equal(cb.status, 'paused', JSON.stringify(cb));
    assert.match(cb.pausedReason, /did not approve .*invalid format/i);
    assert.equal((await api(`/api/outreach/campaigns/${B.id}/resume`, {}, tok)).status, 400, 'cannot resume a rejected wording');
  } finally { meta.srv.close(); await s.stop(); }
});
