// Reads what a customer wrote in an enquiry: what they need, their budget and how soon (LEAD-1). Rules only, no AI call,
// so a lead is scored the moment it arrives, also while the AI provider is down.
// It only reports what the words say. Anything unclear stays empty and the app asks for it, as before. The owner sees
// what was read and can change it. Plain data in, plain data out; nothing here saves or sends anything.
import { byRules, LEADISH } from './intent.js';

const DAY = 864e5, IST = 5.5 * 36e5;
const clean = (s, n = 1000) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

// ---------- budget ----------
const AMOUNT = '(?:₹|rs\\.?|inr)?\\s*(\\d[\\d,]*(?:\\.\\d+)?)\\s*(k|thousand|lakhs?|lacs?|l|crores?|cr)?\\b';
const UNIT = { k: 1e3, thousand: 1e3, lakh: 1e5, lakhs: 1e5, lac: 1e5, lacs: 1e5, l: 1e5, crore: 1e7, crores: 1e7, cr: 1e7 };
const CUE = '(?:budget|afford|spend|can pay|under|within|below|up ?to|upto|max(?:imum)?|less than|not more than)';
const rupees = (n, unit) => Math.round(Number(String(n).replace(/,/g, '')) * (UNIT[String(unit || '').toLowerCase()] || 1));
export function readBudget(text) {
  const t = clean(text);
  // the amount must stand next to a word that makes it a budget: "is this ₹5000?" is a question about our price, not their budget
  const near = new RegExp('\\b' + CUE + '\\b(?:\\s+(?:is|of|only|around|about|approx(?:imately)?|roughly|between|from|max(?:imum)?|up ?to|upto|under|within|below|for|this|it|has|be|to))*[\\s:=~-]*' + AMOUNT + '(?:\\s*(?:-|–|to|and)\\s*' + AMOUNT + ')?', 'i').exec(t)
    || new RegExp(AMOUNT + '(?:\\s*(?:-|–|to)\\s*' + AMOUNT + ')?\\s*(?:is\\s+)?(?:my|our|the)?\\s*(?:max(?:imum)?\\s+)?budget\\b', 'i').exec(t);
  if (!near) return 0;
  const [, a, ua, b, ub] = near;
  const after = t.slice(near.index + near[0].length);
  if (!ua && !b && /^\s*(?:%|percent|km|kms|kilomet|min|hour|day|week|month|year|people|persons?|sq|bhk|am\b|pm\b|st\b|nd\b|rd\b|th\b|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(after)) return 0;
  const value = b ? rupees(b, ub || ua) : rupees(a, ua); // a range: the top of it is what they can pay
  return value >= 100 && value <= 1e10 ? value : 0;
}

// ---------- how soon ----------
// Days from `now` until the day they name. null = they did not say.
function daysUntil(t, now) {
  const today = new Date(now + IST), dayStart = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const found = [];
  const past = (i) => /\b(?:since|from|last|on the last|visited on|was on)\s+(?:the\s+)?$/i.test(t.slice(Math.max(0, i - 24), i));
  const date = (d, m, i) => {
    if (d < 1 || d > 31 || m < 0 || m > 11 || past(i)) return;
    let at = Date.UTC(today.getUTCFullYear(), m, d);
    if (new Date(at).getUTCDate() !== d) return;
    if (at < dayStart) at = Date.UTC(today.getUTCFullYear() + 1, m, d);
    found.push(Math.round((at - dayStart) / DAY));
  };
  const monthNo = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase());
  for (const m of t.matchAll(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+' + MONTH + '\\b', 'gi'))) date(Number(m[1]), monthNo(m[2]), m.index);
  for (const m of t.matchAll(new RegExp('\\b' + MONTH + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\s*(?:%|k\\b|lakh))', 'gi'))) date(Number(m[2]), monthNo(m[1]), m.index);
  for (const m of t.matchAll(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](?:\d{4}|\d{2}))?\b(?!\s*(?:%|k\b|lakh|am\b|pm\b))/gi)) if (m[0].includes('/') || m[0].split(/[.-]/).length === 3) date(Number(m[1]), Number(m[2]) - 1, m.index);
  if (/\btoday\b|\btonight\b/i.test(t)) found.push(0);
  if (/\btomorrow\b|\btmrw\b|\btmr\b/i.test(t)) found.push(1);
  for (const m of t.matchAll(new RegExp('\\b(' + WEEKDAYS.join('|') + ')\\b', 'gi'))) {
    if (past(m.index) || /\b(?:every|open on|closed on|on)\s+$/i.test(t.slice(Math.max(0, m.index - 11), m.index)) && /\b(?:open|closed|every)\b/i.test(t)) continue;
    found.push((WEEKDAYS.indexOf(m[1].toLowerCase()) - today.getUTCDay() + 7) % 7);
  }
  if (/\b(?:this|coming) (?:week|weekend)\b|\bweekend\b/i.test(t)) found.push(5);
  if (/\bnext week\b/i.test(t)) found.push(7);
  if (/\bthis month\b/i.test(t)) found.push(25);
  if (/\bnext month\b/i.test(t)) found.push(31);
  if (/\bnext year\b/i.test(t)) found.push(200);
  for (const m of t.matchAll(/\b(?:in|within|after|next)\s+(?:about\s+|a\s+|the next\s+)?(\d{1,3}|one|two|three|four|five|six|a|few|couple of)?\s*(?:-|–|to)?\s*(\d{1,2})?\s*(day|week|month|year)s?\b/gi)) {
    const word = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, a: 1, few: 3, 'couple of': 2 };
    if (!m[1] && !m[2]) continue; // "next week" is read above
    const n = Number(m[2] || word[String(m[1]).toLowerCase()] || m[1]);
    found.push(n * { day: 1, week: 7, month: 30, year: 365 }[m[3].toLowerCase()]);
  }
  return found.length ? Math.min(...found) : null;
}
const NOW_RE = /\b(?:urgent(?:ly)?|emergency|asap|as soon as possible|immediate(?:ly)?|right away|at the earliest|severe (?:\w+ )?pain|in (?:a lot of |severe )?pain|tooth ?ache|paining|swelling|bleeding)\b/i;
const LATER_RE = /\b(?:just (?:asking|checking|enquiring|browsing)|no (?:hurry|rush)|not (?:urgent|immediately|in a hurry|sure when)|sometime later|not now)\b/i;
// The buckets each industry already has. Real estate counts in months, everyone else in weeks.
export function readTimeline(text, { kind = 'generic', now = Date.now() } = {}) {
  const t = clean(text);
  if (LATER_RE.test(t)) return '6+';
  if (NOW_RE.test(t)) return 'immediate';
  const d = daysUntil(t, now);
  if (d == null) return '';
  const [a, b, c] = kind === 're' ? [31, 92, 184] : [10, 31, 95];
  return d <= a ? 'immediate' : d <= b ? '1-3' : d <= c ? '3-6' : '6+';
}

// ---------- what they need ----------
const GENERIC = new Set('a an and at by for from in my of on or our the to with your care check class classes clinic consult consultation course dental general medical package plan plans program programme service services session sessions studio therapy treatment treatments work'.split(' '));
const stem = (w) => w.replace(/(?:ies)$/, 'y').replace(/(?:ing|es|s)$/, '');
const words = (s) => clean(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
const same = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && stem(a) === stem(b));
const NEG = new Set(['not', 'no', 'without', 'except', 'dont', 'never']);
// The owner's own service names come first: the lead then uses the words the owner uses.
export function readNeed(text, services = []) {
  const said = words(String(text || '').replace(/n[’']t\b/gi, ' not'));
  const has = (w) => said.some((s, i) => same(s, w) && !said.slice(Math.max(0, i - 2), i).some((x) => NEG.has(x)));
  let best = '', bestScore = 0;
  for (const raw of services) {
    const name = clean(raw, 80), all = words(name), key = all.filter((w) => !GENERIC.has(w));
    if (!key.length) { if (all.length > 1 && all.every(has) && bestScore < 1) { best = name; bestScore = 1; } continue; }
    const hit = key.filter(has).length;
    // More than half of the name. "whitening" alone also means "Teeth whitening": the last word names the service, and no other
    // service has it. "hair spa" is not "Hair cut": only the first word fits.
    const last = key[key.length - 1], alone = hit * 2 === key.length && has(last) && services.filter((x) => words(x).some((w) => same(w, last))).length === 1;
    if (hit * 2 <= key.length && !alone) continue;
    const score = hit + hit / key.length;
    if (score > bestScore) { best = name; bestScore = score; }
  }
  if (best) return best;
  // no service matched: the words after "I need", up to where the sentence turns to dates, money or anything else
  const m = /\b(?:i|we)?\s*(?:want|need|require|looking for|interested in|enquir(?:y|ing) (?:about|for)|details (?:of|about|for|on)|price (?:of|for)|cost (?:of|for)|how much (?:is|for|does))\s+(?:to (?:get|do|have|start|join|learn|buy)\s+)?(?:an?|the|some|your|my)?\s*([^.,;?!\n]+)/i.exec(clean(text));
  if (!m) return '';
  const phrase = clean(m[1].split(/\s+(?:before|after|by|on|in|under|within|below|for (?:my|our|the|a|an|this|next)|this|next|today|tomorrow|with(?:in)?|and|but|because|asap|urgently|cost|please|pls|around|at)\b/i)[0], 60);
  if (!/\p{L}{3}/u.test(phrase) || /^(?:to|know|ask|come|visit|book|call|more|details|information|info|help|it|this|that|you|appointment|slot|an appointment|price|prices)\b/i.test(phrase)) return '';
  return phrase.split(' ').length <= 7 ? phrase : '';
}

// ---------- the time they asked for, and what it is for ----------
const TIME = '(?:morning|afternoon|evening|night|\\d{1,2}(?:[:.]\\d{2})?\\s*(?:am|pm))';
export function readWhen(text) {
  const t = clean(text);
  const m = new RegExp('\\b((?:this |next |coming )?(?:' + WEEKDAYS.join('|') + ')|today|tomorrow|this weekend|weekend)(?:\\s+(?:at\\s+|in the\\s+)?(' + TIME + '))?', 'i').exec(t);
  if (!m || /\b(?:since|last|every|open(?: on)?|closed(?: on)?)\s+$/i.test(t.slice(Math.max(0, m.index - 11), m.index))) return '';
  const day = m[1].toLowerCase().replace(/(?:sun|mon|tues|wednes|thurs|fri|satur)day/, (w) => w[0].toUpperCase() + w.slice(1));
  return day + (m[2] ? ' ' + m[2].toLowerCase().replace(/\s*(am|pm)$/, (x, p) => ' ' + p.toUpperCase()) : '');
}
export function readOccasion(text) {
  const m = new RegExp("\\b(?:before|for)\\s+(?:my|our|the)\\s+((?:[a-z]+(?:[’']s)?\\s+)?(?:wedding|marriage|engagement|reception|party|function|event|interview|birthday|anniversary|exam|trip|vacation))(?:\\s+on\\s+(?:the\\s+)?(\\d{1,2}(?:st|nd|rd|th)?(?:\\s+of)?\\s+" + MONTH + '|' + MONTH + '\\s+\\d{1,2}))?', 'i').exec(clean(text));
  return m ? 'Before the ' + m[1].toLowerCase() + (m[2] ? ' on ' + m[2] : '') : '';
}
const BOOK_RE = /\b(?:book(?:ing)?|appointment|slot|site visit|schedule|(?:can|could|may|shall) (?:i|we) (?:come|visit|see|drop|walk)|(?:i|we)(?: wi|[’'])ll come|available (?:on|this|today|tomorrow)|free (?:on|this|today|tomorrow))\b/i;
const PRICE_RE = /\b(?:price|prices|pricing|cost|costs|how much|rates?|fees?|charges?|quote|quotation)\b/i;

// Real estate only: BHK, size and the areas the owner has in the catalogue.
function readHome(t, locations) {
  const bhk = /\b([1-9]|10)\s*-?\s*bhk\b/i.exec(t), size = /\b(\d[\d,]{2,6})\s*(?:sq\.?\s*(?:ft|feet)|sft|square feet)\b/i.exec(t), low = ' ' + words(t).join(' ') + ' ';
  return { bhk: bhk ? Number(bhk[1]) : /\bplot\b/i.test(t) ? 0 : null, size: size ? Number(size[1].replace(/,/g, '')) : 0,
    locations: [...new Set(locations.map((x) => clean(x, 40)).filter((x) => x.length >= 3 && low.includes(' ' + words(x).join(' ') + ' ')))].slice(0, 6) };
}

// Everything above in one call. Spam, thanks, complaints and "stop" are never read as a wish to buy.
export function readEnquiry(text, { kind = 'generic', services = [], locations = [], now = Date.now() } = {}) {
  const t = clean(text), empty = { need: '', budget: 0, timeline: '', extra: '', intent: '', when: '', bhk: null, size: 0, locations: [] };
  if (t.length < 4) return empty;
  const rule = byRules(t).intent;
  if (['spam', 'thanks', 'optout', 'complaint'].includes(rule) || /\bnot interested\b|\bwrong number\b/i.test(t)) return empty;
  const when = readWhen(t), occasion = readOccasion(t), budget = readBudget(t);
  const intent = BOOK_RE.test(t) ? 'booking' : PRICE_RE.test(t) ? 'price' : when && /\b(?:can|could|may|want|like|will)\b.{0,40}\b(?:come|get|have|visit|see)\b/i.test(t) ? 'booking' : rule === 'price' && budget ? 'info' : LEADISH.includes(rule) ? rule : ''; // a budget alone is not a question about our price
  return { ...empty, need: kind === 're' ? '' : readNeed(t, services), budget, timeline: readTimeline(t, { kind, now }),
    extra: [occasion, when ? 'Asked for ' + when : ''].filter(Boolean).join('. '), intent, when, ...(kind === 're' ? readHome(t, locations) : {}) };
}
