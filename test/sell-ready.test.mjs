// First paying customers (27 Dec 2026): enquiries are read and scored on arrival, drafts answer what was asked, owners never see
// server details, no made-up phone, a clean first hour, and one bad row never blocks a contact upload.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, startServer } from './helpers.mjs';
import { mockLLM } from './mocks.mjs';
import { captureLead, messageFor, syncLeads, saveRequirements } from '../lib/flow.js';
import { readEnquiry } from '../lib/enquiry-read.js';
import { festivalsFor } from '../lib/festivals.js';
import '../lib/onboarding-rules.js';

const PW = 'Sell-ready-pass-123!';
const NOW = Date.parse('2026-12-23T07:00:00Z'); // a Wednesday
const WEDDING = 'I want teeth whitening before my wedding on 28 December. My budget is ₹15k. Can I come on Saturday morning?';
const clinic = () => ({ role: 'dental', biz: 'Test Smile Dental', profile: { services: 'Dental check-up, Scaling and cleaning, Teeth whitening, Root canal treatment' }, catalogue: [{ id: 1, title: 'Root canal treatment', price: 6000, status: 'available' }], leads: [], enquiries: [] });
const ask = (c, message, extra = {}) => captureLead(c, { name: 'Test Person', phone: '91987650' + String(1000 + c.leads.length), channel: 'Instagram', message, ...extra }, NOW).lead;
const html = fs.readFileSync(path.join(ROOT, 'clinic.html'), 'utf8'), app = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
// one function of the page, run on its own with the names it needs
const pageFn = (name, ctx = {}) => { const at = html.indexOf('function ' + name + '('); assert.ok(at > 0, name); const end = html.indexOf('\n}', at) + 2; const box = vm.createContext({ esc: (x) => String(x == null ? '' : x), ...ctx }); vm.runInContext(html.slice(at, end), box); return box[name]; };
async function owner(s, email, real = {}) {
  const token = (await s.api('/api/auth/signup', { email, name: 'Owner One', password: PW })).d.token;
  const pr = await s.api('/api/clinic/profile', { biz: 'Test Smile Dental', locations: ['Hyderabad'], services: ['Teeth whitening', 'Dental check-up'], audience: ['Families'], final: true, ...real }, token);
  assert.equal(pr.status, 200, JSON.stringify(pr.d));
  const role = await s.api('/api/clinic/role', { role: 'dental' }, token); assert.equal(role.status, 200, JSON.stringify(role.d));
  return token;
}

test('LEAD-1: the wedding enquiry that scored Cold 0 on the live app is read and scored Hot', () => {
  const l = ask(clinic(), WEDDING);
  assert.equal(l.req.need, 'Teeth whitening'); assert.equal(l.req.budget, 15000); assert.equal(l.req.timeline, 'immediate');
  assert.equal(l.askedFor, 'Saturday morning'); assert.equal(l.intent, 'booking');
  assert.equal(l.category, 'hot', l.score + ' ' + l.scoreWhy.join(', '));
  assert.equal(l.stage, 'new', 'the owner still confirms the details');
  assert.match(l.history[0].text, /Read from the message: Teeth whitening, budget ₹15,000, within about a week, asked for Saturday morning/);
});

test('LEAD-1: only what the words say is read; unclear, unhappy and uninterested messages stay empty', () => {
  const read = (t) => readEnquiry(t, { services: clinic().profile.services.split(','), now: NOW });
  const same = (t, need, budget, timeline, intent) => { const r = read(t); assert.deepEqual([r.need, r.budget, r.timeline, r.intent], [need, budget, timeline, intent], t); };
  same('How much for root canal?', 'Root canal treatment', 0, '', 'price');
  same('Is this ₹5000?', '', 0, '', 'price'); // our price, not their budget
  same('Need braces for my son, budget 40-50k, next month', 'braces', 50000, '1-3', '');
  same('I have severe tooth pain, please help', '', 0, 'immediate', '');
  same('just asking about whitening price', 'Teeth whitening', 0, '6+', 'price');
  same('Not whitening, I need cleaning', 'Scaling and cleaning', 0, '', '');
  same('I had pain since 2 March', '', 0, '', '');
  same('Budget within 10 days', '', 0, 'immediate', '');
  for (const t of ['Thanks!', 'Not interested', 'stop', 'Worst service, I want a refund of ₹5000', 'hi', 'are you open on Sunday?', 'wrong number']) { const r = read(t); assert.deepEqual([r.need, r.budget, r.timeline], ['', 0, ''], t); }
  assert.equal(readEnquiry('hair spa please', { services: ['Hair cut'], now: NOW }).need, '', 'a different service is never swapped in');
  const home = readEnquiry('Looking for a 3 BHK in Gachibowli, 1500 sq ft, budget 85 lakhs, want to buy in 2 months', { kind: 're', locations: ['Gachibowli', 'Kondapur'], now: NOW });
  assert.deepEqual([home.bhk, home.locations, home.size, home.budget, home.timeline], [3, ['Gachibowli'], 1500, 8500000, '1-3']);
});

