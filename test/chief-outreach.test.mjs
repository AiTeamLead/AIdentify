// BOT-FLOW: the owner does the CRM upload and the message flow by talking to Chief. Chief reads the attached list, asks whether the people
// agreed to be messaged, adds them only after a yes, then writes the wording itself and QUEUES one campaign per channel for approval.
// Nothing is sent from chat. The model is a script (test/mocks.mjs); the tools, the CRM and the campaigns are the real ones.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';
import { mockLLM } from './mocks.mjs';

const PW = 'Tr1ckyHorse#Blue92';
const WA = 'Hello {{business_name}}, we have a free first month for new clients this week. Would you like the details?';
let llm, srv, tok;
const script = (r) => {
  const u = r.user, tool = (name, args) => ({ tool: { name, args } });
  if (r.lastIsTool) return { text: 'Done.' };
  if (u.includes('[[imp]]')) return tool('crm_import_contacts', {});
  if (u.includes('[[yes]]')) return tool('crm_import_contacts', { consent: true });
  if (u.includes('[[go]]')) return tool('outreach_start', { channels: ['whatsapp'], whatsapp_message: WA });
  if (u.includes('[[badmsg]]')) return tool('outreach_start', { channels: ['whatsapp'], whatsapp_message: 'Hi [Name], nice to meet you, here is our offer for you today.' });
  if (u.includes('[[all]]')) return tool('outreach_start', { audience: 'all', channels: ['whatsapp'], whatsapp_message: WA, campaign_name: 'Everyone' });
  if (u.includes('[[later]]')) return tool('outreach_start', { audience: 'all', channels: ['whatsapp'], whatsapp_message: WA, campaign_name: 'Later', consent: true, send_at: new Date(Date.now() + 3 * 86400e3).toISOString() });
  if (u.includes('[[past]]')) return tool('outreach_start', { audience: 'all', channels: ['whatsapp'], whatsapp_message: WA, campaign_name: 'Past', consent: true, send_at: '2020-01-01T09:00:00Z' });
  if (u.includes('[[allyes]]')) return tool('outreach_start', { audience: 'all', channels: ['whatsapp'], whatsapp_message: WA, campaign_name: 'Everyone', consent: true });
  return { text: 'OK.' };
};
const lastToolResult = () => { const c = [...llm.calls].reverse().find((x) => x.lastIsTool); const m = [...c.messages].reverse().find((x) => x.role === 'tool'); return typeof m.content === 'string' ? m.content : JSON.stringify(m.content); };
const chat = async (message) => { const r = await srv.api('/api/workplace/chat', { message }, tok); assert.equal(r.status, 200, JSON.stringify(r.d)); return r.d; };
const people = async () => (await srv.api('/api/clinic', undefined, tok)).d.patients;
const campaigns = async () => (await srv.api('/api/outreach/campaigns', undefined, tok)).d.campaigns;

