// PLAN-3: /pricing shows the plans and top-ups the app enforces (lib/pricing.js), and promises nothing the app cannot do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.mjs';
import { SAAS_PLANS, EXTRA_PACKS } from '../lib/pricing.js';

const inr = (n) => '₹' + Number(n).toLocaleString('en-IN');

test('/pricing is served and matches the enforced plans and packs', async () => {
  const s = await startServer();
  try {
    const r = await fetch(s.base + '/pricing');
    assert.equal(r.status, 200);
    const html = await r.text();
    for (const p of SAAS_PLANS) {
      const card = html.split('data-plan="' + p.id + '"')[1].split('</ul>')[0];
      for (const t of [`<h3>${p.name}</h3>`, inr(p.priceInr), p.priceInr ? `${inr(p.gstInr)} with 18% GST` : p.note, p.creditsLine, ...p.features.map((f) => `<li>${f}</li>`)]) assert.ok(card.includes(t), p.id + ': ' + t);
    }
    for (const k of EXTRA_PACKS) assert.match(html, new RegExp(`<h3>${k.credits.toLocaleString('en-IN')} credits</h3><div class="price">${inr(k.priceInr)} `));
    assert.doesNotMatch(html, /annual|BYOK|own OpenRouter|14.day|12 months|1 credit\b|\/s\/ link/i);
  } finally { await s.stop(); }
});
