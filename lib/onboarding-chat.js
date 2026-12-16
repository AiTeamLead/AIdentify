// ONB-7.2: Chief runs onboarding as a conversation. The owner types plain answers. ONB-9.7 adds tap-to-answer shortcuts (quickReplies in
// onboarding-script.js): each one only sends text the owner could have typed, so there are still no option widgets that change what is accepted.
//
// This file is a pure step machine: (draft, typed text) -> (new draft, Chief's lines). It never touches storage or the
// network. Every sentence Chief says comes from lib/onboarding-script.js (the fixed question script); this file only decides what happens
// next. Every answer is checked with OBRules (lib/onboarding-rules.js), the same rules the old form used, and the final
// save goes through the normal /api/clinic/profile and /api/clinic/role routes (see `finish` in lib/clinic.js), which
// re-check everything again. No rule is duplicated here and no industry has its own branch: wording comes from the pack.
import './onboarding-rules.js';
import { PACKS, PACK_IDS } from './clinic-packs.js';
import { STEPS as SCRIPT_STEPS, TOTAL as SCRIPT_TOTAL, ask as scriptAsk, placeholder as scriptPh, quickReplies, SAY } from './onboarding-script.js';

const R = () => globalThis.OBRules;
export const STEPS = SCRIPT_STEPS;
export const MAX_TEXT = 500;
const TOTAL = SCRIPT_TOTAL; // questions the owner answers (the last step is the confirmation)

