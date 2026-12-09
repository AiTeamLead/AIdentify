// ONB-8: the one question script Chief follows when it onboards an owner. EVERY sentence Chief says in that chat is here.
// lib/onboarding-chat.js decides what happens next (it is the step machine); this file decides what is said. Nothing here is made up
// by an AI, so the questions are the same every time and cost no credits. To change a question, a hint or a thank-you, change it here.
//
// How a question is built (one pattern for every step, so the chat reads as one voice):
//   line 1  the question, one sentence ending in "?"
//   line 2  a hint: how to answer, with examples taken from the industry pack (L) where there are any
// Wording that depends on the industry comes from the pack through `L` ({ title, who, place, services, audience, offers });
// there is no branch on the industry here (rule 6). Validation messages come from lib/onboarding-rules.js and are used as they are.

// The order of the questions. ONB-9: the link comes before services, so Chief can read the website (or Google) and fill in the rest.
// 'found' is not a question but the "here is what I found" card, shown only when something was found. Offers and phone are no longer
// asked up front (Chief asks later, when it needs them); they can still be changed from the summary ("change phone").
// Seven questions are asked; the last step is the summary the owner confirms.
export const STEPS = ['role', 'biz', 'locations', 'web', 'found', 'services', 'audience', 'goal', 'confirm'];
export const TOTAL = 7;

const eg = (list, n) => (list || []).slice(0, n).join(', ');
const cap = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const example = (list, n, lead = ' For example: ') => (list && list.length ? lead + eg(list, n) + '.' : '');

// A step that can be skipped, and the words that mean "skip it".
export const OPTIONAL = new Set(['web', 'goal', 'offers', 'phone']);

// ---------- the questions ----------
// Each entry: q(ob, L) the question, hint(ob, L) the helper line, ph(ob, L) the text inside the empty answer box.
const QUESTIONS = {
  role: {
    q: (ob, L) => (ob.hint && !ob.hintNo ? `You came in through our ${L.hintTitle} page. Is that the kind of business you run?` : 'What kind of business do you run?'),
    hint: (ob, L) => (ob.hint && !ob.hintNo
      ? 'Say “yes”, or tell me what you run.'
      : `For example: ${L.roleExamples}. Anything else works too.`),
    ph: (ob) => (ob.hint && !ob.hintNo ? 'Type “yes”, or what you run' : 'e.g. dental clinic, salon, real estate'),
  },
  role2: {
    q: (ob, L) => (ob.ambig && ob.ambig.length === 1 ? `Just checking: do you run a ${L.ambigTitles[0]}?` : `Which fits better: ${(L.ambigTitles || []).join(' or ')}?`),
    hint: (ob) => (ob.ambig && ob.ambig.length === 1 ? 'Say “yes”, or tell me again.' : 'Say which one, or tell me again.'),
    ph: () => 'Type “yes”, or what you run',
  },
  type: {
    q: () => 'What kind of business is it?',
    hint: () => 'One or two words, e.g. bakery, pet clinic, CA firm.',
    ph: () => 'e.g. bakery, pet clinic, CA firm',
  },
  biz: {
    q: (ob, L) => `What is the name of your ${L.place}?`,
    hint: () => 'The name customers know you by.',
    ph: () => 'Your business name',
  },
  locations: {
    q: () => 'Which cities do you work in?',
    hint: () => 'Separate with commas. Short forms like Hyd are fine.',
    ph: () => 'e.g. Hyderabad, Pune',
  },
  // asked in the middle of the cities question, when a city was not clear
  locations2: {
    q: (ob) => {
      const c = ob.cityQ && ob.cityQ.cur ? ob.cityQ.cur : {};
      if (c.kind === 'confirm') return `Did you mean ${c.options[0]}?`;
      if (c.kind === 'which') return `Which one did you mean by “${c.typed}”: ${c.options.join(', ')}?`;
      return `Which city did you mean by “${c.typed}”?`;
    },
    hint: (ob) => {
      const c = ob.cityQ && ob.cityQ.cur ? ob.cityQ.cur : {};
      if (c.kind === 'confirm') return 'Type “yes”, or tell me the city.';
      if (c.kind === 'which') return 'Type the one you mean.';
      return 'Type the city name in full. If it is right as you wrote it, type it again and I’ll keep it.';
    },
    ph: () => 'Type “yes”, or the city',
  },
  services: {
    q: () => 'What do you offer?',
    hint: (ob, L) => 'Separate with commas.' + example(L.services, 3),
    ph: () => 'e.g. your main services',
  },
  offers: {
    q: (ob, L) => `Do you run any offers for new ${L.who}?`,
    hint: (ob, L) => 'An offer in a few words, or “skip”.' + example(L.offers, 2),
    ph: () => 'An offer, or “skip”',
  },
  audience: {
    q: (ob, L) => `Who are your best ${L.who}?`,
    hint: (ob, L) => 'Separate with commas.' + example(L.audience, 3),
    ph: (ob, L) => `e.g. your best ${L.who}`,
  },
  phone: {
    q: (ob, L) => `What number should your ${L.who} contact you on?`,
    hint: () => 'A 10-digit mobile or WhatsApp number, or “skip”.',
    ph: () => '10-digit mobile number',
  },
  web: {
    q: () => 'Got a website or Instagram I can read to fill in the rest?',
    hint: (ob) => (ob.g
      ? 'Paste a link or @handle, say “google” to look you up there, or “skip”.'
      : 'Paste a link or @handle, or “skip” and I’ll ask you instead.'),
    ph: (ob) => (ob.g ? 'Link, @handle, “google” or “skip”' : 'www.example.com, @yourpage or “skip”'),
  },
  // the card of what was read (ONB-9). Every line says where it came from; nothing is saved until the owner says yes.
  found: {
    q: (ob, L) => foundCard(ob, L),
    hint: () => 'Look right? Say “yes”, “no”, or what to change.',
    ph: () => 'Type “yes”, “no”, or what to change',
  },
  goal: {
    q: () => 'What do you want more of right now?',
    hint: () => 'Tap one below, or type your own. Skip if unsure.',
    ph: () => 'e.g. more repeat customers, or “skip”',
  },
};

