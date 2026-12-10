// CTRL-1: Chief reads the dashboard and controls the front desk, CRM, social calendar and approvals list.
// Records change the way the owner's pages change them; nothing is sent; the owner still approves.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AI_PROVIDER = 'mock'; process.env.AI_MOCK = 'on';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'aaas-ctl-'));
const { runAgent } = await import('../lib/orchestrator.js');
const { chiefDesk, queueSocialPost } = await import('../lib/clinic.js');
const { withDataLock } = await import('../lib/backend.js');

const memStore = () => { const m = new Map(); return { m, get: async (k) => (m.has(k) ? { v: m.get(k) } : null), put: async (k, v) => { if (v == null) m.delete(k); else m.set(k, v); }, all: async () => [...m].map(([k, v]) => ({ k, v })), list: async () => [...m].map(([k, v]) => ({ k, v })) }; };
const email = 'ctl@example.com', secret = async () => 'ctl-secret';
const soon = (h) => new Date(Date.now() + h * 3600e3).toISOString();
function seed() {
  const st = memStore();
  st.m.set('as_clinic:' + email, JSON.stringify({ role: 'dental', biz: 'Smile Clinic', phone: '+919800000001',
    patients: [{ id: 1, name: 'Ravi Kumar', phone: '+919811111111', email: 'ravi@example.com', lastVisit: '', value: 0, createdAt: soon(-100), demo: false }, { id: 2, name: 'Anita Rao', phone: '+919822222222', email: '', lastVisit: '', value: 0, createdAt: soon(-100), demo: false }],
    enquiries: [{ id: 1, name: 'Meena', phone: '+919833333333', email: '', channel: 'Phone', message: 'Price for braces?', status: 'new', at: soon(-5), demo: false }, { id: 2, name: 'Old one', phone: '+919844444444', email: '', channel: 'Phone', message: '', status: 'closed', at: soon(-500), demo: false }],
    appointments: [{ id: 1, patientId: 1, at: soon(30), service: 'Cleaning', status: 'booked', fee: 0, demo: false, reminder: null }],
    posts: [], drafts: [], leads: [] }));
  return st;
}
const desk = (st, area, action, input = {}) => chiefDesk(st, email, withDataLock, area, action, input, secret);
const clinic = (st) => JSON.parse(st.m.get('as_clinic:' + email));