const norm = (t) => String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
const lc = (t) => norm(t).toLowerCase().replace(/[.!?\s]+$/g, '');
const YES = /^(yes|y|yeah|yep|yup|ok|okay|sure|correct|right|confirm|confirmed|go|go ahead|looks good|looks right|that'?s right|that is right|create( it| my team)?|done)$/;
const NONE = /^(none|no|nope|nothing|skip|n\/a|na|no offers?|not now|later|no thanks|no website|no instagram|(?:i\s+)?(?:don['’]?t|do not) have (?:one|any)(?: yet)?)$/;

// ---------- what Chief says, from the pack (labels and suggestions are examples inside a sentence, never buttons) ----------
function look(ob) {
  const id = ob.role;
  if (id && id !== 'other' && PACKS[id]) {
    const p = PACKS[id];
    return { title: p.title, who: (p.labels && p.labels.who) || p.who || 'customers', place: (p.labels && p.labels.place) || 'business',
      services: (p.suggest && p.suggest.services) || [], audience: (p.suggest && p.suggest.audience) || [], offers: (p.suggest && p.suggest.offers) || [] };
  }
  const k = R().kitFor(ob.businessType || '');
  return { title: ob.businessType || 'business', who: k.who || 'customers', place: 'business', services: k.services || [], audience: k.audience || [], offers: k.offers || [] };
}
// What the script needs to know about the industry: the pack's own words, never a branch on which industry it is.
const wording = (ob) => ({
  ...look(ob),
  hintTitle: ob.hint && PACKS[ob.hint] ? PACKS[ob.hint].title.toLowerCase() : '',
  ambigTitles: (ob.ambig || []).filter((id) => PACKS[id]).map((id) => PACKS[id].title.toLowerCase()),
});
const ASK = {};
for (const id of ['role', 'role2', 'type', 'biz', 'locations', 'locations2', 'web', 'found', 'services', 'audience', 'goal', 'offers', 'phone']) ASK[id] = (ob) => scriptAsk(id, ob, wording(ob));
const FIELD_STEP = { biz: 'biz', locations: 'locations', services: 'services', offers: 'offers', audience: 'audience', phone: 'phone', web: 'web', goal: 'goal' };
const FIELD_WORDS = [
  [/^(name|business( name)?|biz|title)$/, 'biz'],
  [/^(city|cities|location|locations|place|places|where|area|areas)$/, 'locations'],
  [/^(service|services|offering|offerings|what i offer)$/, 'services'],
  [/^(offer|offers|discount|discounts)$/, 'offers'],
  [/^(phone|phone number|number|mobile|contact|whatsapp)$/, 'phone'],
  [/^(website|web|site|link|instagram|insta|social)$/, 'web'],
  [/^(audience|customers?|clients?|patients?|students?|members?|guests?|travellers?|who)$/, 'audience'],
  [/^(goal|goals|priority|priorities)$/, 'goal'],
  [/^(industry|type|business type|category|kind)$/, 'role'],
];

// The numbered questions: the "found" card belongs to the link question, and the summary is the last one.
const QSTEPS = STEPS.filter((x) => x !== 'found' && x !== 'confirm');
export const progressOf = (ob) => {
  if (ob.step === 'done' || ob.step === 'confirm') return { n: TOTAL, of: TOTAL };
  const base = ob.step === 'role2' || ob.step === 'type' ? 'role' : ob.step === 'locations2' ? 'locations' : ob.step === 'found' ? 'web' : ob.step;
  const i = QSTEPS.indexOf(base);
  return { n: i < 0 ? TOTAL : Math.min(i + 1, TOTAL), of: TOTAL };
};

/** What the empty answer box shows for the draft's current step (from the script). */
export const placeholderOf = (ob) => (ob.step === 'done' ? '' : scriptPh(ob.step, ob, wording(ob)));

export function initialOb(hint) {
  const h = typeof hint === 'string' && PACKS[hint] && hint !== 'other' ? hint : '';
  return { step: 'role', hint: h };
}

// ---------- reading what was typed ----------
// Services, customers and offers are separated by commas, semicolons or new lines ONLY: items such as
// "Manicure and pedicure" or "Startups and founders" contain "and" and must stay whole.
const splitItems = (text) => String(text).split(/[,;\n]+/).map(norm).filter(Boolean);
// Places are different: "Hyderabad and Secunderabad" is two places.
const splitPlaces = (text) => String(text).split(/[,;\n]+|\s+(?:and|&)\s+/i).map(norm).filter(Boolean);
const LEAD = /^(?:(?:my|our)\s+(?:services?|customers?|clients?|patients?|students?|offers?|audience|cities|city|locations?)\s*(?:are|is|include|includes|:)?|we\s+(?:offer|do|provide|serve|sell|work in|are in|are at|operate in)|i\s+(?:offer|do|provide|serve|work in|am in)|mainly|mostly|(?:in|at)\s+)\s*:?\s*/i;
const unlead = (t) => { const s = norm(t); const x = s.replace(LEAD, ''); return x && x !== s ? x : s; };
const NAME_LEAD = /^(?:(?:my|our)\s+(?:business|clinic|company|agency|studio|firm|shop|store|salon|gym|institute|practice)\s+(?:is\s+)?(?:called|named)|(?:it'?s|it is|this is|we are|we'?re)\s+(?:called|named)?|(?:the\s+)?name\s+is|called|named|i\s+run|my\s+name\s+is)\s+/i;
const unname = (t) => { const s = norm(t); const x = s.replace(NAME_LEAD, ''); return x && x !== s ? x : s; };

const OTHER = /\b(other|something else|none of (these|them|those)|not (in|on) (the|this) list|different)\b/;
// Pick the industry from words. Uses the pack titles and the shared INDUSTRY_WORDS table (OBRules); no table of its own.
function guessRole(text, only) {
  const T = lc(text);
  if (OTHER.test(T)) return { other: true };
  const tokens = T.match(/[a-z]{3,}/g) || [];
  if (!tokens.length) return null;
  const ids = (only && only.length ? only : PACK_IDS).filter((id) => id !== 'other');
  const titleTok = {}; const count = {};
  for (const id of PACK_IDS) { if (id === 'other') continue; titleTok[id] = [...new Set((PACKS[id].title.toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !['and', 'the', 'other'].includes(w)))]; for (const w of titleTok[id]) count[w] = (count[w] || 0) + 1; }
  const words = R().INDUSTRY_WORDS;
  const scored = ids.map((id) => {
    let s = 0;
    for (const w of titleTok[id]) if (count[w] === 1 && tokens.includes(w)) s += 3;
    if (tokens.includes(id)) s += 3;
    const dict = String(words[id] || '').split(' ').filter(Boolean);
    for (const t of tokens) if (dict.some((w) => t.startsWith(w) || (w.length >= 4 && t.length >= 4 && w.startsWith(t)))) s += 1;
    return { id, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
  if (!scored.length) return null;
  const top = scored[0];
  const tied = scored.filter((x) => x.s === top.s).slice(0, 3);
  if (tied.length > 1) return { ambig: tied.map((x) => x.id) };
  return top.s >= 3 ? { id: top.id } : { ambig: [top.id] }; // a weak match is confirmed, never assumed
}

// The next question. 'found' is entered only by the link answer (when something was read), never by walking forward; services and
// customers that were read and accepted are not asked again.
const nextOf = (ob) => {
  for (let i = STEPS.indexOf(ob.step) + 1; i < STEPS.length; i++) {
    const s = STEPS[i];
    if (s === 'found') continue;
    if ((s === 'services' || s === 'audience') && (ob.pre || []).includes(s)) continue;
    return s;
  }
  return 'confirm';
};
// One step back. The "found" card only counts while it is still waiting for an answer.
const prevOf = (ob, base) => {
  let i = STEPS.indexOf(base) - 1;
  while (i > 0 && STEPS[i] === 'found' && !(ob.found && ob.found.f && Object.keys(ob.found.f).length)) i--;
  return STEPS[Math.max(i, 0)];
};

// Merge what Google and the page said into one card: Google leads on phone, address and hours, the page on services, customers and
// the description. `s` remembers where each line came from so the card can say so.
const FACT_KEYS = ['services', 'audience', 'phone', 'address', 'hours', 'about'];
function mergeFound(site, g) {
  const f = {}, s = {};
  const put = (k, v, src) => { if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length) || f[k] !== undefined) return; f[k] = v; s[k] = src; };
  if (g && g.ok) { for (const k of ['phone', 'address', 'hours']) put(k, g.facts[k], 'google'); put('rating', g.facts.rating, 'google'); put('ratings', g.facts.ratings, 'google'); put('website', g.facts.website, 'google'); }
  if (site && site.ok) for (const k of FACT_KEYS) put(k, site.facts[k], site.source);
  return { f, s };
}
/**
 * ONB-10: what the onboarding form's "Fill in the rest for me" button shows. Reads the link and looks the business up on Google at the same
 * time (each only when its lookup is available and there is something to look up). A lookup that fails is never fatal. Saves nothing: the
 * owner checks the facts and edits them in the form. `io` is the same { enrich, places, google } that turn() gets.
 * @returns {{ facts: object, sources: object }} facts by field (services, audience, phone, address, hours, about, website) and where each came from
 */
export async function prefill(io, { link = '', biz = '', city = '', role = '' } = {}) {
  const i = io || {};
  const quiet = (fn) => { try { return Promise.resolve(fn()).catch(() => null); } catch { return Promise.resolve(null); } };
  const [site, g] = await Promise.all([
    link && i.enrich ? quiet(() => i.enrich(link, { role })) : null,
    i.google && i.places && biz ? quiet(() => i.places(biz, city)) : null,
  ]);
  const found = mergeFound(site, g);
  delete found.f.rating; delete found.f.ratings; // the form has no box for them
  return { facts: found.f, sources: found.s };
}
// The owner said yes: keep what was read (never over an answer already typed), and remember which questions need no asking.
function acceptFound(c) {
  const f = (c.found && c.found.f) || {}, n = { ...c }; delete n.found;
  const pre = [];
  if (f.services && f.services.length && !(n.services || []).length) { n.services = f.services; pre.push('services'); }
  if (f.audience && f.audience.length && !(n.audience || []).length) { n.audience = f.audience; pre.push('audience'); }
  if (f.phone && !n.phone) n.phone = f.phone;
  if (f.address) n.address = f.address;
  if (f.hours) n.hours = f.hours;
  if (f.about) n.about = f.about;
  if (f.website && !n.web) n.web = f.website;
  n.pre = pre;
  return n;
}

const summary = (ob) => SAY.summary(ob, look(ob), R().cityLine(ob.locations || []));

// Move on after a valid answer: back to the confirmation after a "change …", otherwise to the next question.
function advance(ob, ack) {
  const next = ob.returnTo ? 'confirm' : nextOf(ob);
  const n = { ...ob, step: next }; delete n.returnTo; delete n.cityQ;
  return { ob: n, say: next === 'confirm' ? [...ack, ...summary(n)] : [...ack, ...ASK[next](n)], done: false };
}

/**
 * One turn of the conversation.
 * @param {object|null} ob     the saved draft (null on the first turn)
 * @param {string} text        what the owner typed ('' on the first turn / when resuming)
 * @param {object} io          { finish(answers) -> { clinic }, hint }  finish performs the real save and may throw an HttpError
 * @returns {{ ob, say: string[], done: boolean, clinic?: object, step: string, progress: object, placeholder: string }}
 */
export async function turn(ob, text, io = {}) {
  const r = R();
  const fresh = !ob && !norm(text); // a first message that already holds an answer is read as one, not answered with the greeting
  let cur = ob ? { ...ob } : initialOb(io.hint);
  cur.g = io.google ? 1 : 0; // the Google lookup is offered only when the server has it
  const raw = norm(text).slice(0, MAX_TEXT);
  const T = lc(raw);
  const out = async () => {
    const res = await step();
    return { ...res, step: res.ob.step, progress: progressOf(res.ob), placeholder: placeholderOf(res.ob), replies: res.done ? [] : quickReplies(res.ob) };
  };

  async function step() {
    if (fresh) return { ob: cur, say: [...SAY.intro(), ...ASK.role(cur)], done: false };
    if (!raw) return { ob: cur, say: cur.step === 'confirm' ? summary(cur) : ASK[cur.step](cur), done: false };

    // commands that work at every step
    if (/^(start over|restart|reset|begin again)$/.test(T)) { const n = initialOb(cur.hint); return { ob: n, say: [SAY.restart(), ...ASK.role(n)], done: false }; }
    if (/^(back|go back|previous|undo)$/.test(T)) {
      if (cur.step === 'locations2') { const n = { ...cur, step: 'locations' }; delete n.cityQ; return { ob: n, say: [SAY.back(), ...ASK.locations(n)], done: false }; }
      const base = cur.step === 'role2' || cur.step === 'type' ? 'role' : cur.step;
      const i = STEPS.indexOf(base);
      if (i < 0) { const n = { ...cur, step: 'confirm' }; delete n.returnTo; return { ob: n, say: [SAY.back(), ...summary(n)], done: false }; } // phone/offers are reached only from "change …"
      if (i === 0) return { ob: { ...cur, step: 'role', ambig: undefined }, say: ASK.role(cur), done: false };
      const n = { ...cur, step: prevOf(cur, base) }; delete n.returnTo;
      return { ob: n, say: [SAY.back(), ...ASK[n.step](n)], done: false };
    }
    if (/^(help|\?|what|why)$/.test(T)) return { ob: cur, say: [SAY.help(), ...(cur.step === 'confirm' ? summary(cur) : ASK[cur.step](cur))], done: false };

    // "change services" from anywhere after the first answers
    const ch = /^(?:change|edit|fix|update|redo)\s+(?:my\s+|the\s+)?(.+)$/.exec(T);
    if (ch && cur.role && cur.step !== 'role' && cur.step !== 'role2' && cur.step !== 'type') {
      const hit = FIELD_WORDS.find(([re]) => re.test(ch[1]));
      if (hit) {
        const f = hit[1];
        if (f === 'role') { const n = { ...cur, step: 'role', returnTo: 'confirm', hintNo: true }; delete n.cityQ; return { ob: n, say: ASK.role(n), done: false }; }
        const n = { ...(cur.step === 'found' ? acceptFound(cur) : cur), step: FIELD_STEP[f], returnTo: 'confirm' }; delete n.cityQ;
        return { ob: n, say: ASK[n.step](n), done: false };
      }
    }

    switch (cur.step) {
      case 'role': {
        if (cur.hint && !cur.hintNo && PACKS[cur.hint]) {
          if (YES.test(T)) return afterRole({ ...cur, role: cur.hint }, SAY.roleYes(PACKS[cur.hint].title.toLowerCase()));
          cur = { ...cur, hintNo: true };
        }
        return readRole(cur, raw);
      }
      case 'role2': {
        if (cur.ambig && cur.ambig.length === 1) {
          if (YES.test(T)) return afterRole({ ...cur, role: cur.ambig[0], ambig: undefined }, SAY.roleYes(PACKS[cur.ambig[0]].title.toLowerCase()));
          if (NONE.test(T)) { const n = { ...cur, step: 'role', ambig: undefined, hintNo: true }; return { ob: n, say: [SAY.roleNone()], done: false }; }
        }
        return readRole(cur, raw, cur.ambig, true);
      }
      case 'type': {
        if (YES.test(T) || NONE.test(T) || OTHER.test(T) || r.nonsense(raw)) return { ob: cur, say: [SAY.roleUnclear(), ...ASK.type(cur)], done: false };
        const t = r.businessType(unname(raw));
        if (!t.ok) return { ob: cur, say: [SAY.retry(t.message), ...ASK.type(cur)], done: false };
        return afterRole({ ...cur, role: 'other', businessType: t.value, ambig: undefined }, SAY.roleOtherShort(t.value.toLowerCase()));
      }
      case 'biz': {
        const b = r.bizName(unname(raw));
        if (!b.ok) return { ob: cur, say: [SAY.retry(b.message), ...ASK.biz(cur)], done: false };
        return advance({ ...cur, biz: b.value }, []);
      }
      case 'locations': return readCities(cur, splitPlaces(unlead(raw)), [], [], []);
      case 'locations2': {
        const q = cur.cityQ || { done: [], notes: [], queue: [], force: [], cur: {} }, c0 = q.cur || {};
        if (YES.test(T) && c0.kind === 'confirm') return readCities(cur, [c0.options[0], ...(q.queue || [])], q.done, q.notes, q.force);
        if (NONE.test(T)) { // "no": ask for the city again; typing the same word a second time keeps it as typed
          const n = { ...cur, cityQ: { ...q, force: [...(q.force || []), lc(c0.typed || '')], cur: { ...c0, kind: 'retype' } } };
          return { ob: n, say: [SAY.cityRetype(c0.typed), ...ASK.locations2(n)], done: false };
        }
        return readCities(cur, [...splitPlaces(unlead(raw)), ...(q.queue || [])], q.done, q.notes, q.force);
      }
      case 'services': {
        const l = r.list('services', splitItems(unlead(raw)), { required: true, role: cur.role });
        if (!l.ok) return { ob: cur, say: [SAY.retry(l.message), ...ASK.services(cur)], done: false };
        return advance({ ...cur, services: l.value }, []);
      }
      case 'offers': {
        if (NONE.test(T)) return advance({ ...cur, offers: [] }, [SAY.offersNone()]);
        if (YES.test(T)) return { ob: cur, say: [SAY.offerNeeded()], done: false };
        const l = r.list('offers', splitItems(unlead(raw)), { role: cur.role });
        if (!l.ok) return { ob: cur, say: [SAY.retry(l.message), ...ASK.offers(cur)], done: false };
        return advance({ ...cur, offers: l.value }, [l.value.length ? SAY.offersSome(l.value) : SAY.offersNone()]);
      }
      case 'audience': {
        const l = r.list('audience', splitItems(unlead(raw)), { required: true });
        if (!l.ok) return { ob: cur, say: [SAY.retry(l.message), ...ASK.audience(cur)], done: false };
        return advance({ ...cur, audience: l.value }, []);
      }
      case 'phone': {
        if (NONE.test(T)) return advance({ ...cur, phone: '' }, [SAY.phoneSkip()]);
        const p = r.phone(raw.replace(/^[^\d+]*/, '') || raw); // "my number is 98765 43210" -> "98765 43210"
        if (!p.ok) return { ob: cur, say: [SAY.retry(p.message), ...ASK.phone(cur)], done: false };
        const ten = p.value.slice(3);
        return advance({ ...cur, phone: ten }, [SAY.phone('+91 ' + ten)]);
      }
      case 'web': {
        if (NONE.test(T)) return advance({ ...cur, web: '', found: undefined }, [SAY.webSkip()]);
        const wantsG = /^(google|find me|find me on google|look me up|look me up on google|search google|google maps?)$/.test(T);
        let link = '';
        if (wantsG && !io.google) return { ob: cur, say: [SAY.googleOff(), ...ASK.web(cur)], done: false };
        if (!wantsG) {
          const w = r.website(raw);
          if (!w.ok) return { ob: cur, say: [SAY.retry(w.message), ...ASK.web(cur)], done: false };
          link = w.value;
        }
        // Read the page and look the business up on Google at the same time. A lookup that fails is never fatal: we just ask.
        const quiet = (fn) => { try { return Promise.resolve(fn()).catch(() => null); } catch { return Promise.resolve(null); } };
        const [site, g] = await Promise.all([
          link && io.enrich ? quiet(() => io.enrich(link, { role: cur.role })) : null,
          io.google && io.places ? quiet(() => io.places(cur.biz, (cur.locations || [])[0] || '')) : null,
        ]);
        const found = mergeFound(site, g);
        const web = link || (found.f.website || '');
        const base = { ...cur, web, found: undefined };
        if (!Object.keys(found.f).length) return advance(base, [SAY.foundNone()]);
        const n = { ...base, step: 'found', found };
        return { ob: n, say: [SAY.webRead(), ...ASK.found(n)], done: false };
      }
      case 'found': {
        if (YES.test(T)) return advance(acceptFound(cur), [SAY.foundYes()]);
        if (NONE.test(T)) { const n = { ...cur, found: undefined, pre: [] }; return advance(n, [SAY.foundNo()]); }
        return { ob: cur, say: [SAY.foundAgain(), ...ASK.found(cur)], done: false };
      }
      case 'goal': {
        if (NONE.test(T)) return advance({ ...cur, goal: '' }, []);
        const g = r.goal(unlead(raw));
        if (!g.ok) return { ob: cur, say: [SAY.retry(g.message), ...ASK.goal(cur)], done: false };
        return advance({ ...cur, goal: g.value }, []);
      }
      case 'confirm': {
        let err = null;
        if (!YES.test(T)) return { ob: cur, say: [SAY.confirmAgain(), ...summary(cur).slice(0, 1)], done: false };
        const answers = { role: cur.role, biz: cur.biz, locations: cur.locations, services: cur.services, offers: cur.offers || [], audience: cur.audience, phone: cur.phone || '', website: cur.web || '', address: cur.address || '', hours: cur.hours || '', about: cur.about || '', goal: cur.goal || '' };
        if (cur.role === 'other') answers.businessType = cur.businessType;
        // Facts read from a page or Google (address, hours, about) are a bonus. If the server refuses one, drop it and save the rest;
        // the owner is never stuck on a line they cannot edit.
        const BONUS = ['address', 'hours', 'about'];
        for (let tries = 0; ; tries++) {
          try {
            const res = await io.finish(answers);
            return { ob: { ...cur, step: 'done' }, say: [SAY.done(look(cur).title.toLowerCase(), cur.biz)], done: true, clinic: res && res.clinic };
          } catch (e) {
            const bad = e && e.extra && e.extra.fields ? Object.keys(e.extra.fields) : [];
            const drop = bad.filter((k) => BONUS.includes(k) && answers[k]);
            if (!drop.length || tries >= 3) { err = e; break; }
            for (const k of drop) { answers[k] = ''; delete cur[k]; }
          }
        }
        // The server re-checks every answer. If it disagrees, say which one and ask for it again.
        const f = err && err.extra && err.extra.fields ? Object.keys(err.extra.fields)[0] : '';
        const map = { biz: 'biz', locations: 'locations', services: 'services', audience: 'audience', offers: 'offers', phone: 'phone', website: 'web', goal: 'goal' };
        if (f && map[f]) { const n = { ...cur, step: map[f], returnTo: 'confirm' }; return { ob: n, say: [SAY.retry(err.message), ...ASK[n.step](n)], done: false }; }
        throw err;
      }
      default: return { ob: cur, say: ASK.role(cur), done: false };
    }
  }

  // Read the cities one by one. A certain one is registered (and Chief says how it read a nickname); an unclear one stops the loop with a
  // question, and the rest wait in cityQ.queue (saved with the draft, so it resumes on another device).
  function readCities(c, items, done0, notes0, force0) {
    const done = [...(done0 || [])], notes = [...(notes0 || [])], force = [...(force0 || [])];
    const again = (msg) => { const n = { ...c, step: 'locations' }; delete n.cityQ; return { ob: n, say: [SAY.retry(msg), ...ASK.locations(n)], done: false }; };
    if (!items.length && !done.length) return again(r.MSG.location);
    for (let i = 0; i < items.length; i++) {
      const typed = items[i];
      let res = r.resolveCity(typed);
      if (res.kind !== 'sure' && force.includes(lc(typed))) { const p = r.place(typed); res = p.ok ? { kind: 'unknown', value: p.value } : { kind: 'bad', message: p.message }; }
      if (res.kind === 'bad') return again(res.message);
      if (res.kind === 'confirm' || res.kind === 'which') {
        const n = { ...c, step: 'locations2', cityQ: { done, notes, force, queue: items.slice(i + 1), cur: { typed, kind: res.kind, options: res.options } } };
        return { ob: n, say: ASK.locations2(n), done: false };
      }
      if (!done.some((x) => x.toLowerCase() === res.value.toLowerCase())) done.push(res.value);
      if (res.kind === 'sure' && lc(typed) !== res.value.toLowerCase()) notes.push(SAY.cityRead(typed, res.value));
    }
    const l = r.list('location', done, { required: true });
    if (!l.ok) return again(l.message);
    return advance({ ...c, step: 'locations', locations: l.value }, [SAY.cities(l.value, notes)]);
  }

  function readRole(c, text0, only, strict) {
    const g = guessRole(text0, only);
    if (g && g.other) return { ob: { ...c, step: 'type', ambig: undefined }, say: ASK.type(c), done: false };
    if (g && g.id) return afterRole({ ...c, ambig: undefined }, SAY.roleGot(PACKS[g.id].title.toLowerCase()), g.id);
    if (g && g.ambig) { const n = { ...c, step: 'role2', ambig: g.ambig }; return { ob: n, say: ASK.role2(n), done: false }; }
    if (strict) return { ob: c, say: [SAY.roleNotSure(), ...ASK.role2(c)], done: false };
    // not recognised: do not guess an industry. A short plain answer ("bakery") becomes a general business of that type.
    const clean = unname(text0), t = r.businessType(clean);
    if (t.ok && !r.nonsense(clean) && !YES.test(lc(text0)) && !NONE.test(lc(text0)) && (clean.match(/\p{L}+/gu) || []).length <= 4) return afterRole({ ...c, role: 'other', businessType: t.value, ambig: undefined }, SAY.roleOther(t.value.toLowerCase()));
    return { ob: { ...c, step: 'type', ambig: undefined }, say: [SAY.roleUnclear(), ...ASK.type(c)], done: false };
  }

  function afterRole(c, ack, id) {
    const role = id || c.role;
    const n = { ...c, role }; if (role !== 'other') delete n.businessType;
    // after "change industry": keep answers that still fit, drop the ones that no longer do
    if (n.returnTo) {
      if (n.services && !r.list('services', n.services, { role }).ok) { n.services = []; n.offers = []; n.step = 'services'; return { ob: n, say: [ack, SAY.redo(), ...ASK.services(n)], done: false }; }
      if (n.offers && n.offers.length && !r.list('offers', n.offers, { role }).ok) { n.offers = []; }
      n.step = 'confirm'; delete n.returnTo; return { ob: n, say: [ack, ...summary(n)], done: false };
    }
    n.step = 'biz';
    return { ob: n, say: [ack, ...ASK.biz(n)], done: false };
  }

  return out();
}
