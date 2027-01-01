import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';
import { fakeSMTP } from './mocks.mjs';

const PW = 'Tr1ckyHorse#Blue92';
const ENV = {
  RATE_LIMIT: 'off',
  SAMPLE_DATA: 'off',
  AI_PROVIDER: 'mock',
  AI_MOCK: 'on',
  CREDITS_ENFORCE: '1',
};

async function req(s, method, p, body, token, extraHeaders = {}) {
  const r = await fetch(s.base + p, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...extraHeaders,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  return { status: r.status, json };
}

async function signup(s, email, name = 'Test Owner') {
  const r = await req(s, 'POST', '/api/auth/signup', { email, name, password: PW });
  assert.equal(r.status, 200, 'signup failed: ' + JSON.stringify(r.json));
  return r.json.token;
}

test('P1-1: signed inbound lead webhook (JSON, GHL, form-urlencoded, dedupe, UTMs, consent, rotation, triggers)', async () => {
  const s = await startServer({ ...ENV, CRON_SECRET: 'cron-secret-wh' });
  try {
    const tok = await signup(s, 'wh-owner@example.com', 'Webhook Owner');

    // Get initial webhook URL
    const w1 = await req(s, 'GET', '/api/leads/webhook', undefined, tok);
    assert.equal(w1.status, 200);
    assert.match(w1.json.token, /^[a-f0-9]{48}$/);
    assert.ok(w1.json.url.includes('/api/webhooks/leads/' + w1.json.token));

    // Create an active workflow triggered by form.submitted so we confirm webhook triggers it
    const wfCreate = await req(s, 'POST', '/api/workflows/import', {
      name: 'Webhook welcome',
      trigger: { type: 'form.submitted' },
      steps: [{ id: 's1', type: 'tag', tag: 'wf:triggered', autonomy: 'auto' }],
    }, tok);
    assert.equal(wfCreate.status, 200, JSON.stringify(wfCreate.json));
    await req(s, 'POST', '/api/workflows/update', { id: wfCreate.json.workflow.id, status: 'enabled' }, tok);

    // 1. GHL JSON payload
    const ghlPayload = {
      first_name: 'Priya',
      last_name: 'Sharma',
      email: 'priya@clinic.in',
      phone: '+91 98765 43210',
      'EB Business Type': 'Dental Clinic',
      'EB Use Case': 'Website chat + WhatsApp follow-up',
      utm_source: 'facebook',
      utm_medium: 'paid_social',
      utm_campaign: 'aidentify_trial_test_jan27',
      utm_content: 'ad1',
      terms_and_conditions: 'yes',
      whatsapp_opt_in: true,
    };
    const r1 = await req(s, 'POST', '/api/webhooks/leads/' + w1.json.token, ghlPayload);
    assert.equal(r1.status, 200, JSON.stringify(r1.json));
    assert.equal(r1.json.ok, true);
    assert.equal(r1.json.created, true);

    // 2. Dedupe on second POST (form-urlencoded with same email, new utm_content)
    const formBody = new URLSearchParams({
      email: 'priya@clinic.in',
      utm_content: 'ad2',
      notes: 'Second submission',
    }).toString();
    const r2 = await fetch(s.base + '/api/webhooks/leads/' + w1.json.token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: formBody,
    });
    const j2 = await r2.json();
    assert.equal(r2.status, 200);
    assert.equal(j2.created, false);
    assert.equal(j2.updated, true);
    assert.equal(j2.id, r1.json.id);

    // Run cron tick so workflow executes
    await req(s, 'POST', '/api/cron/tick', {}, undefined, { authorization: 'Bearer cron-secret-wh' });

    // Verify stored lead fields, UTMs, consent, tags (including workflow tag)
    const leadsRes = await req(s, 'GET', '/api/leads', undefined, tok);
    const priya = leadsRes.json.leads.find((l) => l.email === 'priya@clinic.in');
    assert.ok(priya);
    assert.equal(priya.first_name, 'Priya');
    assert.equal(priya.company, 'Dental Clinic');
    assert.equal(priya.consent, 'Given');
    assert.equal(priya.whatsapp_opt_in, true);
    assert.equal(priya.utm.utm_source, 'facebook');
    assert.equal(priya.utm.utm_content, 'ad2');
    assert.ok(priya.tags.includes('utm:ad1'));
    assert.ok(priya.tags.includes('utm:ad2'));
    assert.ok(priya.tags.includes('wa:optin'));
    assert.ok(priya.tags.includes('wf:triggered'), 'Expected form.submitted workflow to fire and tag lead');

    // Validation: missing email and phone -> 400
    const bad = await req(s, 'POST', '/api/webhooks/leads/' + w1.json.token, { name: 'Nobody' });
    assert.equal(bad.status, 400);

    // Rotate secret -> old token returns 404, new token works
    const w2 = await req(s, 'POST', '/api/leads/webhook/rotate', {}, tok);
    assert.equal(w2.status, 200);
    assert.notEqual(w2.json.token, w1.json.token);

    const oldPost = await req(s, 'POST', '/api/webhooks/leads/' + w1.json.token, { email: 'a@b.com' });
    assert.equal(oldPost.status, 404);

    const newPost = await req(s, 'POST', '/api/webhooks/leads/' + w2.json.token, { email: 'fresh@b.com', name: 'Fresh' });
    assert.equal(newPost.status, 200);
    assert.equal(newPost.json.created, true);
  } finally {
    await s.stop();
  }
});

