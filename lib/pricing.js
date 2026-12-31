// The only place AaaS prices are defined. Clinic, the landing page and the visit kit read this module.
// Both plans include the same agents. The client pays their AI provider directly.

export const SELF_HOSTED_INR = 2999;
export const HOSTED_INR = 4999;
export const SETUP_INR = 9999;

export function inr(n) {
  return '₹' + Number(n).toLocaleString('en-IN');
}

export const PLANS = [
  {
    id: 'self',
    name: 'Self-hosted',
    priceInr: SELF_HOSTED_INR,
    setupInr: SETUP_INR,
    period: 'month',
    blurb: 'Updates and support. Runs on your own server.',
    includes: ['The same agents as Hosted', 'Approvals before anything goes out', 'Updates and support', 'You pay your AI provider directly'],
  },
  {
    id: 'hosted',
    name: 'Hosted',
    priceInr: HOSTED_INR,
    setupInr: 0,
    period: 'month',
    blurb: 'We run it: backups, uptime and updates. No install.',
    includes: ['The same agents as Self-hosted', 'Approvals before anything goes out', 'Backups, uptime and updates', 'You pay your AI provider directly'],
  },
];

export function pricingPublic() {
  return {
    plans: PLANS,
    sameFeatures: 'Both plans include the same agents. You approve anything that would go out.',
    annualNote: `The one-time setup and install fee is ${inr(SETUP_INR)} on Self-hosted. It is waived on an annual plan.`,
    byokNote: 'Both plans use your own AI key (OpenRouter, OpenAI, xAI, Gemini or Anthropic). AI usage is paid by you directly to your provider.',
  };
}

const TOKENS = {
  '{{SELF_INR}}': () => inr(SELF_HOSTED_INR),
  '{{HOSTED_INR}}': () => inr(HOSTED_INR),
  '{{SETUP_INR}}': () => inr(SETUP_INR),
  '{{SELF_AMOUNT}}': () => String(SELF_HOSTED_INR),
  '{{HOSTED_AMOUNT}}': () => String(HOSTED_INR),
  '{{SETUP_AMOUNT}}': () => String(SETUP_INR),
};

export function applyPriceTokens(html) {
  let out = String(html);
  for (const [token, value] of Object.entries(TOKENS)) out = out.split(token).join(value());
  return out;
}

// ---- PLAN-1: the four plans on the pricing card (Free, Standard, Pro, Enterprise) and what AI credits they carry ----
// Prices are per month, excluding GST. A credit is a fixed amount of AI cost (see lib/credits.js). The home page cards
// (home.js) repeat these numbers and a test keeps the two in step. Only credits and the Agency workspace count are enforced
// by the app today; the other feature lines are what the plan is sold as.
export const GST_RATE = 0.18;
export const gstPrice = (n) => Math.round(Number(n) * (1 + GST_RATE));
const plan = (p) => ({ ...p, gstInr: gstPrice(p.priceInr) });
export const SAAS_PLANS = [
  plan({ id: 'free', leads: { trial: 20, monthly: 0 }, name: 'Free trial', tagline: 'Try it on your own business first.', priceInr: 0, credits: { trial: 150, monthly: 0 }, workspaces: 1,
    creditsLine: '150 free AI credits to start', note: 'No card needed', cta: 'Start free',
    features: ['Your AI team, set up from your description', 'Lead funnel pages', 'AI chat widget', 'Lead CRM'] }),
  plan({ id: 'standard', leads: { trial: 0, monthly: 200 }, name: 'Standard', tagline: 'For one business that wants steady leads.', priceInr: 1499, credits: { trial: 0, monthly: 2000 }, workspaces: 1, popular: true,
    creditsLine: '2,000 AI credits / month', cta: 'Choose Standard',
    features: ['Funnel on your own domain', 'AI chat widget + Front Desk', 'Lead CRM with follow-ups', 'WhatsApp + email follow-ups', 'Invoices with UPI QR'] }),
  plan({ id: 'pro', leads: { trial: 0, monthly: 1000 }, name: 'Premium', tagline: '3x the credits for growing teams.', priceInr: 3999, credits: { trial: 0, monthly: 6000 }, workspaces: 1,
    creditsLine: '6,000 AI credits / month', cta: 'Choose Premium',
    features: ['Everything in Standard', '3x the AI credits', 'Social posts and replies', 'Priority WhatsApp support'] }),
  plan({ id: 'enterprise', leads: { trial: 0, monthly: 2500 }, name: 'Agency', tagline: 'Run it for your clients.', priceInr: 9999, credits: { trial: 0, monthly: 18000 }, workspaces: 5, seats: 5,
    creditsLine: '18,000 AI credits / month · 5 workspaces', cta: 'Choose Agency',
    features: ['5 client workspaces', 'Credits pooled across workspaces', 'Your brand on client pages', 'Client usage reports', 'Everything in Premium'] }),
];
// PLT-2: Premium and Agency were renamed Pro and Enterprise. Wallets saved under the old ids keep working and are rewritten on their next save.
const LEGACY_IDS = { premium: 'pro', agency: 'enterprise' };
export const planById = (id) => SAAS_PLANS.find((p) => p.id === (LEGACY_IDS[id] || id)) || null;
// PLT-2: what a plan allows. Every limit is read from here (never an `if (plan === …)` in the code that enforces it).
// seats = team logins besides the owner (enforced when staff are added, PLT-4); workspaces = client workspaces.
export function entitlements(id) {
  const p = planById(id) || planById('free');
  return { plan: p.id, trialCredits: p.credits.trial, monthlyCredits: p.credits.monthly, monthlyLeads: p.leads.monthly, workspaces: p.workspaces, seats: p.seats || 0 };
}
// Extra credits: bought when a paid plan's month runs out. They do not reset. (Proposed prices; confirm before selling.)
export const EXTRA_PACKS = [
  { id: 'x500', credits: 500, priceInr: 499 },
  { id: 'x1100', credits: 1100, priceInr: 999 },
  { id: 'x2400', credits: 2400, priceInr: 1999 },
];

// What the owner app and the public meta route show: the four plans, the extra-credit packs and the plain-words notes.
export function saasPricingPublic() {
  return {
    plans: SAAS_PLANS, packs: EXTRA_PACKS,
    gstNote: 'Prices are per month and do not include 18% GST. The price with GST is shown under each one.',
    creditNote: 'AI credits measure how much AI work your team does. Free accounts get a one-time trial. Paid plans get credits every month, and extra credits can be added.',
  };
}