test('LEAD-1: what the owner saved is never overwritten, someone who said no is not warmed up, and old unread leads are read once', () => {
  const c = clinic(), l = ask(c, WEDDING);
  saveRequirements(c, l.id, { need: 'Veneers', budget: 40000, timeline: '3-6' }, c.biz, NOW);
  captureLead(c, { name: 'Test Person', phone: l.phone, channel: 'Phone', message: 'budget is 10k for cleaning today' }, NOW);
  assert.deepEqual([l.req.need, l.req.budget, l.req.timeline], ['Veneers', 40000, '3-6']);
  const cold = ask(clinic(), 'Not interested'); assert.equal(cold.category, 'cold'); assert.equal(cold.score, 0);
  const old = clinic(); old.leads.push({ id: 1, name: 'Old Lead', phone: '919876500001', email: '', channel: 'Website', message: WEDDING, stage: 'new', req: { budget: 0, locations: [], bhk: null, size: 0, timeline: '', need: '', extra: '' }, matches: [], score: 0, category: 'cold', scoreWhy: [], unanswered: 0, at: new Date(NOW).toISOString(), history: [] });
  syncLeads(old, NOW + 30 * 864e5); assert.equal(old.leads[0].category, 'hot'); assert.equal(old.leads[0].req.timeline, 'immediate', 'dated from the day they wrote');
  const n = old.leads[0].history.length; syncLeads(old, NOW + 31 * 864e5); assert.equal(old.leads[0].history.length, n);
});

test('LEAD-2: the reply draft answers what was asked, with the owner’s own price and never a promised slot', () => {
  const c = clinic();
  const wed = messageFor(c, ask(c, WEDDING));
  assert.match(wed, /^Hi Test, thank you for contacting Test Smile Dental about teeth whitening\. You asked about Saturday morning\./); assert.match(wed, /I will check the slot/);
  assert.match(messageFor(c, ask(c, 'How much for root canal?')), /The price is ₹6,000\./);
  const noPrice = messageFor(c, ask(c, 'price of whitening?')); assert.match(noPrice, /I will share the exact price/); assert.doesNotMatch(noPrice, /₹/);
  assert.match(messageFor(c, ask(c, 'hi')), /what you are looking for\?/);
  const l = c.leads[0]; l.unanswered = 1; assert.match(messageFor(c, l), /Just checking in/, 'a real follow-up still reads like one');
  for (const x of c.leads) assert.doesNotMatch(messageFor(c, x), /\ba (appointment|enquiry)|undefined|null/);
  assert.doesNotMatch(html + fs.readFileSync(path.join(ROOT, 'lib/flow.js'), 'utf8'), /book a (?:'|\$\{)/, 'no “a appointment”');
});

test('ERR-1: a refused AI key shows plain words in Chief, posts and routes; the reason is only in the server log', { timeout: 120000 }, async () => {
  const llm = await mockLLM(() => ({ text: 'never reached' }));
  const s = await startServer({ AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'sk-or-v1-rejected-' + 'x'.repeat(30), OPENROUTER_BASE_URL: llm.url, OPENROUTER_MODEL: 'mock/model', RATE_LIMIT: 'off' });
  try {
    const t = await owner(s, 'err@example.com');
    const chat = await s.api('/api/workplace/ask', { q: 'Write a welcome message for new patients', assistant: true }, t);
    const post = await s.api('/api/clinic/social/draft', { topic: 'whitening slots open this Saturday', platforms: ['Instagram'] }, t);
    const raw = await s.api('/api/ai', { prompt: 'hello' }, t);
    for (const r of [chat, post, raw]) assert.doesNotMatch(JSON.stringify(r.d), /OpenRouter|\b401\b|\.env|API_KEY|no AI key|invalid key/i);
    assert.equal(raw.status, 502); assert.match(raw.d.message, /AI isn’t available right now/);
    assert.equal(post.status, 200, JSON.stringify(post.d)); assert.equal(post.d.aiDown, true); assert.equal(post.d.post.text, 'Whitening slots open this Saturday');
    assert.match(s.log(), /401/, 'the log keeps the reason');
  } finally { await s.stop(); await llm.close(); }
});

test('ERR-1: when saving fails, a visitor through the domain reads plain words; a developer on their own machine still sees the cause', { timeout: 60000 }, async () => {
  const s = await startServer({ AI_PROVIDER: 'mock', AI_MOCK: 'on', SAMPLE_DATA: 'off', RATE_LIMIT: 'off' });
  const data = path.join(s.dir, 'data'); fs.rmSync(data, { recursive: true }); fs.writeFileSync(data, 'not a folder');
  const up = async (email, headers) => { const r = await fetch(s.base + '/api/auth/signup', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ email, name: 'Owner One', password: PW }) }); return { status: r.status, d: await r.json() }; };
  try {
    const hosted = await up('a@example.com', { 'x-forwarded-for': '203.0.113.9' }), local = await up('b@example.com', {});
    assert.equal(hosted.status, 500); assert.equal(hosted.d.message, 'Something went wrong on our side. Please try again in a minute.');
    assert.equal(local.status, 500); assert.match(local.d.message, /can't save data/);
  } finally { await s.stop(); }
});

