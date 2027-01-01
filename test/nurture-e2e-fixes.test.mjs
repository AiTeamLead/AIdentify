import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer } from './helpers.mjs';
import { normalizeWebhookPayload } from '../lib/lead-webhook.js';
import { normalizeIndianPhone } from '../lib/ghl-lead.js';

const PW = 'Tr1ckyHorse#Blue92';
const HOUSE = 'house@example.com';
const ENV = { RATE_LIMIT: 'off', SAMPLE_DATA: 'off', AI_PROVIDER: 'mock', AI_MOCK: 'on', HOUSE_WORKSPACE_EMAIL: HOUSE };
const UTM = { utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'aidentify_trial_test_jan27', utm_content: 'e2etest' };

async function req(s, method, p, body, token) {
  const r = await fetch(s.base + p, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, json: await r.json().catch(() => null) };
}
async function signup(s, email, extra = {}) {
  const r = await req(s, 'POST', '/api/auth/signup', { email, name: 'Test Owner', password: PW, ...extra });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  return r.json;
}
async function leads(s, token) {
  const r = await req(s, 'GET', '/api/leads', undefined, token);
  assert.equal(r.status, 200);
  return r.json.leads;
}
async function until(fn) {
  let value;
  for (let i = 0; i < 40; i++) {
    value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 100));
  }
  return value;
}

function ghl(extra = {}) {
  return {
    contact_id: 'ghl-contact-1',
    first_name: 'Test',
    last_name: 'Lead',
    full_name: 'Test Lead',
    email: 'new@example.com',
    phone: '090000 12345',
    tags: 'orbobot-lead,early-bird,source:funnel,consent:yes',
    contact_source: 'AIdentify form',
    'WhatsApp opt-in': ['Send me setup tips and replies on WhatsApp. I can reply STOP any time.'],
    'What kind of business?': 'Salon',
    'What do you want AI agents to do for you?': 'Answer enquiries',
    'How did you hear about us?': 'Facebook ad',
    attributionSource: { sessionSource: 'Direct traffic', url: 'https://aidentify.site/', utmSource: null, medium: 'form', mediumId: 'yZ7GUMb4VONHi1dPlfLr' },
    lastAttributionSource: {
      sessionSource: 'Paid Social', medium: 'form', mediumId: 'yZ7GUMb4VONHi1dPlfLr',
      url: 'https://aidentify.site/?' + new URLSearchParams(UTM),
      campaign: UTM.utm_campaign, utmSource: 'facebook', utmMedium: 'paid_social', utmContent: 'e2etest', referrer: null,
    },
    location: { id: 'location-1', name: 'AIdentify' },
    workflow: { id: 'workflow-1', name: 'Send lead to AIdentify' },
    ...extra,
  };
}

