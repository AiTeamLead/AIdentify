// MKT-2..7: Chief saves a marketing plan, the owner approves it once, the posts go out and the campaigns start, a booking is
// counted back to the plan. Nothing happens before that one approval.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';
import { mockLLM } from './mocks.mjs';

const PW = 'Tr1ckyHorse#Blue92';
const PLAN = {
  name: 'August bookings', goal: '20 new bookings in August', audience: 'Local business owners', offer: 'Free first audit',
  posts: [{ text: 'Free first audit this August. Book here: {{link}}', networks: ['Instagram', 'Facebook'] }, { text: 'Three fixes for your local search. {{link}}', networks: ['LinkedIn'] }],
  outreach: { audience: 'all', channels: ['whatsapp'], consent: true, whatsapp_message: 'Hello {{business_name}}, we have a free first audit this month. Would you like a slot?' },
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
  if (r.user.includes('[[pasttime]]')) return tool('marketing_plan_save', { ...SECOND, posts: [{ ...SECOND.posts[0], when: '2020-01-01T10:00:00+05:30' }] });
  if (r.user.includes('[[vague]]')) return tool('marketing_plan_save', { ...SECOND, outreach: { whatsapp_message: 'Hi [Name], here is our offer for you this month.' } });
  if (r.user.includes('[[list]]')) return tool('marketing_plan_list', {});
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
  const shown = (await clinic()).planApprovals; // what the owner app's Approvals screen renders
  assert.equal(shown.length, 1);
  assert.equal(shown[0].id, a.id);
  assert.match(shown[0].body, /Goal: 20 new bookings/);
  assert.match(a.body, /utm_source=social&utm_campaign=mp/);
  assert.equal((await clinic()).posts.filter((p) => p.source === 'Chief').length, 0);
  assert.equal((await campaigns()).length, 0);
});

test('another account sees no plan and cannot approve this one', async () => {
  const [a] = await planApprovals();
  assert.equal((await srv.api('/api/clinic/decide', { id: a.id, decision: 'approve' }, other)).status, 404);
  assert.equal((await ok('/api/agents/approvals', undefined, other)).items.filter((x) => x.kind === 'mplan').length, 0);
});

test('MKT-7: one approval publishes the posts and starts the campaigns, once only', async () => {
  const [a] = await planApprovals();
  assert.match(a.body, /WhatsApp to 1 people/);
  assert.match(a.body, /Approve once/);
  const first = await ok('/api/clinic/decide', { id: a.id, decision: 'approve' });
  assert.equal(first.approval.status, 'done', first.approval.result);
  await ok('/api/clinic/decide', { id: a.id, decision: 'approve' });
  const posts = (await clinic()).posts.filter((p) => p.source === 'Chief');
  assert.equal(posts.length, 2);
  assert.ok(posts.every((p) => p.status !== 'draft' && p.text.includes('https://app.example.test/book/') && !p.text.includes('{{link}}')));
  const list = await campaigns();
  assert.equal(list.length, 1);
  assert.ok(['running', 'awaiting_template', 'done'].includes(list[0].status), list[0].status);
  assert.equal((await ok('/api/agents/approvals')).items.filter((x) => x.status === 'pending').length, 0, 'nothing is left to approve');
});

test('a booking from the link, a paid invoice give the report', async () => {
  const id = (await planApprovals())[0].body.match(/utm_campaign=(mp\w+)/)[1];
  const form = (await clinic()).formPath;
  await ok('/api/clinic/form/' + form.split('/').pop() + '?utm_campaign=' + id, { name: 'New Client', phone: '919000001234', when: '2027-01-20T10:00' });
  const person = (await clinic()).patients.find((p) => p.name === 'New Client');
  assert.equal(person.campaign, id);
  const inv = await ok('/api/clinic/invoices', { patientId: person.id, items: [{ desc: 'SEO audit', qty: 1, rate: 12000 }], upi: 'pixel@upi' });
  const made = (await clinic()).invoices.find((x) => x.patientId === person.id);
  assert.ok(made, JSON.stringify(inv));
  await ok('/api/clinic/invoices/update', { id: made.id, status: 'paid' });
  await chat('[[list]] how did it go');
  const [row] = JSON.parse(lastTool());
  assert.deepEqual({ leads: row.leads, bookings: row.bookings, revenue: row.revenue }, { leads: 1, bookings: 1, revenue: 12000 });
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

test('a past post time or unfinished wording is refused before anything waits for approval', async () => {
  const before = (await planApprovals()).length;
  await chat('[[pasttime]] plan it');
  assert.match(lastTool(), /future date and time/);
  await chat('[[vague]] plan it');
  assert.match(lastTool(), /placeholder/);
  assert.equal((await planApprovals()).length, before);
});

test('MKT-7: people added after the plan was shown keep their campaign waiting', async () => {
  const solo = await signup('mkt-c@example.com');
  await ok('/api/channels/whatsapp', { phone_number_id: '100200301', access_token: 'mock_token_mk2', app_secret: 'wa-secret-mkt2', verify_token: 'verify-token-mk2' }, solo);
  await ok('/api/clinic/contacts/upload', { csv: 'Name,Mobile number\nAsha Rao,98765 43210\n', consent: true, file: 'a.csv' }, solo);
  await chat('[[save]] plan it', solo);
  await ok('/api/clinic/contacts/upload', { csv: 'Name,Mobile number\nBen Cole,98765 43299\n', consent: true, file: 'b.csv' }, solo);
  const a = (await ok('/api/agents/approvals', undefined, solo)).items.find((x) => x.kind === 'mplan');
  const r = await ok('/api/clinic/decide', { id: a.id, decision: 'approve' }, solo);
  assert.match(r.approval.result, /not there when you read the plan/);
  assert.equal((await ok('/api/outreach/campaigns', undefined, solo)).campaigns[0].status, 'awaiting_approval');
});