test('PHONE-1, UP-1, SOC-1 on a real account: no made-up phone, bad rows named and good ones added, an Instagram lead without a phone', { timeout: 120000 }, async () => {
  const s = await startServer({ AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on', SAMPLE_DATA: 'off', RATE_LIMIT: 'off' });
  try {
    const t = await owner(s, 'real@example.com');
    const me = (await s.api('/api/clinic', undefined, t)).d; assert.equal(me.phone, ''); assert.doesNotMatch(JSON.stringify(me), /9000000000/);

    const csv = ['name,phone,email', 'Test Customer Two,9000000002,two@example.com', '', 'Test Bad Phone,12345,', 'Test Customer Three,9000000003,three@example.com', 'Test Bad Mail,,nope'].join('\n');
    const p = await s.api('/api/clinic/contacts/preview', { csv }, t); assert.equal(p.status, 200, JSON.stringify(p.d));
    assert.deepEqual([p.d.rows, p.d.toAdd, p.d.withPhone, p.d.errorCount], [4, 2, 2, 2]);
    assert.deepEqual(p.d.errors.map((e) => [e.row, e.name]), [[4, 'Test Bad Phone'], [6, 'Test Bad Mail']], 'the row numbers of their sheet');
    assert.match(p.d.errors[0].message, /10 digits/);
    const list = pageFn('upSkipped')(p.d); assert.match(list, /2 rows will be skipped\. Everyone else can be added\./); assert.match(list, /Row 4 \(Test Bad Phone\): Mobile number must be exactly 10 digits/);
    const up = await s.api('/api/clinic/contacts/upload', { csv, file: 'made-up.csv', consent: true }, t); assert.equal(up.status, 200, JSON.stringify(up.d)); assert.equal(up.d.patients, 2); assert.equal(up.d.errors.length, 2);
    const allBad = await s.api('/api/clinic/contacts/preview', { csv: 'name,phone\nTest A,12' }, t); assert.equal(allBad.status, 200); assert.equal(allBad.d.toAdd, 0);

    const none = await s.api('/api/clinic/enquiries', { name: 'Test Nobody', channel: 'Instagram', message: 'hi' }, t); assert.equal(none.status, 400);
    const ig = await s.api('/api/clinic/enquiries', { name: 'Test Insta', handle: '@Test.Insta', channel: 'Instagram', message: WEDDING }, t); assert.equal(ig.status, 200, JSON.stringify(ig.d));
    const after = (await s.api('/api/clinic', undefined, t)).d, lead = after.flow.leads.find((l) => l.name === 'Test Insta');
    assert.equal(lead.handle, 'test.insta'); assert.equal(lead.req.budget, 15000); assert.notEqual(lead.category, 'cold'); assert.match(lead.messageText, /teeth whitening/);
    const twice = await s.api('/api/clinic/enquiries', { name: 'Test Insta', handle: 'https://instagram.com/test.insta/', channel: 'Instagram', message: 'price?' }, t); assert.equal(twice.status, 409); assert.match(twice.d.message, /username already exists/);
    const add = await s.api('/api/clinic/enquiries', { name: 'Test Insta', handle: 'test.insta', channel: 'Instagram', message: 'price?', addToExisting: true }, t); assert.equal(add.d.existing, true); assert.equal(add.d.leadId, lead.id);
    const book = await s.api('/api/clinic/appointments', { enquiryId: ig.d.enquiry.id, at: new Date(Date.now() + 3 * 864e5).toISOString(), service: 'Teeth whitening' }, t); assert.equal(book.status, 200, JSON.stringify(book.d));

  } finally { await s.stop(); }
});

test('PHONE-1: an account that already carries the made-up number loses it; a number the owner typed stays', { timeout: 60000 }, async () => {
  const env = { AI_PROVIDER: 'mock', AI_MOCK: 'on', SAMPLE_DATA: 'off', RATE_LIMIT: 'off', SESSION_SECRET: 'sell-ready-test-secret-0123456789abcdef' };
  const s = await startServer(env); let typed, kv;
  try {
    typed = await owner(s, 'typed@example.com', { phone: '9812345678' });
    assert.match((await s.api('/api/clinic', undefined, typed)).d.phone, /9812345678$/);
    kv = JSON.parse(fs.readFileSync(path.join(s.dir, 'data', 'kv.json'), 'utf8'));
  } finally { await s.stop(); }
  const seed = Object.fromEntries(Object.entries(kv).map(([k, x]) => { let v = JSON.parse(x.v); if (v && v.role && 'phone' in v && v.patients) v = { ...v, phone: '919000000000', demo: false }; return [k, v]; }));
  assert.match(JSON.stringify(seed), /"phone":"919000000000"/, 'the saved account now looks like an old one');
  const again = await startServer(env, { seed });
  try { const r = await again.api('/api/clinic', undefined, typed); assert.equal(r.status, 200, JSON.stringify(r.d)); assert.equal(r.d.phone, ''); } finally { await again.stop(); }
});

test('FIRST-1: business names may hold digits; emails, bare numbers and symbols are still refused', () => {
  const ok = (v) => globalThis.OBRules.bizName(v).ok;
  for (const v of ['Studio 9', '24 Seven Dental', '3D Smiles']) assert.equal(ok(v), true, v);
  for (const v of ['5475676', '12 34', 'a@b.com', 'Smile <b>', '@@@']) assert.equal(ok(v), false, v);
});

test('FIRST-1: no setup note under the festival calendar', async () => {
  const cal = await festivalsFor({ month: '2027-01' }); assert.ok(cal.events.length); assert.equal(cal.note, '');
});

test('COST-1: tokens and our cost are not shown; an owner using their own key still sees their spend', () => {
  const run = (provider) => pageFn('setUsage', { usageLive: { usage: { calls: 3, tokensIn: 900, tokensOut: 100, costInr: 1.2, costUsd: 0.0143, runs: [{ name: 'Chief', at: 0, tokensIn: 900, tokensOut: 100, costInr: 1.2, costUsd: 0.0143 }], byAgent: [{ name: 'Chief', calls: 3, costInr: 1.2 }] }, provider, aiKey: {} }, plansCard: () => '', inr: (n) => '₹' + n, when: () => 'today' })();
  const plan = run({ available: false }); assert.doesNotMatch(plan, /token|\$|₹|cost/i); assert.match(plan, /AI tasks this month/);
  assert.match(run({ available: true, usedUsd: 1 }), /Spent on this key/);
  assert.doesNotMatch(pageFn('plansCard').toString(), /tokens in/);
});

test('POP-1: the first-visit windows take turns and wait while something is open', () => {
  const run = (o) => pageFn('firstPopup', { modal: null, drawer: null, miniOpen: false, tourAt: -1, tourHtml: () => 'tour', channelsDue: () => false, channelsStep: () => 'channels', chiefTip: () => 'chief', ...o })();
  assert.equal(run({ tourAt: 0, channelsDue: () => true }), 'tour'); assert.equal(run({ channelsDue: () => true }), 'channels'); assert.equal(run({}), 'chief');
  for (const open of [{ modal: {} }, { drawer: {} }, { miniOpen: true }]) assert.equal(run({ tourAt: 0, ...open }), '');
});

test('FIRST-1: Bot Mode settings show no server panel or demo API keys to owners, and greets in India time', () => {
  assert.match(app, /\$\{cust\?'':`<section class="card panel"><h3>Server settings/); assert.doesNotMatch(app, /Demo only: nothing checks these keys/);
  assert.match(app, /new Date\(Date\.now\(\)\+198e5\)\.getUTCHours\(\)/);
});