const SRC = { website: 'your website', instagram: 'Instagram', google: 'Google' };
function foundCard(ob, L) {
  const f = (ob.found && ob.found.f) || {}, s = (ob.found && ob.found.s) || {};
  const from = (k) => (s[k] && SRC[s[k]] ? ` (from ${SRC[s[k]]})` : '');
  const rows = [];
  if (f.services && f.services.length) rows.push(`• Services: ${f.services.join(', ')}${from('services')}`);
  if (f.audience && f.audience.length) rows.push(`• ${cap(L.who)}: ${f.audience.join(', ')}${from('audience')}`);
  if (f.phone) rows.push(`• Phone: +91 ${f.phone}${from('phone')}`);
  if (f.address) rows.push(`• Address: ${f.address}${from('address')}`);
  if (f.hours) rows.push(`• Hours: ${f.hours}${from('hours')}`);
  if (f.about) rows.push(`• About: ${f.about}${from('about')}`);
  if (f.rating) rows.push(`• Google rating: ${f.rating}${f.ratings ? ` (${f.ratings} reviews)` : ''}`);
  return 'Here is what I found:\n' + rows.join('\n');
}

/** The lines Chief says to ask a step: [question, hint]. `ob` is the saved draft, `L` the industry wording. */
export function ask(step, ob, L) {
  const s = QUESTIONS[step];
  if (!s) return [];
  const o = ob || {}, l = withDefaults(L);
  return [s.q(o, l), s.hint(o, l)].filter(Boolean);
}
/**
 * Tap-to-answer shortcuts shown under the chat for a step. Each one just sends the same text the owner could have typed, so nothing
 * here changes what the step machine accepts. [{ label, send }]
 */
export function quickReplies(ob) {
  const o = ob || {};
  if (o.step === 'found') return [{ label: 'Yes, that’s right', send: 'yes' }, { label: 'No, I’ll type it', send: 'no' }];
  if (o.step === 'web') return [...(o.g ? [{ label: 'Look me up on Google', send: 'google' }] : []), { label: 'Skip', send: 'skip' }];
  if (o.step === 'goal') return [{ label: 'New customers', send: 'More new customers' }, { label: 'Repeat customers', send: 'More repeat customers' }, { label: 'More reviews', send: 'More reviews' }, { label: 'Skip', send: 'skip' }];
  if (o.step === 'locations2' && o.cityQ && o.cityQ.cur && o.cityQ.cur.kind === 'confirm') return [{ label: 'Yes', send: 'yes' }, { label: 'No', send: 'no' }];
  if (o.step === 'role' && o.hint && !o.hintNo) return [{ label: 'Yes', send: 'yes' }];
  if (o.step === 'confirm') return [{ label: 'Yes, create my team', send: 'yes' }];
  return [];
}
/** What the empty answer box shows for a step. */
export function placeholder(step, ob, L) {
  const s = QUESTIONS[step];
  return s ? s.ph(ob || {}, withDefaults(L)) : 'Type “yes” or what to change';
}
function withDefaults(L) {
  const l = L || {};
  return { place: 'business', who: 'customers', title: 'business', services: [], audience: [], offers: [], roleExamples: 'dental clinic, salon, real estate, coaching', ...l, hintTitle: l.hintTitle || l.title || 'business', ambigTitles: l.ambigTitles || [] };
}