test('standard GoHighLevel payload maps latest attribution, custom fields, consent and namespaced tags', () => {
  const n = normalizeWebhookPayload(ghl());
  assert.deepEqual(
    Object.fromEntries(Object.entries(n.utm).filter(([, v]) => v)),
    UTM,
  );
  assert.deepEqual(n.details, { business_type: 'Salon', use_case: 'Answer enquiries', heard_from: 'Facebook ad' });
  assert.equal(n.emailConsentFlag, true);
  assert.equal(n.waConsentFlag, true);
  for (const t of ['orbobot-lead', 'early-bird', 'source:funnel', 'consent:yes']) {
    assert.ok(n.tags.includes('ghl:' + t), t);
    assert.ok(!n.tags.includes(t), t);
  }
  assert.ok(n.tags.includes('utm:e2etest'));

  // The live form saves its questions under the original HighLevel custom-field names.
  const legacy = normalizeWebhookPayload(ghl({
    'What kind of business?': undefined,
    'What do you want AI agents to do for you?': undefined,
    'How did you hear about us?': undefined,
    'EB Business Type': 'Coach',
    'EB Use Case': 'Follow up',
    'EB Heard From': 'Friend',
    'WhatsApp opt-in': [],
  }));
  assert.deepEqual(legacy.details, { business_type: 'Coach', use_case: 'Follow up', heard_from: 'Friend' });
  assert.notEqual(legacy.waConsentFlag, true);

  const urlOnly = normalizeWebhookPayload(ghl({
    attributionSource: { url: 'https://aidentify.site/?utm_source=google&utm_content=first' },
    lastAttributionSource: { pageUrl: 'https://aidentify.site/?' + new URLSearchParams({ ...UTM, utm_term: 'salon' }) },
  }));
  assert.deepEqual(urlOnly.utm, { ...UTM, utm_term: 'salon' });

  const firstOnly = normalizeWebhookPayload(ghl({
    attributionSource: { utmSource: 'google', utmCampaign: 'spring', utmContent: 'first', url: 'https://aidentify.site/' },
    lastAttributionSource: { sessionSource: 'Direct traffic', url: 'https://aidentify.site/' },
  }));
  assert.equal(firstOnly.utm.utm_source, 'google');
  assert.equal(firstOnly.utm.utm_campaign, 'spring');

  const other = ghl({
    tags: 'customer',
    attributionSource: {},
    lastAttributionSource: { url: 'https://customer.example/', medium: 'form', mediumId: 'another-form' },
  });
  assert.equal(normalizeWebhookPayload(other).emailConsentFlag, null);
  assert.equal(normalizeWebhookPayload({ ...other, terms_and_conditions: true }).emailConsentFlag, true);
  assert.equal(normalizeWebhookPayload({ ...other, customData: { 'I agree to receive onboarding emails and product updates from AIdentify. I can unsubscribe any time.': ['I agree'] } }).emailConsentFlag, true);
  assert.equal(normalizeWebhookPayload(ghl({ consent: false })).emailConsentFlag, false);
  assert.equal(normalizeWebhookPayload(ghl({ dnd: true })).emailConsentFlag, false);

  const nested = normalizeWebhookPayload(ghl({ customData: { utm_content: 'manual' } }));
  assert.equal(nested.utm.utm_content, 'manual');

  const generic = normalizeWebhookPayload({ email: 'a@example.com', tags: 'vip,partner' });
  assert.ok(generic.tags.includes('vip'));
  assert.equal(generic.emailConsentFlag, null);
});

test('Indian phone numbers normalize to +91 and ten digits; other international numbers stay international', () => {
  for (const p of ['090000 12345', '9000012345', '+91 90000 12345', '919000012345', '0091 9000012345', '+91 09000012345']) {
    assert.equal(normalizeIndianPhone(p), '+919000012345', p);
  }
  assert.equal(normalizeIndianPhone('+1 415 555 0100'), '+1 415 555 0100');
  assert.equal(normalizeIndianPhone('4155550100', 'US'), '4155550100');
});

