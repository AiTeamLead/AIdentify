// ONB-9.2: find the owner's business on Google (Places API, New) and return its public details for the onboarding "here is what I
// found" card. Server-side only: the key is read from GOOGLE_PLACES_KEY, never sent to the browser, never logged, never stored.
// Without the key the feature hides itself (placesOn() is false) and onboarding simply asks the questions.
// Everything returned is checked with OBRules before it is shown, and nothing is saved until the owner confirms.
import './onboarding-rules.js';

const R = () => globalThis.OBRules;
const key = () => String(process.env.GOOGLE_PLACES_KEY || '').trim();
const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
export const placesOn = () => !!key();

const FIELDS = ['places.id', 'places.displayName', 'places.formattedAddress', 'places.nationalPhoneNumber', 'places.websiteUri', 'places.regularOpeningHours.weekdayDescriptions', 'places.rating', 'places.userRatingCount'].join(',');

// "Monday: 9:00 AM – 6:00 PM" x7 -> "Mon-Sat 9:00 AM – 6:00 PM; Sun closed" would need locale parsing, so keep Google's own wording, short.
function hoursText(list) {
  const rows = Array.isArray(list) ? list.map((x) => String(x).replace(/ | /g, ' ')) : [];
  return clip(rows.map((r) => r.replace(/^(\w{3})\w*day/, '$1')).join('; '), 160);
}

/**
 * Look the business up by name and city. Returns { ok: true, facts: { name, address, phone, website, hours, rating, ratings, placeId } }
 * or { ok: false, reason }. Never throws. `fetchFn` is injectable so tests never touch the network.
 */
export async function findBusiness(biz, city, { fetchFn = fetch } = {}) {
  if (!placesOn()) return { ok: false, reason: 'off' };
  const q = clip(`${biz || ''} ${city || ''}`, 120);
  if (clip(biz, 60).length < 2) return { ok: false, reason: 'no_name' };
  let j;
  try {
    const r = await fetchFn('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': key(), 'X-Goog-FieldMask': FIELDS },
      body: JSON.stringify({ textQuery: q, pageSize: 1 }),
    });
    if (!r.ok) return { ok: false, reason: 'upstream' };
    j = await r.json();
  } catch { return { ok: false, reason: 'unreachable' }; }
  const p = j && Array.isArray(j.places) ? j.places[0] : null;
  if (!p) return { ok: false, reason: 'not_found' };
  const facts = {};
  const name = p.displayName && p.displayName.text;
  if (name) facts.name = clip(name, 60);
  if (p.formattedAddress) { const a = R().about(clip(p.formattedAddress, 120)); if (a.ok) facts.address = a.value; }
  if (p.nationalPhoneNumber) { const ph = R().phone(p.nationalPhoneNumber); if (ph.ok) facts.phone = ph.value.slice(3); }
  if (p.websiteUri) { const w = R().website(p.websiteUri); if (w.ok) facts.website = w.value; }
  const h = R().hours(hoursText(p.regularOpeningHours && p.regularOpeningHours.weekdayDescriptions));
  if (h.ok) facts.hours = h.value;
  if (typeof p.rating === 'number') { facts.rating = Math.round(p.rating * 10) / 10; if (Number.isFinite(p.userRatingCount)) facts.ratings = p.userRatingCount; }
  if (p.id) facts.placeId = clip(p.id, 80);
  return Object.keys(facts).length ? { ok: true, facts } : { ok: false, reason: 'not_found' };
}