test('dashboard: one read shows approvals, enquiries, bookings, posts and the next appointments', async () => {
  const r = await desk(seed(), 'dashboard', 'read');
  assert.match(r, /Dashboard for Smile Clinic/); assert.match(r, /Waiting for the owner's approval: 0/); assert.match(r, /1 open/); assert.match(r, /Ravi Kumar \(Cleaning\)/);
});

test('front desk: list and change enquiry and appointment status; bad input is refused; nobody is messaged', async () => {
  const st = seed();
  assert.match(await desk(st, 'front_desk', 'list_enquiries'), /id 1 · Meena/);
  assert.match(await desk(st, 'front_desk', 'list_enquiries', { status: 'closed' }), /Old one/);
  assert.match(await desk(st, 'front_desk', 'set_enquiry_status', { id: 1, status: 'booked' }), /now booked\. Nobody was messaged/);
  assert.equal(clinic(st).enquiries.find((e) => e.id === 1).status, 'booked');
  assert.match(await desk(st, 'front_desk', 'set_enquiry_status', { id: 1, status: 'weird' }), /Not done: Status must be/);
  assert.match(await desk(st, 'front_desk', 'set_enquiry_status', { id: 99, status: 'closed' }), /Not done: That enquiry is not on file/);
  assert.match(await desk(st, 'front_desk', 'list_appointments', { days: 3 }), /id 1 .*Ravi Kumar .*Cleaning .*booked/);
  const t = soon(72);
  assert.match(await desk(st, 'front_desk', 'set_appointment_status', { id: 1, status: 'cancelled', at: t }), /is cancelled on .*not messaged/);
  assert.equal(clinic(st).appointments[0].status, 'cancelled'); assert.equal(Date.parse(clinic(st).appointments[0].at), Date.parse(t));
  assert.match(await desk(st, 'front_desk', 'set_appointment_status', { id: 1, at: 'tomorrow-ish' }), /Not done: Give the new time/);
  assert.match(await desk(st, 'front_desk', 'set_appointment_status', { id: 1, at: '2001-01-01T00:00:00Z' }), /Not done: That time is not/);
  assert.equal(st.m.get('as_appr:' + email), undefined, 'no approval and no message was created');
});

test('crm: find by name/phone, update a person with the owner-page checks, no duplicate phone', async () => {
  const st = seed();
  assert.match(await desk(st, 'crm', 'find', { query: 'ravi' }), /person id 1 · Ravi Kumar/);
  assert.match(await desk(st, 'crm', 'find', { query: '98222222' }), /person id 2 · Anita Rao/);
  assert.match(await desk(st, 'crm', 'find', { query: 'nobody' }), /No one matching/);
  assert.match(await desk(st, 'crm', 'update_person', { id: 2, email: 'anita@example.com' }), /Updated Anita Rao/);
  assert.equal(clinic(st).patients[1].email, 'anita@example.com');
  assert.match(await desk(st, 'crm', 'update_person', { id: 2, email: 'not an email' }), /Not done: Email is not valid/);
  assert.match(await desk(st, 'crm', 'update_person', { id: 2, phone: '+919811111111' }), /Not done: Another person already has that mobile/);
  assert.match(await desk(st, 'crm', 'update_person', { id: 2, name: 'A' }), /Not done: Give a name/);
  assert.match(await desk(st, 'crm', 'mark_lost', { id: 77 }), /Not done: That lead is not on file/);
});

test('social calendar: a post waiting for approval is cancelled by denying its approval; reschedule keeps it waiting; published posts are untouchable', async () => {
  const st = seed();
  const q = await queueSocialPost(st, email, { text: 'Smile week offer: free check-up', platforms: ['Instagram'], when: soon(48) }, withDataLock);
  const id = q.post.id, apId = q.approval.id;
  assert.match(await desk(st, 'social', 'list'), new RegExp(`id ${id} · draft`));
  assert.match(await desk(st, 'social', 'reschedule', { id, when: 'soonish' }), /ISO date-time/);
  assert.match(await desk(st, 'social', 'reschedule', { id, when: soon(0.01) }), /between 5 minutes and one year/);
  const t = soon(96);
  assert.match(await desk(st, 'social', 'reschedule', { id, when: t }), /still needs the owner's approval/);
  assert.equal(Date.parse(clinic(st).posts[0].at), Date.parse(t));
  assert.match(await desk(st, 'social', 'cancel', { id }), /cancelled: its approval was denied/);
  assert.equal(clinic(st).posts[0].status, 'rejected');
  assert.equal(JSON.parse(st.m.get('as_appr:' + email)).find((a) => a.id === apId).status, 'declined');
  assert.match(await desk(st, 'social', 'cancel', { id }), /already rejected/);
  assert.match(await desk(st, 'social', 'cancel', { id: 999 }), /not on the calendar/);
  const c = clinic(st); c.posts.push({ id: 50, at: soon(-1), text: 'Live one', status: 'scheduled', platforms: ['X'], publish: { status: 'publishing' } }); st.m.set('as_clinic:' + email, JSON.stringify(c));
  assert.match(await desk(st, 'social', 'cancel', { id: 50 }), /already scheduled \(publishing\), so it cannot be changed/);
});

test('social calendar: an approved, scheduled post is taken off the due list when cancelled and moved when rescheduled', async () => {
  const st = seed(), t0 = soon(48);
  const c = clinic(st); c.posts = [{ id: 7, at: t0, text: 'Later post', status: 'scheduled', platforms: ['Facebook'], approvalId: 'gone' }]; st.m.set('as_clinic:' + email, JSON.stringify(c));
  st.m.set('as_postdue', JSON.stringify([{ email, id: 7, at: t0 }, { email: 'other@example.com', id: 7, at: t0 }]));
  const t1 = soon(120);
  assert.match(await desk(st, 'social', 'reschedule', { id: 7, when: t1 }), /planned for/);
  let due = JSON.parse(st.m.get('as_postdue')); assert.equal(due.filter((x) => x.email === email && x.id === 7).length, 1); assert.equal(Date.parse(due.find((x) => x.email === email).at), Date.parse(t1));
  assert.match(await desk(st, 'social', 'cancel', { id: 7 }), /will not be published/);
  due = JSON.parse(st.m.get('as_postdue')); assert.deepEqual(due.map((x) => x.email), ['other@example.com'], "another account's entry is untouched");
  assert.equal(clinic(st).posts[0].status, 'rejected');
});

test('approvals: Chief can list what waits but there is no tool that approves', async () => {
  const st = seed();
  assert.match(await desk(st, 'approvals', 'list'), /Nothing is waiting/);
  await queueSocialPost(st, email, { text: 'Another offer post', platforms: ['X'] }, withDataLock);
  assert.match(await desk(st, 'approvals', 'list'), /1 waiting for the owner .*only the owner approves/s);
});

test('the tools reach Chief through the chat, only for the owner\'s Chief once the business is set up', async () => {
  const st = seed();
  const run = (agent) => runAgent({ st, email, userName: 'P', data: { agents: agent ? [agent] : [] }, agent: agent || null, message: '[[mock:read_dashboard {}]][[mock:front_desk {"action":"set_enquiry_status","id":1,"status":"closed"}]][[mock:list_approvals {}]]', history: [], tz: 'Asia/Kolkata', mode: 'chat', secret, wpSearch: async () => [], wpChunks: () => [] });
  const r = await run(null);
  assert.ok(r.steps.some((s) => s.k === 'desk' && /dashboard/i.test(s.t)) && r.steps.some((s) => s.k === 'desk' && /Front desk/.test(s.t)));
  assert.equal(clinic(st).enquiries.find((e) => e.id === 1).status, 'closed');
  const before = JSON.stringify(clinic(st));
  const r2 = await run({ id: 1, name: 'Desk', kind: 'custom', tools: [] });
  assert.ok(!r2.steps.some((s) => s.k === 'desk'), 'a sub-agent has no control tools');
  assert.equal(JSON.stringify(clinic(st)), before);
});