test('P1-2: lifecycle hooks to house workspace (no-op when unset, upserts + stage/tags + events when set)', async () => {
  // First verify no-op when HOUSE_WORKSPACE_EMAIL is unset
  const sOff = await startServer(ENV);
  try {
    const t = await signup(sOff, 'normal-user@example.com', 'Normal User');
    assert.ok(t);
  } finally {
    await sOff.stop();
  }

  // Now with HOUSE_WORKSPACE_EMAIL set
  const houseEmail = 'house@aidentify.site';
  const s = await startServer({ ...ENV, HOUSE_WORKSPACE_EMAIL: houseEmail });
  try {
    const houseTok = await signup(s, houseEmail, 'AIdentify House');
    // Sign up a new customer -> triggers app.signup asynchronously
    const custTok = await signup(s, 'salon@example.com', 'Glow Salon');
    // Activate customer by creating their chat widget -> triggers app.activated
    const wRes = await req(s, 'POST', '/api/frontdesk/widget', {}, custTok);
    assert.equal(wRes.status, 200);

    // Wait briefly for async non-blocking hooks to finish
    await new Promise((r) => setTimeout(r, 300));

    const leadsRes = await req(s, 'GET', '/api/leads', undefined, houseTok);
    const salon = leadsRes.json.leads.find((l) => l.email === 'salon@example.com');
    assert.ok(salon, 'Expected salon@example.com to be upserted in house workspace CRM');
    assert.equal(salon.stage, 'Activated');
    assert.ok(salon.tags.includes('app:signed-up'));
    assert.ok(salon.tags.includes('app:activated'));

    // Self-signup (house@aidentify.site) must NOT create a lead for itself
    const selfLead = leadsRes.json.leads.find((l) => l.email === houseEmail);
    assert.equal(selfLead, undefined);
  } finally {
    await s.stop();
  }
});

