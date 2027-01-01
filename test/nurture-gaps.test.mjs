// Dogfooding gaps: workflows longer than 12 steps, house lifecycle stages matched to the workspace pipeline,
// webhook leads in the first stage, and no em dashes in customer-facing AI text.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';
import { normalizeCompiled, interpret, MAX_STEPS } from '../lib/workflows.js';
import { resolveHouseStage } from '../lib/house-hooks.js';
import { plainDashes } from '../lib/text.js';
import { frontDeskSystem } from '../lib/frontdesk.js';

const PW = 'Tr1ckyHorse#Blue92';
const ENV = { RATE_LIMIT: 'off', SAMPLE_DATA: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', CHANNELS_MOCK: 'on', CREDITS_ENFORCE: '1' };
const CRON = 'cron-secret-gaps';
const DAY = 864e5;
const HOUSE_STAGES = ['New Lead (Form / Chat)', 'Signed Up (Not Activated)', 'Activated (Trial)', 'Credits Low / Empty', 'Paid Customer', 'Cold / Long-Term Nurture'];

async function req(s, method, p, body, token, headers = {}) {
  const r = await fetch(s.base + p, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await r.json().catch(() => null);
  return { status: r.status, json };
}
async function signup(s, email, name = 'Test Owner') {
  const r = await req(s, 'POST', '/api/auth/signup', { email, name, password: PW });
  assert.equal(r.status, 200, 'signup failed: ' + JSON.stringify(r.json));
  return r.json.token;
}
const tick = (s, now) => req(s, 'GET', '/api/cron/tick', undefined, undefined, { authorization: 'Bearer ' + CRON, ...(now ? { 'x-test-now': String(now) } : {}) });

test('workflows keep up to 40 steps on import, and longer lists keep the first 40', async () => {
  assert.equal(MAX_STEPS, 40);
  const steps = Array.from({ length: 45 }, (_, i) => (i % 2 ? { type: 'note', message: 'Note ' + (i + 1) } : { type: 'wait', days: 1 }));
  assert.equal(normalizeCompiled({ name: 'Long', trigger: { type: 'form.submitted' }, steps: steps.slice(0, 25) }).steps.length, 25);
  assert.equal(normalizeCompiled({ name: 'Too long', trigger: { type: 'form.submitted' }, steps }).steps.length, 40);
  const said = Array.from({ length: 20 }, (_, i) => `wait 1 day, add a note that note ${i + 1}`).join(', ');
  assert.ok(interpret('When a form is submitted, ' + said).steps.length > 12, 'plain-English compile keeps more than 12 steps');

  const s = await startServer({ ...ENV, CRON_SECRET: CRON });
  try {
    const tok = await signup(s, 'steps@example.com');
    const r = await req(s, 'POST', '/api/workflows/import', { name: 'Segment', trigger: { type: 'form.submitted' }, steps: steps.slice(0, 25) }, tok);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.workflow.steps.length, 25);
    assert.equal(r.json.workflow.steps[24].id, 's25');
    assert.equal(r.json.workflow.status, 'draft');
  } finally { await s.stop(); }
});

test('a 25-step workflow runs past step 12, and a 45-day wait survives newer runs and fires when due', async () => {
  const s = await startServer({ ...ENV, CRON_SECRET: CRON });
  try {
    const tok = await signup(s, 'long@example.com');
    const steps = [{ type: 'wait', days: 45, until: 'no_reply' }];
    for (let i = 2; i <= 25; i++) steps.push({ type: 'note', message: 'Touch ' + i });
    steps[23] = { type: 'tag', tag: 'reached-24' };
    const imp = await req(s, 'POST', '/api/workflows/import', { name: 'Long nurture', trigger: { type: 'form.submitted' }, steps }, tok);
    assert.equal(imp.json.workflow.steps.length, 25);
    const id = imp.json.workflow.id;
    await req(s, 'POST', '/api/workflows/update', { id, status: 'enabled' }, tok);
    const wh = (await req(s, 'GET', '/api/leads/webhook', undefined, tok)).json.token;
    const post = (email) => req(s, 'POST', '/api/webhooks/leads/' + wh, { email, first_name: 'Lead' });
    assert.equal((await post('long1@example.com')).status, 200);
    const t0 = Date.now();
    await tick(s, t0 + 1000);
    let runs = (await req(s, 'GET', '/api/workflows/' + id, undefined, tok)).json.runs;
    assert.equal(runs.length, 1);
    assert.equal(runs[0].status, 'waiting', JSON.stringify(runs[0]));
    assert.ok(Math.abs(runs[0].due - (t0 + 1000 + 45 * DAY)) < 5000, 'due about 45 days later: ' + new Date(runs[0].due).toISOString());

    // many newer runs arrive while the first lead waits
    await req(s, 'POST', '/api/workflows/update', { id, status: 'paused' }, tok);
    const short = await req(s, 'POST', '/api/workflows/import', { name: 'Short', trigger: { type: 'lead.created' }, steps: [{ type: 'note', message: 'hi' }] }, tok);
    await req(s, 'POST', '/api/workflows/update', { id: short.json.workflow.id, status: 'enabled' }, tok);
    for (let i = 0; i < 12; i++) await req(s, 'POST', '/api/leads', { name: 'Other ' + i, email: `other${i}@example.com` }, tok);
    await tick(s, t0 + 2000);
    await req(s, 'POST', '/api/workflows/update', { id, status: 'enabled' }, tok);

    // before day 45 nothing moves on; after it the run continues through all later steps
    await tick(s, t0 + 44 * DAY);
    runs = (await req(s, 'GET', '/api/workflows/' + id, undefined, tok)).json.runs;
    assert.equal(runs[0].status, 'waiting', JSON.stringify(runs[0]));
    await tick(s, t0 + 46 * DAY);
    runs = (await req(s, 'GET', '/api/workflows/' + id, undefined, tok)).json.runs;
    assert.equal(runs[0].status, 'done', JSON.stringify(runs[0]));
    assert.equal(runs[0].step, 25);
    const lead = (await req(s, 'GET', '/api/leads', undefined, tok)).json.leads.find((l) => l.email === 'long1@example.com');
    assert.ok((lead.tags || []).includes('reached-24'), JSON.stringify(lead.tags));
  } finally { await s.stop(); }
});

test('run history over 500 drops finished runs first, never a waiting one', async () => {
  const src = fs.readFileSync(new URL('../lib/workflows.js', import.meta.url), 'utf8');
  assert.match(src, /\['queued', 'waiting', 'running'\]\.includes\(r\.status\)/);
});

test('house lifecycle stages match the workspace pipeline by keyword, else use the canonical name', () => {
  assert.equal(resolveHouseStage('app.signup', HOUSE_STAGES), 'Signed Up (Not Activated)');
  assert.equal(resolveHouseStage('app.activated', HOUSE_STAGES), 'Activated (Trial)');
  assert.equal(resolveHouseStage('credits.empty', HOUSE_STAGES), 'Credits Low / Empty');
  assert.equal(resolveHouseStage('plan.paid', HOUSE_STAGES), 'Paid Customer');
  assert.equal(resolveHouseStage('credits.low', HOUSE_STAGES), null);
  assert.equal(resolveHouseStage('app.activated', ['signed up (not activated)', 'ACTIVATED']), 'ACTIVATED');
  assert.equal(resolveHouseStage('app.activated', ['Signed Up (Not Activated)']), 'Activated', 'no close match: canonical');
  assert.equal(resolveHouseStage('plan.paid', ['Customer', 'Paid Customer']), 'Paid Customer');
  const def = ['New lead', 'Contacted', 'Proposal sent', 'Won', 'Lost'];
  assert.equal(resolveHouseStage('app.signup', def), 'Signed up');
  assert.equal(resolveHouseStage('app.activated', def), 'Activated');
  assert.equal(resolveHouseStage('plan.paid', def), 'Paid');
  assert.equal(resolveHouseStage('app.signup', undefined), 'Signed up');
});

test('lifecycle hooks move house leads into the pipeline stage names, and webhook leads start in the first stage', async () => {
  const houseEmail = 'house-gaps@example.com';
  const s = await startServer({ ...ENV, CRON_SECRET: CRON, HOUSE_WORKSPACE_EMAIL: houseEmail });
  try {
    const houseTok = await signup(s, houseEmail, 'House');
    const st = await req(s, 'PUT', '/api/leads/stages', { stages: HOUSE_STAGES }, houseTok);
    assert.equal(st.status, 200, JSON.stringify(st.json));
    const wh = (await req(s, 'GET', '/api/leads/webhook', undefined, houseTok)).json.token;
    assert.equal((await req(s, 'POST', '/api/webhooks/leads/' + wh, { email: 'formlead@example.com', first_name: 'Form' })).status, 200);

    const custTok = await signup(s, 'clinic-gaps@example.com', 'Gap Clinic');
    await new Promise((r) => setTimeout(r, 400));
    let leads = (await req(s, 'GET', '/api/leads', undefined, houseTok)).json.leads;
    assert.equal(leads.find((l) => l.email === 'formlead@example.com').stage, 'New Lead (Form / Chat)');
    assert.equal(leads.find((l) => l.email === 'clinic-gaps@example.com').stage, 'Signed Up (Not Activated)');

    // activation happens inside the server when the customer creates their chat widget
    assert.equal((await req(s, 'POST', '/api/frontdesk/widget', {}, custTok)).status, 200);
    await new Promise((r) => setTimeout(r, 400));
    leads = (await req(s, 'GET', '/api/leads', undefined, houseTok)).json.leads;
    assert.equal(leads.find((l) => l.email === 'clinic-gaps@example.com').stage, 'Activated (Trial)');

    const stages = (await req(s, 'GET', '/api/leads/stages', undefined, houseTok)).json.stages;
    assert.deepEqual(stages, HOUSE_STAGES, 'no stray stages were added');
    for (const l of leads) assert.ok(HOUSE_STAGES.includes(l.stage), 'lead on unknown stage ' + l.stage);
  } finally {
    await s.stop();
  }
});

test('plainDashes turns dash punctuation into commas or full stops and leaves URLs, code and ranges alone', () => {
  assert.equal(plainDashes('replies instantly 24/7 on your clinic website\u2014even when you are busy.'), 'replies instantly 24/7 on your clinic website, even when you are busy.');
  assert.equal(plainDashes('We reply fast \u2014 even at night.'), 'We reply fast, even at night.');
  assert.equal(plainDashes('Thanks for waiting \u2014 We will reply soon.'), 'Thanks for waiting. We will reply soon.');
  assert.equal(plainDashes('Quick note \u2013 here is the link'), 'Quick note, here is the link');
  assert.equal(plainDashes('Open Monday \u2013 Friday, 10am \u2013 6pm, 10\u201320 leads.'), 'Open Monday \u2013 Friday, 10am \u2013 6pm, 10\u201320 leads.');
  assert.equal(plainDashes('See https://aidentify.site/?a=1\u2014b or `x \u2014 y` or ```\na \u2014 b\n```.'), 'See https://aidentify.site/?a=1\u2014b or `x \u2014 y` or ```\na \u2014 b\n```.');
  assert.equal(plainDashes('\u2014 Hello there'), 'Hello there');
  assert.equal(plainDashes('Ends with a dash \u2014'), 'Ends with a dash.');
  assert.equal(plainDashes('No dashes here, 5-6 ok.'), 'No dashes here, 5-6 ok.');
  assert.match(frontDeskSystem(), /Do not use em dashes/);
});

test('front desk AI reply with an em dash is cleaned before it reaches Approvals', async () => {
  const s = await startServer(ENV);
  try {
    const tok = await signup(s, 'dash@example.com');
    await req(s, 'POST', '/api/frontdesk', { enabled: true, auto: 'needs_approval', faqs: [] }, tok);
    const token = (await req(s, 'POST', '/api/frontdesk/widget', {}, tok)).json.widget.token;
    await fetch(s.base + '/c/' + token + '/message', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify({ text: '[[mock:fd_dash]] Do you reply at night?', visitor: 'visitorDASH1' }) });
    const conv = (await req(s, 'GET', '/api/channels', undefined, tok)).json.conversations.find((c) => c.peer === 'visitorDASH1');
    const full = (await req(s, 'GET', '/api/channels/conversations/' + conv.id, undefined, tok)).json.conversation;
    const draft = full.messages.find((m) => m.dir === 'out');
    assert.ok(draft, JSON.stringify(full.messages));
    assert.equal(draft.body, 'Yes, we reply at night, even on weekends. The team confirms details.');
  } finally { await s.stop(); }
});