test('webhook dedupe updates contact details and attribution, keeps history, and preserves opt-outs', async () => {
  const s = await startServer(ENV);
  try {
    const house = (await signup(s, HOUSE)).token;
    const wh = (await req(s, 'GET', '/api/leads/webhook', undefined, house)).json.token;
    const post = async (body) => {
      const r = await req(s, 'POST', '/api/webhooks/leads/' + wh, body);
      assert.equal(r.status, 200, JSON.stringify(r.json));
      return r.json;
    };

    const old = await post(ghl({
      email: 'old@example.com',
      lastAttributionSource: { url: 'https://aidentify.site/?utm_source=facebook&utm_medium=paid_social&utm_campaign=aidentify_trial_test_jan27&utm_content=ad1&utm_term=old' },
    }));
    const next = await post(ghl());
    assert.equal(next.id, old.id);
    assert.equal(next.created, false);
    let [l] = await leads(s, house);
    assert.equal(l.email, 'new@example.com');
    assert.equal(l.phone, '+919000012345');
    assert.deepEqual(l.utm, UTM);
    assert.equal(l.contact_history[0].previous, 'old@example.com');
    assert.equal(l.utm_history[0].utm.utm_content, 'ad1');
    assert.equal(l.utm_history.at(-1).utm.utm_content, 'e2etest');
    assert.ok(l.tags.includes('utm:ad1'));
    assert.ok(l.tags.includes('utm:e2etest'));
    assert.ok(!l.tags.includes('early-bird'));
    assert.ok(l.tags.includes('ghl:early-bird'));
    assert.equal(l.business_type, 'Salon');
    assert.equal(l.use_case, 'Answer enquiries');
    assert.equal(l.heard_from, 'Facebook ad');
    assert.equal(l.consent, 'Given');
    assert.equal(l.whatsapp_opt_in, true);

    // A submission without contact or attribution data must not erase stored values.
    await post({ email: 'new@example.com' });
    [l] = await leads(s, house);
    assert.equal(l.phone, '+919000012345');
    assert.deepEqual(l.utm, UTM);

    const phoneOnly = await post({ phone: '09000054321', name: 'Phone Only' });
    await post(ghl({ phone: '9000054321', email: 'filled@example.com' }));
    let all = await leads(s, house);
    assert.equal(all.find((x) => x.id === phoneOnly.id).email, 'filled@example.com');

    const emailOnly = await post({ email: 'email-only@example.com', consent: false });
    await post(ghl({ email: 'email-only@example.com', phone: '09000067890' }));
    all = await leads(s, house);
    const opted = all.find((x) => x.id === emailOnly.id);
    assert.equal(opted.phone, '+919000067890');
    assert.equal(opted.consent, 'Opted out');
    assert.equal(opted.email_consent, false);

    await signup(s, 'new@example.com', { utm: { ...UTM, utm_content: 'signup-ad' } });
    const signed = await until(async () => (await leads(s, house)).find((x) => x.id === old.id && x.tags.includes('app:signed-up')));
    assert.ok(signed, 'signup should update the matching house lead');
    assert.equal(signed.utm.utm_content, 'signup-ad');
    assert.ok(signed.tags.includes('utm:signup-ad'));
    assert.equal((await leads(s, house)).filter((x) => x.email === 'new@example.com').length, 1);
  } finally { await s.stop(); }
});

test('/signup serves a generic page and preserves UTMs through redirects into the user and house CRM', async () => {
  const s = await startServer(ENV);
  try {
    const house = (await signup(s, HOUSE)).token;
    const qs = new URLSearchParams(UTM).toString();
    for (const p of ['/signup', '/signup/?' + qs]) {
      const r = await fetch(s.base + p, { redirect: 'manual' });
      assert.equal(r.status, 200, p);
      assert.equal(r.headers.get('location'), null);
    }
    const reg = await fetch(s.base + '/register?' + qs, { redirect: 'manual' });
    assert.equal(reg.status, 302);
    assert.equal(reg.headers.get('location'), '/signup?' + qs);
    const login = await fetch(s.base + '/login?' + qs, { redirect: 'manual' });
    assert.equal(login.headers.get('location'), '/Aesthetic?' + qs);
    const forgot = await fetch(s.base + '/forgot-password?' + qs, { redirect: 'manual' });
    assert.equal(forgot.headers.get('location'), '/Aesthetic?' + qs + '#forgot');
    assert.equal((await fetch(s.base + '/Aesthetic', { redirect: 'manual' })).status, 200);

    const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
    assert.ok(!vercel.redirects.some((r) => r.source === '/signup'));
    assert.ok(vercel.rewrites.some((r) => r.source === '/signup' && r.destination === '/clinic.html'));

    const u = await signup(s, 'direct@example.com', { utm: { ...UTM, ignored: 'x' }, signup_industry: 'studio' });
    assert.deepEqual(u.user.utm, UTM);
    assert.equal(u.user.signup_industry, 'studio');
    const me = await req(s, 'GET', '/api/auth/me', undefined, u.token);
    assert.deepEqual(me.json.user.utm, UTM);

    const lead = await until(async () => (await leads(s, house)).find((x) => x.email === 'direct@example.com'));
    assert.ok(lead);
    assert.deepEqual(lead.utm, UTM);
    assert.ok(lead.tags.includes('utm:e2etest'));

    const w = await req(s, 'POST', '/api/frontdesk/widget', {}, u.token);
    assert.equal(w.status, 200);
    const active = await until(async () => (await leads(s, house)).find((x) => x.email === 'direct@example.com' && x.tags.includes('app:activated')));
    assert.ok(active);
    assert.deepEqual(active.utm, UTM);

    const plain = await signup(s, 'plain@example.com');
    assert.equal(plain.user.utm, undefined);
    assert.equal(plain.user.signup_industry, undefined);
    const invalid = await signup(s, 'invalid-choice@example.com', { signup_industry: 'toString' });
    assert.equal(invalid.user.signup_industry, undefined);
  } finally { await s.stop(); }
});

