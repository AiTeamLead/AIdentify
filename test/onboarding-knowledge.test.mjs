// ONB-9.5 / 9.6: what Chief is told about the business after onboarding, and what it still does not know.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clinicKnowledge, profileGaps } from '../lib/clinic.js';
import '../lib/onboarding-rules.js';

const store = (c) => ({ get: async (k) => (k === 'as_clinic:o@example.com' ? { v: JSON.stringify(c) } : null) });
const base = { role: 'dental', biz: 'Smile Care', city: 'Pune', phone: '919876543210', profile: { services: 'Check-up, Fillings', audience: 'Families', offer: '', prices: '', website: 'https://smilecare.example', hours: '', about: '', goal: '' } };

test('Chief is told the website, goal, hours, about and prices, and which facts are still unknown so it asks instead of guessing', async () => {
  const k = await clinicKnowledge(store({ ...base, profile: { ...base.profile, goal: 'more repeat patients', hours: 'Mon-Sat 9-6', about: 'Family dental clinic.', prices: 'Check-up Rs 500' } }), 'o@example.com');
  assert.match(k, /Website: https:\/\/smilecare\.example/); assert.match(k, /wants more of right now: more repeat patients/);
  assert.match(k, /Opening hours: Mon-Sat 9-6/); assert.match(k, /About the business.*Family dental clinic\./); assert.match(k, /Prices \(as the owner wrote them\): Check-up Rs 500/);
  assert.match(k, /Not known yet: current offer\. .*never guess/, 'only what is really missing is listed');
  assert.doesNotMatch(k, /Not known yet:.*(prices|opening hours|business phone)/);
  const bare = await clinicKnowledge(store({ ...base, phone: '' }), 'o@example.com');
  assert.match(bare, /Not known yet: prices, opening hours, business phone, current offer/);
  assert.doesNotMatch(bare, /Opening hours:|wants more of/);
});

test('profileGaps: a priced catalogue counts as knowing the prices; nothing is listed once everything is known', () => {
  assert.deepEqual(profileGaps({ ...base, phone: '' }).map((g) => g.key), ['prices', 'hours', 'phone', 'offers']);
  assert.ok(!profileGaps({ ...base, catalogue: [{ title: 'Whitening', price: 4000 }] }).some((g) => g.key === 'prices'));
  const full = { ...base, profile: { ...base.profile, prices: 'x', hours: 'y', offer: 'z' } };
  assert.deepEqual(profileGaps(full), []);
  for (const g of profileGaps({ ...base, phone: '' })) assert.ok(g.label && g.field && /\?$/.test(g.ask));
});
