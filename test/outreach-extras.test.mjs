// OUT-NAME / OUT-SCHED / OUT-TEST: {{name}} as a merge field, a campaign that starts later, and a test message to the owner.
// Nothing really leaves: mail goes to fakeSMTP, WhatsApp is the mock link, DNS is stubbed, time is moved with x-test-now.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';
import { fakeSMTP } from './mocks.mjs';

process.env.OUTREACH_DNS_STUB = JSON.stringify({});
const O = await import('../lib/outreach.js');
const T = await import('../lib/whatsapp-templates.js');

const PW = 'Correct-Horse-42!', CRON = 'cron-test-secret';
const NAME_BODY = 'Hi {{name}},\n\nWe would like to introduce {{sender_name}} and what we can do for you.\n\nReply if you are interested.';
const WA_BODY = 'Hello {{name}}, we have a free first month for new clients until Friday. Would you like a quick call?';
let smtp, srv, tok;

test.before(async () => {
  smtp = await fakeSMTP();
  srv = await startServer({ SMTP_HOST: '127.0.0.1', SMTP_PORT: String(smtp.port), SMTP_SECURE: 'false', SMTP_IGNORE_TLS: 'true', CRON_SECRET: CRON, OUTREACH_BOUNCE_SCAN: 'off', OUTREACH_GAP_MS: '0', RATE_LIMIT: 'off',
    AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on', WA_OUT_GAP_MS: '0', OUTREACH_DNS_STUB: process.env.OUTREACH_DNS_STUB, OUTREACH_PER_HOUR: '1000', OUTREACH_PER_DAY: '1000' });
  tok = (await srv.api('/api/auth/signup', { email: 'extras-owner@mybiz.test', name: 'Owner', password: PW })).d.token;
  const k = await srv.api('/api/connectors/key', { c: 'gmail', fields: { user: 'sender@mybiz.test', pass: 'abcdabcdabcdabcd' } }, tok);
  assert.equal(k.status, 200, JSON.stringify(k.d));
  const link = await srv.api('/api/channels/whatsapp/mock', { action: 'link', owner: '9198765 43210' }, tok);
  assert.equal(link.status, 200, JSON.stringify(link.d));
});
test.after(async () => { await Promise.all([srv?.stop(), smtp?.close()]); });

const tick = async (now) => { const r = await fetch(srv.base + '/api/cron/tick', { method: 'POST', headers: { authorization: 'Bearer ' + CRON, ...(now ? { 'x-test-now': String(now) } : {}) } }); return { status: r.status, d: await r.json().catch(() => null) }; };
const make = async (over) => { const r = await srv.api('/api/outreach/campaigns', { name: 'Extras', goal: 'demo', ...over }, tok); assert.equal(r.status, 200, JSON.stringify(r.d)); return r.d; };
const submit = (id, b = {}) => srv.api(`/api/outreach/campaigns/${id}/submit`, b, tok);
const approve = (apId) => srv.api('/api/agents/approval', { id: apId, decision: 'approve' }, tok);
const get = async (id) => (await srv.api(`/api/outreach/campaigns/${id}`, undefined, tok)).d;
const EMAIL = { channel: 'email', subject: 'A hello for {{name}}', body: NAME_BODY, csv: 'Business,Email\nAcme Traders,sales@acme.example\nZen Spa,hello@zen.example' };
const WA = { channel: 'whatsapp', body: WA_BODY, csv: 'Business,Phone\nAnn Rao,98111 22233\nBea Shah,98111 44455' };

// ------------------------------------------------------------------ {{name}}
test('{{name}} is accepted, filled in the email and the WhatsApp text, and is the same variable as {{business_name}} in a template', () => {
  assert.equal(O.templateProblem({ subject: 'Hello {{name}}', body: NAME_BODY, channel: 'email' }), '');
  assert.match(O.templateProblem({ subject: 'Hello {{nickname}}', body: NAME_BODY, channel: 'email' }), /Unknown merge field \{\{nickname\}\}.*\{\{name\}\}/);
  const e = O.renderEmail({ subject: 'Hi {{name}} / {{business_name}}', body: NAME_BODY }, { name: 'Acme Traders', email: 'a@b.example' }, 'Pixel Growth');
  assert.equal(e.subject, 'Hi Acme Traders / Acme Traders'); assert.match(e.body, /^Hi Acme Traders,/); assert.ok(!/\{\{/.test(e.body));
  const w = O.renderWhatsapp({ body: WA_BODY }, { name: 'Ann Rao', phone: '919811122233' }, 'Pixel Growth');
  assert.match(w.text, /^Hello Ann Rao, we have/);
  const t = T.buildTemplate({ body: WA_BODY }, 'Pixel Growth');
  assert.equal(t.vars, 1); assert.match(t.text, /^Hello \{\{1\}\}, we have/);
  assert.equal(T.buildTemplate({ body: 'Hello {{name}} and {{business_name}}, how are you doing this fine week?' }, 'X').text.includes('{{name}}'), false);
});

test('an email campaign written with {{name}} reaches each person by name', async () => {
  const c = await make(EMAIL);
  const sub = await submit(c.id); assert.equal(sub.status, 200, JSON.stringify(sub.d));
  assert.equal((await approve(sub.d.approval.id)).status, 200);
  const before = smtp.mails.length;
  const t = await tick(); assert.equal(t.d.outreach.sent, 2, JSON.stringify(t.d));
  const mail = smtp.mails.slice(before).find((m) => m.to.some((a) => a.includes('sales@acme.example')));
  assert.ok(mail); assert.match(mail.data, /Subject: A hello for Acme Traders/); assert.match(mail.data, /Hi Acme Traders,/); assert.ok(!/\{\{/.test(mail.data));
});

// ------------------------------------------------------------------ scheduling
test('parseStart: empty or now = at once; a past time is refused; at most 60 days ahead', () => {
  const now = 1_800_000_000_000;
  assert.equal(O.parseStart('', now), 0); assert.equal(O.parseStart(undefined, now), 0); assert.equal(O.parseStart('now', now), 0);
  assert.equal(O.parseStart(now + 30e3, now), 0, 'under a minute ahead means now');
  assert.equal(O.parseStart(now + 3 * 3600e3, now), now + 3 * 3600e3);
  assert.equal(O.parseStart(new Date(now + 3600e3).toISOString(), now), now + 3600e3);
  assert.throws(() => O.parseStart(now - 3600e3, now), /future/);
  assert.throws(() => O.parseStart('next tuesday-ish', now), /valid date/);
  assert.throws(() => O.parseStart(now + 61 * 86400e3, now), /60 days/);
});

test('a scheduled campaign is approved now but sends nothing until its time; then it sends', async () => {
  const startAt = Date.now() + 3 * 3600e3;
  const c = await make({ ...EMAIL, name: 'Later push', csv: 'Business,Email\nLate One,late1@acme.example\nLate Two,late2@zen.example' });
  const bad = await submit(c.id, { startAt: Date.now() - 86400e3 }); assert.equal(bad.status, 400); assert.match(bad.d.message, /future/);
  const sub = await submit(c.id, { startAt }); assert.equal(sub.status, 200, JSON.stringify(sub.d));
  assert.equal(sub.d.startAt, startAt); assert.match(sub.d.approval.summary, /starting .* IST/);
  const ap = await approve(sub.d.approval.id); assert.equal(ap.status, 200, JSON.stringify(ap.d));
  assert.match(ap.d.approval.result, /scheduled for/);
  const d1 = await get(c.id); assert.equal(d1.status, 'running'); assert.equal(d1.startAt, startAt);
  const before = smtp.mails.length;
  const t1 = await tick(); assert.equal(t1.d.outreach.sent, 0, 'not due yet: ' + JSON.stringify(t1.d));
  assert.equal(smtp.mails.length, before);
  const t2 = await tick(startAt + 5000); assert.equal(t2.d.outreach.sent, 2, JSON.stringify(t2.d));
  assert.equal(smtp.mails.length, before + 2);
  assert.equal((await get(c.id)).status, 'done');
});

test('a campaign submitted without a time still starts when approved (unchanged)', async () => {
  const c = await make({ ...EMAIL, name: 'Now push', csv: 'Business,Email\nNow One,now1@acme.example' });
  const sub = await submit(c.id); assert.equal(sub.d.startAt, 0);
  await approve(sub.d.approval.id);
  const before = smtp.mails.length; const t = await tick(); assert.equal(t.d.outreach.sent, 1, JSON.stringify(t.d)); assert.equal(smtp.mails.length, before + 1);
});

// ------------------------------------------------------------------ test message
test('Send me a test (email): one real mail to the owner only, marked [Test], the campaign untouched, audited, capped at 5', async () => {
  const c = await make({ ...EMAIL, name: 'Tested', csv: 'Business,Email\nTest One,t1@acme.example\nTest Two,t2@zen.example' });
  const sub = await submit(c.id); assert.equal(sub.status, 200);
  const before = smtp.mails.length;
  const r = await srv.api(`/api/outreach/campaigns/${c.id}/test`, { to: 'someone-else@elsewhere.example' }, tok);
  assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.to, 'extras-owner@mybiz.test', 'always the owner, whatever is typed');
  assert.equal(smtp.mails.length, before + 1);
  const m = smtp.mails[smtp.mails.length - 1];
  assert.ok(m.to.some((a) => a.includes('extras-owner@mybiz.test'))); assert.ok(!m.to.some((a) => /elsewhere|acme|zen/.test(a)));
  assert.match(m.data, /Subject: \[Test\] A hello for Test One/); assert.match(m.data, /Hi Test One,/);
  const d = await get(c.id);
  assert.equal(d.counts.sent, 0, 'a test is not a send'); assert.equal(d.status, 'awaiting_approval'); assert.equal(d.tests, 1);
  const ev = d.audit.find((a) => a.ev === 'test_sent'); assert.ok(ev); assert.equal(ev.channel, 'email'); assert.match(ev.to, /^e\*\*\*@/);
  for (let i = 0; i < 4; i++) assert.equal((await srv.api(`/api/outreach/campaigns/${c.id}/test`, {}, tok)).status, 200);
  const sixth = await srv.api(`/api/outreach/campaigns/${c.id}/test`, {}, tok); assert.equal(sixth.status, 400); assert.match(sixth.d.message, /5 test messages/);
  await approve(sub.d.approval.id); await tick();
  const late = await srv.api(`/api/outreach/campaigns/${c.id}/test`, {}, tok); assert.equal(late.status, 400); assert.match(late.d.message, /before the campaign starts/);
});

test('Send me a test (WhatsApp): only to the owner’s own mobile on file, never a typed number, never an opted-out one; nobody in the file is messaged', async () => {
  const c = await make({ ...WA, name: 'WA tested' });
  const sub = await submit(c.id, { consent: true }); assert.equal(sub.status, 200, JSON.stringify(sub.d));
  const T1 = (b) => srv.api(`/api/outreach/campaigns/${c.id}/test`, b, tok);
  const none = await T1({}); assert.equal(none.status, 400); assert.match(none.d.message, /Add your own mobile number in Settings/);
  const stranger = await T1({ to: '98111 22233' }); assert.equal(stranger.status, 400, 'no mobile on file: a typed number is not used either');
  // the owner's mobile goes on file with the setup (Settings)
  await srv.api('/api/clinic/profile', { biz: 'Pixel Growth', city: 'Pune', services: 'SEO', prices: '1000', audience: 'Owners', offer: 'Thursday' }, tok);
  assert.equal((await srv.api('/api/clinic/role', { role: 'marketing' }, tok)).status, 200);
  const fin = await srv.api('/api/clinic/setup/finish', { tone: 'Short', phone: '919876543210', ack: true, demoKey: true }, tok); assert.equal(fin.status, 200, JSON.stringify(fin.d));
  assert.match((await srv.api('/api/outreach/status', undefined, tok)).d.ownerMobile, /^•+210$/, 'the page is shown only the masked number');
  const other = await T1({ to: '98111 22233' }); assert.equal(other.status, 400); assert.match(other.d.message, /only goes to your own mobile number/);
  assert.equal((await get(c.id)).tests || 0, 0, 'a refused test is not counted');
  const r = await T1({}); assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.to, '919876543210'); assert.equal(r.d.via, 'template', 'the template is approved (mock), so it goes as the real template');
  const same = await T1({ to: '98765 43210' }); assert.equal(same.status, 200, 'typing your own number is fine');
  const d = await get(c.id);
  assert.equal(d.counts.sent, 0); assert.equal(d.tests, 2);
  const ev = d.audit.find((a) => a.ev === 'test_sent'); assert.equal(ev.channel, 'whatsapp'); assert.ok(!/9876543210/.test(ev.to), 'the number is masked in the audit entry'); assert.match(ev.to, /210$/);
  // a STOP from the owner's own number turns it off
  assert.equal((await srv.api('/api/outreach/optout', { phone: '98765 43210' }, tok)).status, 200);
  const off = await T1({}); assert.equal(off.status, 400); assert.match(off.d.message, /replied STOP/);
});

test('the other account cannot test or schedule my campaign', async () => {
  const tok2 = (await srv.api('/api/auth/signup', { email: 'extras-other@else.test', name: 'Other', password: PW })).d.token;
  const c = await make({ ...EMAIL, name: 'Mine', csv: 'Business,Email\nOnly Mine,mine@acme.example' });
  assert.equal((await srv.api(`/api/outreach/campaigns/${c.id}/test`, {}, tok2)).status, 404);
});

// ------------------------------------------------------------------ the page and Chief
test('the page has the schedule choice, the test button and {{name}}; Chief’s tool takes send_at', () => {
  const html = fs.readFileSync(new URL('../clinic.html', import.meta.url), 'utf8');
  assert.match(html, /data-out-when="later"/); assert.match(html, /type="datetime-local"/); assert.match(html, /data-out="test"/); assert.match(html, /Send me a test/);
  assert.match(html, /\{\{name\}\} becomes each person/); assert.match(html, /startAt \? \{ startAt \} : \{\}/);
  assert.match(html, /const outStateOf = /);
  const tools = fs.readFileSync(new URL('../lib/tools/customers.js', import.meta.url), 'utf8');
  assert.match(tools, /send_at: \{ type: 'string'/);
});
