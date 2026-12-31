// FUN-1: a published funnel puts the person who fills it in into that owner's CRM, and nobody else's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';

const PW = 'Tr1ckyHorse#Blue92', CRON = 'cron-secret-for-funnel-test';
let srv, tok, other, funnel;
const ok = async (p, body, token = tok) => { const r = await srv.api(p, body, token); assert.equal(r.status, 200, p + ' ' + JSON.stringify(r.d)); return r.d; };
const signup = async (email) => {
  const token = (await srv.api('/api/auth/signup', { email, name: 'Owner', password: PW })).d.token;
  await ok('/api/clinic/profile', { biz: 'Pixel Growth', locations: ['Hyderabad'], services: ['SEO'], audience: ['Local business owners'], final: true }, token);
  await ok('/api/clinic/role', { role: 'marketing' }, token);
  return token;
};
const page = async (path) => { const r = await fetch(srv.base + path); return { status: r.status, html: await r.text() }; };
const send = async (code, fields) => { const r = await fetch(srv.base + '/f/' + code, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }); return { status: r.status, html: await r.text() }; };

test.before(async () => {
  srv = await startServer({ RATE_LIMIT: 'off', SAMPLE_DATA: 'off', CRON_SECRET: CRON });
  tok = await signup('fun-a@example.com');
  other = await signup('fun-b@example.com');
});
test.after(async () => { await srv?.stop(); });

test('a draft is not public; publishing makes it public; unpublishing hides it', async () => {
  funnel = (await ok('/api/funnels/create', { type: 'offer', headline: 'Free <audit>' })).funnel;
  assert.equal((await page('/f/' + funnel.code)).status, 404);
  await ok('/api/funnels/publish', { id: funnel.id });
  const p = await page('/f/' + funnel.code);
  assert.equal(p.status, 200);
  assert.ok(p.html.includes('Free &lt;audit&gt;') && !p.html.includes('<audit>'), 'words are escaped');
  await ok('/api/funnels/unpublish', { id: funnel.id });
  assert.equal((await page('/f/' + funnel.code)).status, 404);
  await ok('/api/funnels/publish', { id: funnel.id });
});

test('a filled form becomes a CRM enquiry with the funnel and consent, and is counted', async () => {
  const r = await send(funnel.code, { name: 'Asha Rao', phone: '98765 43210', email: 'asha@example.com', consent: 'yes', campaign: 'plan1', v: 'A' });
  assert.equal(r.status, 200);
  assert.ok(r.html.includes('data-done'));
  const c = await ok('/api/clinic');
  const e = c.enquiries.find((x) => x.name === 'Asha Rao');
  assert.equal(e.funnel, funnel.code);
  assert.equal(e.campaign, 'plan1');
  const row = (await ok('/api/funnels')).funnels[0];
  assert.equal(row.stats.leads, 1);
  assert.ok(row.stats.views >= 1);
});

test('the hidden robot field saves nothing, and another account cannot touch the funnel', async () => {
  await send(funnel.code, { name: 'Bot', phone: '98765 43211', website_url: 'spam' });
  assert.ok(!(await ok('/api/clinic')).enquiries.some((x) => x.name === 'Bot'));
  assert.equal((await ok('/api/funnels', undefined, other)).funnels.length, 0);
  assert.equal((await srv.api('/api/funnels/delete', { id: funnel.id }, other)).status, 404);
});

test('bad addresses are refused and the embed script is served', async () => {
  assert.equal((await srv.api('/api/funnels/save', { id: funnel.id, changes: { returnUrl: 'javascript:alert(1)' } }, tok)).status, 400);
  assert.equal((await srv.api('/api/funnels/save', { id: funnel.id, changes: { payment: { link: 'http://pay.example.com' } } }, tok)).status, 400);
  assert.ok((await page('/funnel.js')).html.includes('data-funnel'));
});

test('the tick is kept apart from upload consent and never re-enrols someone who opted out; follow-ups reach only those who ticked', async () => {
  const followup = (await ok('/api/funnels/followup', { id: funnel.id })).workflow;
  assert.equal((await ok('/api/funnels/followup', { id: funnel.id })).workflow.id, followup.id, 'no second workflow');
  await ok('/api/workflows/update', { id: followup.id, status: 'enabled' });
  await send(funnel.code, { name: 'Tick Yes', phone: '98765 43220', email: 'yes@example.com', consent: 'yes' });
  await send(funnel.code, { name: 'Tick No', phone: '98765 43221', email: 'no@example.com' });
  await ok('/api/outreach/optout', { email: 'gone@example.com' });
  await send(funnel.code, { name: 'Gone Away', phone: '98765 43222', email: 'gone@example.com', consent: 'yes' });
  for (let i = 0; i < 3; i++) await ok('/api/cron/tick', undefined, CRON); // runs the queued follow-up steps
  const mails = (await ok('/api/agents/approvals')).items.filter((a) => JSON.stringify(a).includes('Thank you for getting in touch'));
  assert.equal(mails.length, 1, 'one email waiting, for the person who ticked and did not opt out');
  assert.ok(JSON.stringify(mails[0]).includes('yes@example.com'));
  const c = await ok('/api/clinic');
  const person = (n) => c.patients.find((x) => x.name === n);
  assert.ok(person('Tick Yes').formConsent && !person('Tick Yes').consent);
  assert.ok(!person('Tick No').formConsent && !person('Gone Away').formConsent);
});
