// ONB-9.2: Google Business lookup. The network is stubbed; a real key and a real business are UNVERIFIED (see docs/FIX-REPORT.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findBusiness, placesOn } from '../lib/google-places.js';

const reply = (body, ok = true) => async () => ({ ok, json: async () => body });

test('without GOOGLE_PLACES_KEY the feature is off and nothing is fetched', async () => {
  delete process.env.GOOGLE_PLACES_KEY;
  assert.equal(placesOn(), false);
  const r = await findBusiness('Smile Care', 'Hyderabad', { fetchFn: async () => { throw new Error('must not fetch'); } });
  assert.deepEqual([r.ok, r.reason], [false, 'off']);
});

test('a hit becomes checked facts; the key goes in a header, never in the URL or body; a missing field stays empty', async () => {
  process.env.GOOGLE_PLACES_KEY = 'test-key-123';
  try {
    let call;
    const fetchFn = async (url, init) => { call = { url, init }; return { ok: true, json: async () => ({ places: [{ id: 'ChIJabc', displayName: { text: 'Smile Care Dental' }, formattedAddress: '12 Road No 3, Hyderabad 500034', nationalPhoneNumber: '098765 43210', websiteUri: 'https://smilecare.example/', rating: 4.66, userRatingCount: 212, regularOpeningHours: { weekdayDescriptions: ['Monday: 9:00 AM – 6:00 PM', 'Sunday: Closed'] } }] }) }; };
    const r = await findBusiness('Smile Care', 'Hyderabad', { fetchFn });
    assert.equal(r.ok, true);
    assert.deepEqual(r.facts, { name: 'Smile Care Dental', address: '12 Road No 3, Hyderabad 500034', phone: '9876543210', website: 'https://smilecare.example/', hours: 'Mon: 9:00 AM – 6:00 PM; Sun: Closed', rating: 4.7, ratings: 212, placeId: 'ChIJabc' });
    assert.ok(!call.url.includes('test-key-123') && !call.init.body.includes('test-key-123'));
    assert.equal(call.init.headers['X-Goog-Api-Key'], 'test-key-123');
    assert.match(call.init.body, /Smile Care Hyderabad/);
    const sparse = await findBusiness('Smile Care', '', { fetchFn: reply({ places: [{ id: 'x1', displayName: { text: 'Smile Care' } }] }) });
    assert.deepEqual(sparse.facts, { name: 'Smile Care', placeId: 'x1' }); // no phone, address or website invented
  } finally { delete process.env.GOOGLE_PLACES_KEY; }
});

test('Google text that the server would refuse is dropped, not shown', async () => {
  process.env.GOOGLE_PLACES_KEY = 'test-key-123';
  try {
    const r = await findBusiness('Smile Care', 'X', { fetchFn: reply({ places: [{ id: 'p', displayName: { text: 'Smile Care' }, formattedAddress: '<b>12</b> Road', regularOpeningHours: { weekdayDescriptions: ['Monday: <b>9 AM</b> – 6 PM'] } }] }) });
    assert.deepEqual(r.facts, { name: 'Smile Care', placeId: 'p' });
  } finally { delete process.env.GOOGLE_PLACES_KEY; }
});

test('not found, an upstream error and a network failure are all quiet no-results', async () => {
  process.env.GOOGLE_PLACES_KEY = 'test-key-123';
  try {
    assert.equal((await findBusiness('Nobody Here', 'X', { fetchFn: reply({}) })).reason, 'not_found');
    assert.equal((await findBusiness('Nobody Here', 'X', { fetchFn: reply({}, false) })).reason, 'upstream');
    assert.equal((await findBusiness('Nobody Here', 'X', { fetchFn: async () => { throw new Error('down'); } })).reason, 'unreachable');
    assert.equal((await findBusiness('', 'X', { fetchFn: reply({}) })).reason, 'no_name');
  } finally { delete process.env.GOOGLE_PLACES_KEY; }
});
