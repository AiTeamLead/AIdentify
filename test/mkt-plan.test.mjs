// MKT-2..5: Chief saves a marketing plan, the owner approves it once, drafts appear, a booking is counted back to the plan. Nothing is sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { startServer } from './helpers.mjs';
import { mockLLM } from './mocks.mjs';

const PW = 'Tr1ckyHorse#Blue92';
const PLAN = {
  name: 'August bookings', goal: '20 new bookings in August', audience: 'Local business owners', offer: 'Free first audit',
  posts: [{ text: 'Free first audit this August. Book here: {{link}}', networks: ['Instagram', 'Facebook'] }, { text: 'Three fixes for your local search. {{link}}', networks: ['LinkedIn'] }],
  outreach: { audience: 'all', channels: ['whatsapp'], consent: true, whatsapp_message: 'Hello {{business_name}}, we have a free first audit this month. Would you like a slot?' },
  ad: { headline: 'Free first audit', text: 'Book yours this August.', daily_budget: 500 },
};
// no consent given, while one person in the CRM has none on file: the messages are refused, the post is still drafted
const SECOND = { name: 'September', goal: 'More enquiries', posts: [{ text: 'September slots are open. {{link}}', networks: ['Facebook'] }], outreach: { audience: 'all', channels: ['whatsapp'], whatsapp_message: PLAN.outreach.whatsapp_message } };
let llm, srv, tok, other;
const script = (r) => {
  const tool = (name, args) => ({ tool: { name, args } });
  if (r.lastIsTool) return { text: 'Done.' };
  if (r.user.includes('[[save]]')) return tool('marketing_plan_save', PLAN);
  const retry = r.user.match(/\[\[retry (\w+)\]\]/); if (retry) return tool('marketing_plan_save', { ...SECOND, id: retry[1], outreach: { ...SECOND.outreach, consent: true } });
  if (r.user.includes('[[second]]')) return tool('marketing_plan_save', SECOND);
  const spend = r.user.match(/\[\[spend (\w+)\]\]/); if (spend) return tool('marketing_spend', { id: spend[1], amount: 3000 });
  return { text: 'OK.' };
};
const ok = async (p, body, token = tok) => { const r = await srv.api(p, body, token); assert.equal(r.status, 200, p + ' ' + JSON.stringify(r.d)); return r.d; };
const chat = (message, token) => ok('/api/workplace/chat', { message }, token);
const clinic = () => ok('/api/clinic');
const campaigns = async () => (await ok('/api/outreach/campaigns')).campaigns;
const planApprovals = async () => (await ok('/api/agents/approvals')).items.filter((a) => a.kind === 'mplan');
const lastTool = () => { const c = [...llm.calls].reverse().find((x) => x.lastIsTool); return String([...c.messages].reverse().find((x) => x.role === 'tool').content); };
const signup = async (email) => {
  const token = (await srv.api('/api/auth/signup', { email, name: 'Owner', password: PW })).d.token;
  await ok('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, token);
  await ok('/api/clinic/role', { role: 'marketing' }, token);
  return token;
};

test.before(async () => {
  llm = await mockLLM(script);
  srv = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: llm.url, OLLAMA_MODEL: 'mock', CHANNELS_MOCK: 'on', OUTREACH_DNS_STUB: '{}', CHIEF_FAST: 'off', SAMPLE_DATA: 'off', APP_URL: 'https://app.example.test' });
  tok = await signup('mkt-a@example.com');
  other = await signup('mkt-b@example.com');
  await ok('/api/channels/whatsapp', { phone_number_id: '100200300', access_token: 'mock_token_mkt', app_secret: 'wa-secret-mkt1', verify_token: 'verify-token-mkt' });
  await ok('/api/clinic/contacts/upload', { csv: 'Name,Mobile number\nAsha Rao,98765 43210\n', consent: true, file: 'old.csv' });
});
test.after(async () => { await Promise.all([srv?.stop(), llm?.close()]); });