// ---------- everything else Chief says ----------
export const SAY = {
  intro: () => ['Hi, I’m Chief, your AI manager.', 'A few quick questions and your team is ready. Share a website or Instagram and I’ll fill in most of it.'],
  restart: () => 'No problem, we start again.',
  back: () => 'Sure, going back.',
  help: () => 'I ask a few questions and you type the answers. You can say “back” to change the last one or “start over” to begin again.',
  retry: (reason) => `${String(reason || 'That did not look right.').replace(/\s+$/, '')} Let’s try that again.`,
  welcomeBack: () => 'Welcome back. Let’s pick up where we left off.',

  // thank-yous, one per answer
  roleYes: (title) => `Great, a ${title}.`,
  roleGot: (title) => `Got it, a ${title}.`,
  roleOther: (title) => `OK, a ${title}. I will set you up as a general business.`,
  roleOtherShort: (title) => `OK, a ${title}.`,
  roleNone: () => 'OK. Tell me what kind of business you run, in a few words.',
  roleUnclear: () => 'I could not tell what kind of business that is.',
  roleNotSure: () => 'I could not tell which one you mean.',
  cities: (list, notes) => `Got it: ${list.join(', ')}.` + (notes && notes.length ? ' ' + notes.join(' ') : ''),
  cityRead: (typed, city) => `I read “${typed}” as ${city}.`,
  cityRetype: (typed) => `OK, not “${typed}”.`,
  offersNone: () => 'No offers for now. You can add some later.',
  offersSome: (list) => `Noted: ${list.join(', ')}.`,
  offerNeeded: () => 'Tell me the offer in a few words (for example “10% off the first visit”), or type “skip”.',
  phone: (p) => `Saved ${p}.`,
  phoneSkip: () => 'No problem, you can add your number in Settings later.',
  web: (url) => `Saved ${url}.`,
  webSkip: () => 'No problem, I’ll ask you the details instead.',
  webRead: () => 'Thanks, I had a look.',
  foundNone: () => 'I couldn’t read anything useful from that, so I’ll ask you the details instead.',
  googleOff: () => 'I can’t look you up on Google here. Paste a link or type “skip”.',
  foundYes: () => 'Great, I’ll use that.',
  foundNo: () => 'OK, I’ll ignore that and ask you the details instead.',
  foundAgain: () => 'Say “yes” to use it, “no” to ignore it, or “change services” (or customers, phone).',
  redo: () => 'Some of your services do not fit that kind of business, so let’s redo them.',

  // the summary the owner confirms
  summary: (d, L, cityLine) => [
    'Here is your team brief:\n' + [
      `• Business: ${d.biz} (${d.role === 'other' ? d.businessType : L.title})`,
      `• Where: ${cityLine}`,
      `• Services: ${(d.services || []).join(', ')}`,
      ...((d.offers || []).length ? [`• Offers: ${d.offers.join(', ')}`] : []),
      `• ${cap(L.who)}: ${(d.audience || []).join(', ')}`,
      `• Phone: ${d.phone ? '+91 ' + d.phone : 'not added'}`,
      `• Website: ${d.web || 'not added'}`,
      ...(d.address ? [`• Address: ${d.address}`] : []),
      ...(d.hours ? [`• Hours: ${d.hours}`] : []),
      ...(d.goal ? [`• Goal: ${d.goal}`] : []),
    ].join('\n'),
    'Say “yes” to create your team, or what to change (e.g. “change cities”).',
  ],
  confirmAgain: () => 'Say “yes” to create your team, or “change …” (name, cities, services, customers, phone, website, goal).',
  done: (title, biz) => `All set. Your ${title} team is ready, ${biz}. Nothing is sent anywhere until you approve it.`,
};