test.before(async () => {
  llm = await mockLLM(script);
  srv = await startServer({ RATE_LIMIT: 'off', AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: llm.url, OLLAMA_MODEL: 'mock', CHANNELS_MOCK: 'on', OUTREACH_DNS_STUB: '{}', CHIEF_FAST: 'off' });
  tok = (await srv.api('/api/auth/signup', { email: 'chief-out@example.com', name: 'Owner', password: PW })).d.token;
  assert.equal((await srv.api('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, tok)).status, 200);
  assert.equal((await srv.api('/api/clinic/role', { role: 'marketing' }, tok)).status, 200);
  assert.equal((await srv.api('/api/channels/whatsapp', { phone_number_id: '100200300', access_token: 'mock_token_chief', app_secret: 'wa-secret-chief1', verify_token: 'verify-token-chief' }, tok)).status, 200);
});
test.after(async () => { await Promise.all([srv?.stop(), llm?.close()]); });

test('Chief has the CRM upload and outreach tools', async () => {
  await chat('[[imp]] hello');
  const t = llm.calls.find((c) => c.tools.includes('outreach_status')).tools;
  assert.ok(t.includes('crm_import_contacts') && t.includes('outreach_start'), t.join(','));
});

test('an attached list is read first and nothing is added until the owner says the people agreed', async () => {
  await chat('[[imp]] add this list please\n\n[Attached file: leads.csv]\nName,Mobile number\nAsha Rao,98765 43210\nBen Cole,98765 43211\n');
  assert.match(lastToolResult(), /Nothing was added yet\. 2 rows: 2 new/);
  assert.match(lastToolResult(), /agree to be messaged/);
  assert.equal((await people()).some((p) => p.name === 'Asha Rao'), false);
});

test('after the yes (in a later message, without the file) the same list is added with its consent stamp', async () => {
  await chat('[[yes]] yes, they all agreed');
  assert.match(lastToolResult(), /^Added to the CRM/);
  const asha = (await people()).find((p) => p.name === 'Asha Rao');
  assert.ok(asha, 'Asha was added');
  assert.equal(asha.source, 'Upload: leads'); assert.equal(asha.consent.file, 'leads');
  await chat('[[yes]] again');
  assert.match(lastToolResult(), /No contact list was attached/, 'the kept list is gone once it was added');
});

test('outreach_start queues one campaign for approval and sends nothing; a placeholder in the wording is refused', async () => {
  await chat('[[badmsg]] message them');
  assert.match(lastToolResult(), /not ready/);
  assert.equal((await campaigns()).length, 0);
  await chat('[[go]] message the people I just uploaded on WhatsApp');
  assert.match(lastToolResult(), /^Queued for the owner's approval/);
  const list = await campaigns();
  assert.equal(list.length, 1);
  assert.equal(list[0].channel, 'whatsapp'); assert.equal(list[0].status, 'awaiting_approval'); assert.equal(list[0].counts.sent, 0);
  assert.equal(list[0].counts.pending, 2);
  const detail = (await srv.api(`/api/outreach/campaigns/${list[0].id}`, undefined, tok)).d;
  assert.equal(detail.audit.some((e) => e.ev === 'queued_by_chief'), true, 'the audit entry says Chief queued it');
  assert.equal(detail.audit.some((e) => e.ev === 'submitted' && e.consent === true), true);
  const ap = (await srv.api('/api/agents/approvals?status=pending', undefined, tok)).d.items.find((x) => x.id === list[0].approvalId);
  assert.ok(ap, 'there is an approval card for the owner');
});

test('people without a consent stamp need the owner\u2019s explicit yes', async () => {
  assert.equal((await srv.api('/api/clinic/import', { csv: 'Name,Phone\nZed Walker,98000 11122' }, tok)).status, 200);
  const before = (await campaigns()).length;
  await chat('[[all]] message everyone');
  assert.match(lastToolResult(), /have no consent on file/);
  assert.equal((await campaigns()).length, before, 'nothing queued');
  await chat('[[allyes]] yes, everyone agreed');
  assert.match(lastToolResult(), /^Queued for the owner's approval/);
  assert.equal((await campaigns()).length, before + 1);
});

test('send_at: Chief can queue a campaign to start later; a past time queues nothing', async () => {
  const before = (await campaigns()).length;
  await chat('[[past]] message everyone next week');
  assert.match(lastToolResult(), /send time cannot be used.*future.*Nothing was queued/s);
  assert.equal((await campaigns()).length, before);
  await chat('[[later]] message everyone in three days');
  assert.match(lastToolResult(), /^Queued for the owner's approval.*to start .* once approved/s);
  const list = await campaigns(), c = list.find((x) => x.name === 'Later');
  assert.ok(c, 'the campaign exists'); assert.equal(c.status, 'awaiting_approval'); assert.ok(c.startAt > Date.now() + 2 * 86400e3);
});
