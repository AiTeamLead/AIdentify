// Live copy audit regression checks: calculator plan matching, Funnel live status, Terms & White-Label alignment.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './helpers.mjs';
import { SAAS_PLANS } from '../lib/pricing.js';

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('home.html does not mark Funnel + chat widget as Coming soon and keeps Separate bill on all 6 tools', () => {
  const html = read('home.html');
  assert.doesNotMatch(html, /Funnel \+ chat widget[^<]*Coming soon/i);
  const sepBills = html.match(/<li class="tool-row">.*?Separate bill.*?<\/li>/g) || [];
  assert.equal(sepBills.length, 6, 'all 6 tools in The problem carry Separate bill');
  assert.match(html, /© 2027 AIdentify/);
});

test('home.js calculator requires Premium when Social media scheduler is on', () => {
  const js = read('home.js');
  const m = js.match(/const TOOLS = (\[[\s\S]*?\n  \]);/);
  assert.ok(m, 'TOOLS list exists');
  const tools = Function('return ' + m[1])();
  const soc = tools.find((t) => t.id === 'soc');
  assert.equal(soc.need, 'pro', 'Social media scheduler requires Premium (pro)');
  const allTotal = tools.reduce((s, t) => s + t.amt, 0);
  const stdTotal = tools.filter((t) => t.id !== 'soc').reduce((s, t) => s + t.amt, 0);
  const premGst = SAAS_PLANS.find((p) => p.id === 'pro').gstInr;
  const stdGst = SAAS_PLANS.find((p) => p.id === 'standard').gstInr;
  assert.equal(allTotal, 5700);
  assert.equal((allTotal - premGst) * 12, 11772, '6 tools including social vs Premium saves 11,772/year');
  assert.equal((stdTotal - stdGst) * 12, 38772, '5 Standard tools vs Standard saves 38,772/year');
});

test('terms.html matches lib/pricing.js and lib/credits.js (no 14-day, annual, fixed per-action, or 12-month expiry)', () => {
  const terms = read('terms.html');
  assert.doesNotMatch(terms, /14 days|Annual billing|2 months free|never a per-token charge|last 12 months|each billing date/i);
  assert.match(terms, /1st of each month/);
  assert.match(terms, /do not expire/);
});

test('white-label.html matches Agency price in lib/pricing.js and AIdentify branding', () => {
  const wl = read('white-label.html');
  assert.doesNotMatch(wl, /14,999|\bAaaS\b/);
  assert.match(wl, /₹9,999/);
  assert.match(wl, /₹11,799 with 18% GST/);
});
