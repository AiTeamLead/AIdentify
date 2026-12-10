// CTRL-2/3: Chief can list who is due a follow-up or a review request and draft the message.
// A draft is a pending approval in the owner's queue, made by the owner app's own route (same reminder limits, same tone).
// Nothing is sent from here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AI_PROVIDER = 'mock'; process.env.AI_MOCK = 'on';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aaas-fr-'));
const { runAgent } = await import('../lib/orchestrator.js');
const { chiefDesk } = await import('../lib/clinic.js');
const { withDataLock } = await import('../lib/backend.js');

const memStore = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? { v: m.get(k) } : null), put: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, all: async () => [...m].map(([k, v]) => ({ k, v })), list: async () => [...m].map(([k, v]) => ({ k, v })) }; };
const secret = async () => 'fr-secret';
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
function seed(email, names = ['Old Olga', 'Recent Rita', 'New Nina', 'Done Dev', 'Ancient Alok']) {
  const st = memStore();
  st.m.set('as_clinic:' + email, JSON.stringify({ role: 'dental', biz: 'Smile Clinic', phone: '+919800000001',
    patients: [
      { id: 1, name: names[0], phone: '+919811111111', email: '', lastVisit: ago(300), value: 0, createdAt: ago(400), demo: false },   // lapsed
      { id: 2, name: names[1], phone: '+919822222222', email: '', lastVisit: ago(10), value: 0, createdAt: ago(400), demo: false },    // visited lately
      { id: 3, name: names[2], phone: '+919833333333', email: '', lastVisit: '', value: 0, createdAt: ago(5), demo: false },           // no visit yet
      { id: 4, name: names[3], phone: '+919844444444', email: '', lastVisit: ago(4), value: 0, createdAt: ago(60), demo: false },      // completed visit 4 days ago
      { id: 5, name: names[4], phone: '+919855555555', email: '', lastVisit: ago(250), value: 0, createdAt: ago(500), demo: false }],  // lapsed, longer gap than Olga
    enquiries: [], leads: [], posts: [], drafts: [],
    appointments: [{ id: 1, patientId: 4, at: ago(4), service: 'Cleaning', status: 'completed', fee: 0, demo: false, reminder: null }, { id: 2, patientId: 5, at: ago(90), service: 'Filling', status: 'completed', fee: 0, demo: false, reminder: null }] }));
  return st;
}
const email = 'fr@example.com';
const desk = (st, area, action, input = {}, who = email) => chiefDesk(st, who, withDataLock, area, action, input, secret);
const clinic = (st, who = email) => JSON.parse(st.m.get('as_clinic:' + who));
const pending = (st, who = email) => JSON.parse(st.m.get('as_appr:' + who) || '[]').filter((a) => a.status === 'pending');

test('follow_ups list: only people who went quiet, longest gap first', async () => {
  const r = await desk(seed(email), 'follow_ups', 'list');
  assert.match(r, /2 .* due for a follow-up/);
  assert.ok(r.indexOf('Old Olga') < r.indexOf('Ancient Alok'), 'longest gap first (300 days before 250)');
  assert.ok(!/Recent Rita|New Nina|Done Dev/.test(r));
});

test('follow_ups draft: one draft waiting in Approvals, nothing sent; the reminder limit is reported, not bypassed', async () => {
  const st = seed(email);
  const r = await desk(st, 'follow_ups', 'draft', { id: 1 });
  assert.match(r, /Follow-up drafted: .*Old Olga.*Nothing was sent/s);
  assert.equal(pending(st).length, 1); assert.match(pending(st)[0].summary, /Follow-up for Old Olga/);
  const c = clinic(st); assert.equal(c.drafts.length, 1); assert.equal(c.drafts[0].kind, 'followup'); assert.equal(c.drafts[0].status, 'pending');
  assert.match(await desk(st, 'follow_ups', 'draft', { id: 1 }), /Not done: .*at most every \d+ days/, 'the second draft inside the gap is refused');
  assert.equal(pending(st).length, 1, 'still one');
  assert.match(await desk(st, 'follow_ups', 'draft', { id: 999 }), /not on file/);
  assert.match(await desk(st, 'follow_ups', 'draft', {}), /not on file/);
  assert.match(await desk(st, 'follow_ups', 'nope'), /Unknown follow-up step/);
});

