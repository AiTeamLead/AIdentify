// ONB-7.2: Chief runs onboarding as a conversation. The owner types plain answers; nobody picks options.
//
// This file is a pure step machine: (draft, typed text) -> (new draft, Chief's lines). It never touches storage or the
// network. Every answer is checked with OBRules (lib/onboarding-rules.js), the same rules the old form used, and the final
// save goes through the normal /api/clinic/profile and /api/clinic/role routes (see `finish` in lib/clinic.js), which
// re-check everything again. No rule is duplicated here and no industry has its own branch: wording comes from the pack.
import './onboarding-rules.js';
import { PACKS, PACK_IDS } from './clinic-packs.js';

const R = () => globalThis.OBRules;
export const STEPS = ['role', 'biz', 'locations', 'services', 'offers', 'audience', 'confirm'];
export const MAX_TEXT = 500;
const TOTAL = 6; // questions the owner answers (the seventh step is the confirmation)

const norm = (t) => String(t == null ? '' : t).replace(/\s+/g, ' ').trim();
const lc = (t) => norm(t).toLowerCase().replace(/[.!?\s]+$/g, '');
const YES = /^(yes|y|yeah|yep|yup|ok|okay|sure|correct|right|confirm|confirmed|go|go ahead|looks good|looks right|that'?s right|that is right|create( it| my team)?|done)$/;
const NONE = /^(none|no|nope|nothing|skip|n\/a|na|no offers?|not now|later|no thanks)$/;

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
const eg = (list, n) => list.slice(0, n).join(', ');
const titles = () => PACK_IDS.filter((id) => id !== 'other').map((id) => PACKS[id].title.toLowerCase());

const ASK = {
  role: (ob) => (ob.hint && !ob.hintNo && PACKS[ob.hint]
    ? [`Are you running a ${PACKS[ob.hint].title.toLowerCase()}? Type “yes”, or tell me what kind of business you run.`]
    : [`What kind of business do you run? For example: ${titles().join(', ')}. Or anything else, just tell me in a few words.`]),
  role2: (ob) => (ob.ambig && ob.ambig.length === 1
    ? [`Did you mean a ${PACKS[ob.ambig[0]].title.toLowerCase()}? Type “yes”, or tell me again in a few words.`]
    : [`Which fits better: ${(ob.ambig || []).map((id) => PACKS[id].title.toLowerCase()).join(' or ')}? Type the one you mean.`]),
  type: () => ['What kind of business is it? One or two words is enough, for example bakery, pet clinic or CA firm.'],
  biz: (ob) => [`What is the name of your ${look(ob).place}?`],
  locations: () => ['Which city or cities do you work in? Name them all, separated by commas (for example Hyderabad, Pune).'],
  services: (ob) => { const l = look(ob); return [`What do you offer? List your main services, separated by commas.${l.services.length ? ' For example: ' + eg(l.services, 4) + '.' : ''}`]; },
  offers: (ob) => { const l = look(ob); return [`Do you run any offers for new ${l.who}?${l.offers.length ? ' For example: ' + eg(l.offers, 2) + '.' : ''} Type “none” to skip.`]; },
  audience: (ob) => { const l = look(ob); return [`Who are your best ${l.who}? List a few groups, separated by commas.${l.audience.length ? ' For example: ' + eg(l.audience, 3) + '.' : ''}`]; },
};
const FIELD_STEP = { biz: 'biz', locations: 'locations', services: 'services', offers: 'offers', audience: 'audience' };
const FIELD_WORDS = [
  [/^(name|business( name)?|biz|title)$/, 'biz'],
  [/^(city|cities|location|locations|place|places|where|area|areas)$/, 'locations'],
  [/^(service|services|offering|offerings|what i offer)$/, 'services'],
  [/^(offer|offers|discount|discounts)$/, 'offers'],
  [/^(audience|customers?|clients?|patients?|students?|members?|guests?|travellers?|who)$/, 'audience'],
  [/^(industry|type|business type|category|kind)$/, 'role'],
];

export const progressOf = (ob) => {
  if (ob.step === 'done') return { n: TOTAL, of: TOTAL };
  const i = STEPS.indexOf(ob.step === 'role2' || ob.step === 'type' ? 'role' : ob.step);
  return { n: Math.min(Math.max(i, 0) + 1, TOTAL), of: TOTAL };
};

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

const nextOf = (ob) => STEPS[STEPS.indexOf(ob.step) + 1] || 'confirm';

function summary(ob) {
  const l = look(ob), r = R();
  const rows = [
    `• Business: ${ob.role === 'other' ? ob.businessType : l.title} — ${ob.biz}`,
    `• Where: ${r.cityLine(ob.locations || [])}`,
    `• Services: ${(ob.services || []).join(', ')}`,
    `• Offers: ${(ob.offers || []).join(', ') || 'none yet'}`,
    `• ${l.who[0].toUpperCase() + l.who.slice(1)}: ${(ob.audience || []).join(', ')}`,
  ];
  return ['Here is your team brief:\n' + rows.join('\n'), 'Does that look right? Type “yes” to create your team, or tell me what to change (for example “change services”).'];
}

// Move on after a valid answer: back to the confirmation after a "change …", otherwise to the next question.
function advance(ob, ack) {
  const next = ob.returnTo ? 'confirm' : nextOf(ob);
  const n = { ...ob, step: next }; delete n.returnTo;
  return { ob: n, say: next === 'confirm' ? [...ack, ...summary(n)] : [...ack, ...ASK[next](n)], done: false };
}

/**
 * One turn of the conversation.
 * @param {object|null} ob     the saved draft (null on the first turn)
 * @param {string} text        what the owner typed ('' on the first turn / when resuming)
 * @param {object} io          { finish(answers) -> { clinic }, hint }  finish performs the real save and may throw an HttpError
 * @returns {{ ob, say: string[], done: boolean, clinic?: object, step: string, progress: object }}
 */
export async function turn(ob, text, io = {}) {
  const r = R();
  const fresh = !ob && !norm(text); // a first message that already holds an answer is read as one, not answered with the greeting
  let cur = ob ? { ...ob } : initialOb(io.hint);
  const raw = norm(text).slice(0, MAX_TEXT);
  const T = lc(raw);
  const out = async () => {
    const res = await step();
    return { ...res, step: res.ob.step, progress: progressOf(res.ob) };
  };

  async function step() {
    if (fresh) return { ob: cur, say: ['Hi, I’m Chief. I’ll set up your team with a few quick questions. Just type your answers.', ...ASK.role(cur)], done: false };
    if (!raw) return { ob: cur, say: cur.step === 'confirm' ? summary(cur) : ASK[cur.step](cur), done: false };

    // commands that work at every step
    if (/^(start over|restart|reset|begin again)$/.test(T)) { const n = initialOb(cur.hint); return { ob: n, say: ['No problem, we start again.', ...ASK.role(n)], done: false }; }
    if (/^(back|go back|previous|undo)$/.test(T)) {
      const base = cur.step === 'role2' || cur.step === 'type' ? 'role' : cur.step;
      const i = STEPS.indexOf(base);
      if (i <= 0) return { ob: { ...cur, step: 'role', ambig: undefined }, say: ASK.role(cur), done: false };
      const n = { ...cur, step: STEPS[i - 1] }; delete n.returnTo;
      return { ob: n, say: ['Sure, going back.', ...ASK[n.step](n)], done: false };
    }
    if (/^(help|\?|what|why)$/.test(T)) return { ob: cur, say: ['I ask a few questions and you type the answers. You can say “back” to change the last one or “start over” to begin again.', ...(cur.step === 'confirm' ? summary(cur) : ASK[cur.step](cur))], done: false };

    // "change services" from anywhere after the first answers
    const ch = /^(?:change|edit|fix|update|redo)\s+(?:my\s+|the\s+)?(.+)$/.exec(T);
    if (ch && cur.role && cur.step !== 'role' && cur.step !== 'role2' && cur.step !== 'type') {
      const hit = FIELD_WORDS.find(([re]) => re.test(ch[1]));
      if (hit) {
        const f = hit[1];
        if (f === 'role') { const n = { ...cur, step: 'role', returnTo: 'confirm', hintNo: true }; return { ob: n, say: ASK.role(n), done: false }; }
        const n = { ...cur, step: FIELD_STEP[f], returnTo: 'confirm' };
        return { ob: n, say: ASK[n.step](n), done: false };
      }
    }

    switch (cur.step) {
      case 'role': {
        if (cur.hint && !cur.hintNo && PACKS[cur.hint]) {
          if (YES.test(T)) return afterRole({ ...cur, role: cur.hint }, 'Great, a ' + PACKS[cur.hint].title.toLowerCase() + '.');
          cur = { ...cur, hintNo: true };
        }
        return readRole(cur, raw);
      }
      case 'role2': {
        if (cur.ambig && cur.ambig.length === 1) {
          if (YES.test(T)) return afterRole({ ...cur, role: cur.ambig[0], ambig: undefined }, 'Got it, a ' + PACKS[cur.ambig[0]].title.toLowerCase() + '.');
          if (NONE.test(T)) { const n = { ...cur, step: 'role', ambig: undefined, hintNo: true }; return { ob: n, say: ['OK. Tell me what kind of business you run, in a few words.'], done: false }; }
        }
        return readRole(cur, raw, cur.ambig, true);
      }
      case 'type': {
        if (YES.test(T) || NONE.test(T) || OTHER.test(T) || r.nonsense(raw)) return { ob: cur, say: ['I could not tell what kind of business that is.', ...ASK.type()], done: false };
        const t = r.businessType(unname(raw));
        if (!t.ok) return { ob: cur, say: [t.message, ...ASK.type()], done: false };
        return afterRole({ ...cur, role: 'other', businessType: t.value, ambig: undefined }, 'OK, a ' + t.value.toLowerCase() + '.');
      }
      case 'biz': {
        const b = r.bizName(unname(raw));
        if (!b.ok) return { ob: cur, say: [b.message, ...ASK.biz(cur)], done: false };
        return advance({ ...cur, biz: b.value }, [`Nice to meet you, ${b.value}.`]);
      }
      case 'locations': {
        const parts = splitPlaces(unlead(raw));
        const l = r.list('location', parts, { required: true });
        if (!l.ok) return { ob: cur, say: [l.message, ...ASK.locations(cur)], done: false };
        return advance({ ...cur, locations: l.value }, [`Got it: ${l.value.join(', ')}.`]);
      }
      case 'services': {
        const l = r.list('services', splitItems(unlead(raw)), { required: true, role: cur.role });
        if (!l.ok) return { ob: cur, say: [l.message, ...ASK.services(cur)], done: false };
        return advance({ ...cur, services: l.value }, [`${l.value.length} service${l.value.length === 1 ? '' : 's'} noted.`]);
      }
      case 'offers': {
        if (NONE.test(T)) return advance({ ...cur, offers: [] }, ['No offers for now. You can add some later.']);
        if (YES.test(T)) return { ob: cur, say: ['Tell me the offer in a few words (for example “10% off the first visit”), or type “none”.'], done: false };
        const l = r.list('offers', splitItems(unlead(raw)), { role: cur.role });
        if (!l.ok) return { ob: cur, say: [l.message, ...ASK.offers(cur)], done: false };
        return advance({ ...cur, offers: l.value }, [l.value.length ? `Noted: ${l.value.join(', ')}.` : 'No offers for now.']);
      }
      case 'audience': {
        const l = r.list('audience', splitItems(unlead(raw)), { required: true });
        if (!l.ok) return { ob: cur, say: [l.message, ...ASK.audience(cur)], done: false };
        return advance({ ...cur, audience: l.value }, ['Thanks.']);
      }
      case 'confirm': {
        if (!YES.test(T)) return { ob: cur, say: ['I did not catch that. Type “yes” to create your team, or “change services” (or name, cities, offers, customers) to fix something.', ...summary(cur).slice(0, 1)], done: false };
        const answers = { role: cur.role, biz: cur.biz, locations: cur.locations, services: cur.services, offers: cur.offers || [], audience: cur.audience };
        if (cur.role === 'other') answers.businessType = cur.businessType;
        try {
          const res = await io.finish(answers);
          return { ob: { ...cur, step: 'done' }, say: [`All set. Your ${look(cur).title.toLowerCase()} team is ready, ${cur.biz}. Nothing is sent anywhere until you approve it.`], done: true, clinic: res && res.clinic };
        } catch (e) {
          // The server re-checks every answer. If it disagrees, say which one and ask for it again.
          const f = e && e.extra && e.extra.fields ? Object.keys(e.extra.fields)[0] : '';
          const map = { biz: 'biz', locations: 'locations', services: 'services', audience: 'audience', offers: 'offers' };
          if (f && map[f]) { const n = { ...cur, step: map[f], returnTo: 'confirm' }; return { ob: n, say: [e.message, ...ASK[n.step](n)], done: false }; }
          throw e;
        }
      }
      default: return { ob: cur, say: ASK.role(cur), done: false };
    }
  }

  function readRole(c, text0, only, strict) {
    const g = guessRole(text0, only);
    if (g && g.other) return { ob: { ...c, step: 'type', ambig: undefined }, say: ASK.type(), done: false };
    if (g && g.id) return afterRole({ ...c, ambig: undefined }, 'Got it, a ' + PACKS[g.id].title.toLowerCase() + '.', g.id);
    if (g && g.ambig) { const n = { ...c, step: 'role2', ambig: g.ambig }; return { ob: n, say: ASK.role2(n), done: false }; }
    if (strict) return { ob: c, say: ['I could not tell which one you mean.', ...ASK.role2(c)], done: false };
    // not recognised: do not guess an industry. A short plain answer ("bakery") becomes a general business of that type.
    const clean = unname(text0), t = r.businessType(clean);
    if (t.ok && !r.nonsense(clean) && !YES.test(lc(text0)) && !NONE.test(lc(text0)) && (clean.match(/\p{L}+/gu) || []).length <= 4) return afterRole({ ...c, role: 'other', businessType: t.value, ambig: undefined }, 'OK, a ' + t.value.toLowerCase() + '. I will set you up as a general business.');
    return { ob: { ...c, step: 'type', ambig: undefined }, say: ['I could not tell what kind of business that is.', ...ASK.type()], done: false };
  }

  function afterRole(c, ack, id) {
    const role = id || c.role;
    const n = { ...c, role }; if (role !== 'other') delete n.businessType;
    // after "change industry": keep answers that still fit, drop the ones that no longer do
    if (n.returnTo) {
      if (n.services && !r.list('services', n.services, { role }).ok) { n.services = []; n.offers = []; n.step = 'services'; return { ob: n, say: [ack, 'Some of your services do not fit that kind of business, so let’s redo them.', ...ASK.services(n)], done: false }; }
      if (n.offers && n.offers.length && !r.list('offers', n.offers, { role }).ok) { n.offers = []; }
      n.step = 'confirm'; delete n.returnTo; return { ob: n, say: [ack, ...summary(n)], done: false };
    }
    n.step = 'biz';
    return { ob: n, say: [ack, ...ASK.biz(n)], done: false };
  }

  return out();
}