test('P1-3: WhatsApp workflow fallback (wa.me link on Approval card, mark sent, respects opt-out/consent)', async () => {
  const s = await startServer({ ...ENV, CRON_SECRET: 'cron-secret-123' });
  try {
    const tok = await signup(s, 'wa-fallback@example.com', 'WA Owner');

    // Create two leads: one opted in, one with whatsapp_opt_in=false
    const wh = await req(s, 'GET', '/api/leads/webhook', undefined, tok);
    await req(s, 'POST', '/api/webhooks/leads/' + wh.json.token, {
      name: 'Asha Rao', email: 'asha@example.com', phone: '9876543210', whatsapp_opt_in: true, consent: true,
    });
    await req(s, 'POST', '/api/webhooks/leads/' + wh.json.token, {
      name: 'No WA', email: 'nowa@example.com', phone: '9876543211', whatsapp_opt_in: false, consent: true,
    });

    // Create workflow with send_whatsapp step
    const wf = await req(s, 'POST', '/api/workflows/import', {
      name: 'WA Followup',
      trigger: { type: 'tag.added', tag: 'send-wa' },
      steps: [{ id: 's1', type: 'send_whatsapp', message: 'Hi {{first_name}}, welcome to AIdentify!', autonomy: 'needs_approval' }],
    }, tok);
    assert.equal(wf.status, 200);
    await req(s, 'POST', '/api/workflows/update', { id: wf.json.workflow.id, status: 'enabled' }, tok);

    const leads = (await req(s, 'GET', '/api/leads', undefined, tok)).json.leads;
    const asha = leads.find((l) => l.email === 'asha@example.com');
    const nowa = leads.find((l) => l.email === 'nowa@example.com');

    // Tag both leads to trigger workflow
    await req(s, 'POST', '/api/leads/tags', { ids: [asha.id, nowa.id], add: ['send-wa'] }, tok);

    // Run workflow tick
    const tick = await req(s, 'POST', '/api/cron/tick', {}, undefined, { authorization: 'Bearer cron-secret-123' });
    assert.equal(tick.status, 200);

    // Check approvals: Asha should have a WhatsApp approval card with wa_link & manual_whatsapp; No WA should be skipped
    const apprs = (await req(s, 'GET', '/api/agents/approvals?status=pending', undefined, tok)).json.items;
    const waAppr = apprs.find((a) => a.kind === 'whatsapp' && Number(a.lead_id) === Number(asha.id));
    assert.ok(waAppr, 'Expected WhatsApp approval card for Asha');
    assert.equal(waAppr.manual_whatsapp, true);
    assert.ok(waAppr.wa_link.startsWith('https://wa.me/919876543210?text='), 'wa_link: ' + waAppr.wa_link);
    assert.ok(decodeURIComponent(waAppr.wa_link).includes('Hi Asha, welcome to AIdentify!'));

    const nowaAppr = apprs.find((a) => a.kind === 'whatsapp' && Number(a.lead_id) === Number(nowa.id));
    assert.equal(nowaAppr, undefined, 'Lead with whatsapp_opt_in=false must not get a WhatsApp approval');

    // Approve / mark sent -> succeeds without WABA credentials
    const done = await req(s, 'POST', '/api/agents/approval', { id: waAppr.id, decision: 'approve' }, tok);
    assert.equal(done.status, 200);
    assert.equal(done.json.approval.status, 'done');
    assert.match(done.json.approval.result, /wa\.me/);
  } finally {
    await s.stop();
  }
});