test('saving a plan queues one approval and creates nothing', async () => {
  await chat('[[save]] plan August for me');
  assert.match(lastTool(), /waiting for the owner's approval/);
  const [a, ...rest] = await planApprovals();
  assert.equal(rest.length, 0);
  assert.equal(a.status, 'pending');
  assert.match(a.body, /utm_source=social&utm_campaign=mp/);
  assert.equal((await clinic()).posts.filter((p) => p.source === 'Chief').length, 0);
  assert.equal((await campaigns()).length, 0);
});

test('another account sees no plan and cannot approve this one', async () => {
  const [a] = await planApprovals();
  assert.equal((await srv.api('/api/clinic/decide', { id: a.id, decision: 'approve' }, other)).status, 404);
  assert.equal((await ok('/api/agents/approvals', undefined, other)).items.filter((x) => x.kind === 'mplan').length, 0);
});

test('approving creates drafts that each still wait, once only', async () => {
  const [a] = await planApprovals();
  const first = await ok('/api/clinic/decide', { id: a.id, decision: 'approve' });
  assert.equal(first.approval.status, 'done', first.approval.result);
  await ok('/api/clinic/decide', { id: a.id, decision: 'approve' });
  const posts = (await clinic()).posts.filter((p) => p.source === 'Chief');
  assert.equal(posts.length, 2);
  assert.ok(posts.every((p) => p.status === 'draft' && p.text.includes('https://app.example.test/book/') && !p.text.includes('{{link}}')));
  const list = await campaigns();
  assert.equal(list.length, 1);
  assert.equal(list[0].status, 'awaiting_approval');
  assert.equal(list[0].counts.sent, 0);
});

test('a booking from the link, a paid invoice and the spend give the report', async () => {
  const id = (await planApprovals())[0].body.match(/utm_campaign=(mp\w+)/)[1];
  const form = (await clinic()).formPath;
  await ok('/api/clinic/form/' + form.split('/').pop() + '?utm_campaign=' + id, { name: 'New Client', phone: '919000001234', when: '2027-01-20T10:00' });
  const person = (await clinic()).patients.find((p) => p.name === 'New Client');
  assert.equal(person.campaign, id);
  const inv = await ok('/api/clinic/invoices', { patientId: person.id, items: [{ desc: 'SEO audit', qty: 1, rate: 12000 }], upi: 'pixel@upi' });
  const made = (await clinic()).invoices.find((x) => x.patientId === person.id);
  assert.ok(made, JSON.stringify(inv));
  await ok('/api/clinic/invoices/update', { id: made.id, status: 'paid' });
  await chat(`[[spend ${id}]] I spent 3000 on the ad`);
  const [row] = JSON.parse(lastTool().replace(/^Recorded\. /, ''));
  assert.deepEqual({ leads: row.leads, bookings: row.bookings, revenue: row.revenue, spend: row.spend, costPerLead: row.costPerLead, roiPercent: row.roiPercent },
    { leads: 1, bookings: 1, revenue: 12000, spend: 3000, costPerLead: 3000, roiPercent: 300 });
  assert.match((await clinic()).chief.opener, /1 person came from your marketing plans this week/);
});

test('a partly launched plan can be saved and approved again without doubling what already exists', async () => {
  await chat('[[second]] another one');
  const pending = async () => (await planApprovals()).find((a) => a.status === 'pending');
  const first = await ok('/api/clinic/decide', { id: (await pending()).id, decision: 'approve' });
  assert.match(first.approval.result, /agree/i);
  const count = async () => (await clinic()).posts.filter((p) => p.text.startsWith('September')).length;
  assert.equal(await count(), 1);
  assert.equal((await campaigns()).length, 1, 'only the first plan made a campaign');
  const id = (await planApprovals()).find((a) => a.summary.includes('September')).body.match(/utm_campaign=(mp\w+)/)[1];
  await chat(`[[retry ${id}]] they all agreed`);
  const again = await ok('/api/clinic/decide', { id: (await pending()).id, decision: 'approve' });
  assert.equal(again.approval.status, 'done', again.approval.result);
  assert.equal(await count(), 1);
  assert.equal((await campaigns()).length, 2);
});

test('MKT-6: a click-to-WhatsApp ad with the plan headline counts as a lead of that plan once accepted', async () => {
  const id = (await planApprovals()).find((a) => a.summary.includes('August')).body.match(/utm_campaign=(mp\w+)/)[1];
  const payload = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '100200300' }, contacts: [{ wa_id: '919000009999', profile: { name: 'Ad Person' } }],
    messages: [{ from: '919000009999', id: 'wamid.ad1', timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'Hi, is the audit still free?' }, referral: { source_type: 'ad', source_id: '123', headline: PLAN.ad.headline } }] } }] }] });
  const sig = 'sha256=' + crypto.createHmac('sha256', 'wa-secret-mkt1').update(payload).digest('hex');
  const res = await fetch(srv.base + '/api/channels/whatsapp/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body: payload });
  assert.equal(res.status, 200, await res.clone().text());
  const card = (await clinic()).waInbox.triage.find((x) => x.phone === '919000009999');
  assert.equal(card.campaign, id);
  await ok('/api/clinic/wa/triage', { id: card.id, decision: 'accept' });
  const enq = (await clinic()).enquiries.find((e) => e.phone === '919000009999');
  assert.equal(enq.source, 'WhatsApp ad');
  assert.equal(enq.campaign, id);
});