test('review_requests list: finished a visit in the last 45 days and not asked yet', async () => {
  const st = seed(email);
  const r = await desk(st, 'reviews', 'list');
  assert.match(r, /1 .* finished a .*Done Dev .*Cleaning/s); assert.ok(!/Ancient Alok|Old Olga/.test(r), 'a visit 90 days ago is too old');
  await desk(st, 'reviews', 'draft', { id: 4 });
  assert.match(await desk(st, 'reviews', 'list'), /Nobody is waiting for a review request/, 'asked once, not listed again');
});

test('review_requests draft: one draft waiting in Approvals, nothing sent, bad ids refused', async () => {
  const st = seed(email);
  const r = await desk(st, 'reviews', 'draft', { id: 4 });
  assert.match(r, /Review request drafted: .*Done Dev.*Nothing was sent/s);
  assert.equal(pending(st).length, 1); assert.equal(clinic(st).drafts[0].kind, 'review');
  assert.match(await desk(st, 'reviews', 'draft', { id: 999 }), /not on file/);
  assert.match(await desk(st, 'reviews', 'wat'), /Unknown review step/);
});

test('one account never sees or drafts for another account\'s people', async () => {
  const a = seed(email), b = seed('other@example.com', ['Bee One', 'Bee Two', 'Bee Three', 'Bee Four', 'Bee Five']);
  assert.ok(!/Bee/.test(await desk(a, 'follow_ups', 'list')));
  assert.ok(!/Old Olga/.test(await desk(b, 'follow_ups', 'list', {}, 'other@example.com')));
  await desk(a, 'follow_ups', 'draft', { id: 1 });
  assert.equal(pending(b, 'other@example.com').length, 0); assert.equal(clinic(b, 'other@example.com').drafts.length, 0);
});

test('the tools reach Chief in the owner\'s chat only (not a sub-agent), and a draft is a pending approval', async () => {
  const st = seed(email);
  const run = (agent, message) => runAgent({ st, email, userName: 'P', data: { agents: agent ? [agent] : [] }, agent: agent || null, message, history: [], tz: 'Asia/Kolkata', mode: 'chat', secret, wpSearch: async () => [], wpChunks: () => [] });
  const names = JSON.parse((await run(null, '[[mock:echo_tools]]')).answer).map((t) => t.name);
  assert.ok(names.includes('follow_ups') && names.includes('review_requests'));
  const r = await run(null, '[[mock:follow_ups {"action":"draft","id":1}]][[mock:review_requests {"action":"draft","id":4}]]');
  assert.ok(r.steps.filter((s) => s.k === 'desk').length >= 2);
  assert.equal(pending(st).length, 2);
  const sub = JSON.parse((await run({ id: 1, name: 'Desk', kind: 'custom', tools: [] }, '[[mock:echo_tools]]')).answer).map((t) => t.name);
  assert.ok(!sub.includes('follow_ups') && !sub.includes('review_requests'), 'a sub-agent has neither');
});

test('the Follow-up and Reviews skills name the new tools and have a read-only recipe that lists who is due', async () => {
  const { builtinSkills } = await import('../lib/skills.js');
  const all = await builtinSkills();
  const f = all.find((k) => k.id === 'recall'), v = all.find((k) => k.id === 'reviews');
  assert.ok(f.tools.includes('follow_ups') && v.tools.includes('review_requests'));
  assert.deepEqual(f.recipe, [{ tool: 'follow_ups', input: { action: 'list' } }]);
  assert.deepEqual(v.recipe, [{ tool: 'review_requests', input: { action: 'list' } }]);
  assert.match(f.body, /follow_ups` draft/); assert.match(v.body, /review_requests` draft/);
});