test('P1-4: UTM capture + Meta Pixel on Funnels, and UTM capture on Website Chat Widget', async () => {
  const s = await startServer(ENV);
  try {
    const tok = await signup(s, 'funnel-utm@example.com', 'Funnel Owner');
    // Set up clinic workspace so captureLead works
    await req(s, 'POST', '/api/clinic/role', { role: 'dental' }, tok);
    await req(s, 'POST', '/api/clinic/profile', { biz: 'Glow Clinic', locations: ['Hyderabad'], services: ['Check-up'], audience: ['Families'], final: true }, tok);

    // Create & publish funnel with Meta Pixel ID
    const created = await req(s, 'POST', '/api/funnels/create', {
      type: 'offer', name: 'Meta Ad Funnel', headline: 'Start Free Trial', button: 'Get Started', metaPixelId: '123456789012345',
    }, tok);
    assert.equal(created.status, 200, JSON.stringify(created.json));
    const funnel = created.json.funnel;
    assert.equal(funnel.metaPixelId, '123456789012345');
    await req(s, 'POST', '/api/funnels/publish', { id: funnel.id }, tok);

    // GET funnel with UTMs -> HTML contains hidden UTM inputs + Meta Pixel PageView + CSP allows connect.facebook.net
    const pageRes = await fetch(s.base + '/f/' + funnel.code + '?utm_source=facebook&utm_medium=paid_social&utm_campaign=jan27&utm_content=ad3');
    const html = await pageRes.text();
    assert.equal(pageRes.status, 200);
    assert.ok(html.includes('name="utm_source" value="facebook"'));
    assert.ok(html.includes('name="utm_content" value="ad3"'));
    assert.ok(html.includes("fbq('init','123456789012345')"));
    assert.ok(html.includes("fbq('track','PageView')"));
    assert.ok(html.includes('https://connect.facebook.net'));

    // POST funnel form -> Thanks page fires fbq('track','Lead') and CRM lead has UTM fields + utm:ad3 tag
    const postRes = await fetch(s.base + '/f/' + funnel.code, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        name: 'Kiran Verma',
        phone: '9848012345',
        email: 'kiran@example.com',
        consent: 'yes',
        utm_source: 'facebook',
        utm_medium: 'paid_social',
        utm_campaign: 'jan27',
        utm_content: 'ad3',
      }).toString(),
    });
    const thanksHtml = await postRes.text();
    assert.equal(postRes.status, 200);
    assert.ok(thanksHtml.includes("fbq('track','Lead')"));

    const leads = (await req(s, 'GET', '/api/leads', undefined, tok)).json.leads;
    const kiran = leads.find((l) => l.email === 'kiran@example.com');
    assert.ok(kiran, 'Expected funnel lead in CRM');
    assert.equal(kiran.utm.utm_content, 'ad3');
    assert.ok(kiran.tags.includes('utm:ad3'));

    // Website chat widget: embed JS reads window.location.search UTMs and POST /c/:token/message saves them on the lead
    const w = await req(s, 'POST', '/api/frontdesk/widget', {}, tok);
    const wToken = w.json.widget.token;
    const jsRes = await fetch(s.base + '/c/' + wToken + '.js');
    const js = await jsRes.text();
    assert.ok(js.includes('utm_content') && js.includes('window.location.search'));

    const chatRes = await fetch(s.base + '/c/' + wToken + '/message', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        text: 'Hi, do you offer a free trial?',
        visitor: 'vis_test_12345678',
        utm: { utm_source: 'facebook', utm_campaign: 'jan27', utm_content: 'ad1' },
      }),
    });
    assert.equal(chatRes.status, 200);
    const leads2 = (await req(s, 'GET', '/api/leads', undefined, tok)).json.leads;
    const chatLead = leads2.find((l) => l.utm && l.utm.utm_content === 'ad1');
    assert.ok(chatLead, 'Expected website chat lead to have utm_content=ad1');
    assert.ok(chatLead.tags.includes('utm:ad1'));
  } finally {
    await s.stop();
  }
});

test('P1-5: generic transactional SMTP (SMTP_HOST/PORT/USER/PASS/FROM) for password reset & system emails', async () => {
  const smtp = await fakeSMTP();
  const s = await startServer({
    ...ENV,
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtp.port),
    SMTP_USER: 'brevo-user@example.com',
    SMTP_PASS: 'brevo-secret-key',
    SMTP_FROM: 'AIdentify <hello@aidentify.site>',
    SMTP_ALLOW_PRIVATE: 'on',
    EMAIL_PROVIDER: 'connected',
  });
  try {
    await signup(s, 'reset-me@example.com', 'Reset User');
    const prov = await req(s, 'GET', '/api/auth/providers');
    assert.equal(prov.json.emailVia, 'mail');

    const forgot = await req(s, 'POST', '/api/auth/forgot', { email: 'reset-me@example.com' });
    assert.equal(forgot.status, 200);
    assert.equal(forgot.json.mail, 'mail');
    assert.equal(smtp.mails.length, 1, 'Expected 1 password reset email via generic SMTP');
    assert.ok(smtp.mails[0].data.includes('reset-me@example.com'));
    assert.ok(smtp.mails[0].data.includes('hello@aidentify.site'));
  } finally {
    await s.stop();
    await smtp.close();
  }
});