const EXE = [process.env.BROWSER_EXECUTABLE, '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', '/usr/bin/google-chrome'].find((p) => p && fs.existsSync(p));
let pw = null; try { pw = await import('playwright'); } catch { /* not installed */ }

test('browser: generic /signup offers a business choice, keeps UTMs, and /Aesthetic remains vertical-specific', { skip: (!EXE || !pw) && 'no browser' }, async () => {
  const s = await startServer(ENV);
  let browser;
  try {
    const house = (await signup(s, HOUSE)).token;
    browser = await pw.chromium.launch({ executablePath: EXE });
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));

    // A previous visit to a vertical page in the same tab must not carry its industry into /signup.
    await page.goto(s.base + '/Aesthetic#signup');
    await page.waitForSelector('form[data-act="auth"] input[name="name"]');
    assert.match(await page.locator('.landing').innerText(), /Skin, hair and aesthetic clinic/);

    const qs = new URLSearchParams(UTM).toString();
    await page.goto(s.base + '/signup?' + qs);
    await page.waitForSelector('#signup-industry');
    await page.waitForFunction(() => document.querySelectorAll('#signup-industry option').length > 1);
    assert.equal(new URL(page.url()).pathname, '/signup');
    assert.equal(new URL(page.url()).searchParams.get('utm_content'), 'e2etest');
    assert.equal(await page.locator('#signup-industry').inputValue(), '');
    assert.doesNotMatch(await page.locator('body').innerText(), /The team is set up for skin, hair and aesthetic clinic/i);
    assert.equal(await page.locator('.dom-badge').count(), 0);
    assert.match(await page.locator('form[data-act="auth"] h1').innerText(), /Create your account/);

    await page.fill('input[name="name"]', 'Salon Owner');
    await page.fill('input[name="email"]', 'browser-salon@example.com');
    await page.fill('input[name="password"]', PW);
    await page.selectOption('#signup-industry', 'studio');
    await page.click('form[data-act="auth"] button[type="submit"]');
    await page.waitForFunction(() => document.querySelector('form[data-act="auth"] h1')?.textContent === 'Sign in');
    assert.equal(new URL(page.url()).pathname, '/signup');

    const stored = await until(async () => (await leads(s, house)).find((x) => x.email === 'browser-salon@example.com'));
    assert.ok(stored);
    assert.deepEqual(stored.utm, UTM);

    await page.fill('input[name="password"]', PW);
    await page.click('form[data-act="auth"] button[type="submit"]');
    await page.waitForSelector('#of-industry');
    assert.equal(await page.locator('#of-industry').inputValue(), 'studio');

    const second = await browser.newContext();
    const p2 = await second.newPage();
    await p2.goto(s.base + '/signup');
    await p2.waitForSelector('#signup-industry');
    await p2.fill('input[name="name"]', 'Other Owner');
    await p2.fill('input[name="email"]', 'browser-none@example.com');
    await p2.fill('input[name="password"]', PW);
    await p2.click('form[data-act="auth"] button[type="submit"]');
    await p2.waitForFunction(() => document.querySelector('form[data-act="auth"] h1')?.textContent === 'Sign in');
    await p2.fill('input[name="password"]', PW);
    await p2.click('form[data-act="auth"] button[type="submit"]');
    await p2.waitForSelector('#of-industry');
    assert.equal(await p2.locator('#of-industry').inputValue(), '');
    assert.deepEqual(errors, []);
  } finally {
    if (browser) await browser.close();
    await s.stop();
  }
});
