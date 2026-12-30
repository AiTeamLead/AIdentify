// MKT-1: a lead from a marketing plan's tracked link is marked with the plan, reaches the CRM and the owner's workflows; so does a web-chat visitor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from './helpers.mjs';

const MOCK = { RATE_LIMIT: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CLINIC_DEMO_PLATFORM_KEY: '1' };
const rows = (s, prefix) => {
  const kv = JSON.parse(fs.readFileSync(path.join(s.dir, 'data', 'kv.json'), 'utf8'));
  return JSON.parse(Object.values(kv).find((r) => r?.k?.startsWith(prefix))?.v || 'null');
};
async function setup(s) {
  const demo = await s.api('/api/clinic/demo', { role: 'dental' });
  const token = demo.d.token;
  const c = await s.api('/api/clinic/role', { role: 'dental' }, token);
  assert.equal(c.status, 200, JSON.stringify(c.d));
  return { token, form: c.d.formPath.split('/').pop() };
}

test('MKT-1: a booking through a tracked link carries the plan id and fires a new-lead workflow', async () => {
  const s = await startServer(MOCK);
  try {
    const { token, form } = await setup(s);
    const wf = await s.api('/api/workflows/compile', { text: 'When a new lead comes in, tag them "welcome"' }, token);
    assert.equal(wf.status, 200, JSON.stringify(wf.d));
    await s.api('/api/workflows/update', { id: wf.d.workflow.id, status: 'enabled' }, token);
    const page = await (await fetch(s.base + '/book/' + form + '?utm_source=instagram&utm_campaign=mpabc123')).text();
    assert.match(page, /name="campaign" value="mpabc123"/);
    const sent = await fetch(s.base + '/book/' + form, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ name: 'Campaign Guest', phone: '919000007777', campaign: 'mpabc123', when: '2027-01-15T10:00' }) });
    assert.equal(sent.status, 200);
    const after = (await s.api('/api/clinic', undefined, token)).d;
    assert.equal(after.enquiries.find((e) => e.name === 'Campaign Guest').campaign, 'mpabc123');
    const person = after.patients.find((p) => p.name === 'Campaign Guest');
    assert.equal(person.campaign, 'mpabc123');
    assert.equal(after.appointments.find((a) => a.patientId === person.id).campaign, 'mpabc123');
    const lead = rows(s, 'as_data:').agents.find((a) => a.kind === 'crm').db.lead.find((l) => l.clinic_patient_id === person.id);
    assert.equal(lead.campaign, 'mpabc123');
    assert.ok((rows(s, 'as_wfr:') || []).some((r) => r.lead_id === lead.id && r.event === 'lead.created'));
  } finally { await s.stop(); }
});

test('MKT-1: a web-chat visitor who leaves an email shows up in the owner CRM once', async () => {
  const s = await startServer(MOCK);
  try {
    const { token } = await setup(s);
    const widget = (await s.api('/api/frontdesk/widget', {}, token)).d.widget;
    const say = (text) => s.api('/c/' + widget.token + '/message', { text, visitor: 'visitor-mkt-1' });
    await say('Hello, what do you charge?');
    const before = (await s.api('/api/clinic', undefined, token)).d.patients.length;
    const crm = () => rows(s, 'as_data:').agents.find((a) => a.kind === 'crm').db.lead;
    const leadsBefore = crm().length;
    await say('Mail me at chat.guest@example.com');
    await say('Again: chat.guest@example.com');
    const after = (await s.api('/api/clinic', undefined, token)).d.patients;
    assert.equal(after.length, before + 1);
    assert.equal(after.filter((p) => p.email === 'chat.guest@example.com' && p.source === 'Web chat').length, 1);
    assert.equal(crm().length, leadsBefore, 'no second lead for the same visitor');
    assert.equal(crm().find((l) => l.web_visitor === 'visitor-mkt-1').email, 'chat.guest@example.com');
  } finally { await s.stop(); }
});
