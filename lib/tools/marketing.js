// Tools: marketing plans (MKT). Chief writes a plan and queues ONE approval for it, records ad spend and reads results.
// Nothing here sends or posts: approving a plan only creates drafts that each wait for their own approval. Chief only, business accounts only.
import { approvalBlocked } from './util.js';
import { savePlan, setSpend, report } from '../campaigns.js';

const str = { type: 'string' };

export function marketingTools(rt) {
  const { st, email, steps, approvals } = rt;
  const guard = async (fn) => { try { return await fn(); } catch (e) { return 'Couldn’t do that: ' + e.message; } };
  const results = async (id) => JSON.stringify(await report(st, email, id));
  return [
    {
      name: 'marketing_plan_save',
      description: 'Save a marketing plan (campaign plan) and queue it for the owner\'s approval. First call marketing_plan_list to learn what earlier plans brought, and use web_search if you need facts. Write every word yourself from the business\'s real services and offers: no invented prices, numbers or testimonials, no [placeholders]. Put {{link}} where the booking link belongs. posts: up to 8. outreach: a message to people already in the CRM; set consent true ONLY after the owner said those people agreed to be messaged. ad: wording and suggested daily budget in rupees; the owner runs the ad themselves. Approving creates drafts only; each post and message still waits for its own approval. Pass id to change a plan that is not launched.',
      schema: { type: 'object', properties: {
        id: str, name: str, goal: str, audience: str, offer: str, start_date: str, end_date: str,
        posts: { type: 'array', items: { type: 'object', properties: { text: str, networks: { type: 'array', items: str }, when: str, image: str }, required: ['text', 'networks'] } },
        outreach: { type: 'object', properties: { audience: str, channels: { type: 'array', items: str }, whatsapp_message: str, email_subject: str, email_body: str, send_at: str, consent: { type: 'boolean' } } },
        ad: { type: 'object', properties: { headline: str, text: str, daily_budget: { type: 'number' } } },
      }, required: ['name', 'goal'] },
      run: (input) => guard(async () => {
        if (approvalBlocked('ACTION')) return 'Proposing actions is turned off in Settings → Approvals & safety. Tell the user; do not try another way.';
        const { plan, approval } = await savePlan(st, email, input);
        approvals.push(approval);
        steps.push({ k: 'approval', t: 'Marketing plan waiting for approval: ' + plan.name });
        return `Plan "${plan.name}" (id ${plan.id}) is waiting for the owner's approval. Nothing is created, sent or posted until they approve it. Summarise it in a few lines and stop.`;
      }),
    },
    {
      name: 'marketing_plan_list',
      description: 'The marketing plans so far with what each brought: leads, bookings, paid revenue, ad spend, cost per lead, return, and the booking link. Read-only.',
      schema: { type: 'object', properties: {} },
      run: () => guard(() => results()),
    },
    {
      name: 'marketing_report',
      description: 'Results of one marketing plan, counted from the business records. Cost per lead and return are only there when the ad spend was recorded; never estimate them.',
      schema: { type: 'object', properties: { id: str }, required: ['id'] },
      run: (input) => guard(() => results(String(input.id || ''))),
    },
    {
      name: 'marketing_spend',
      description: 'Record the total the owner says they have spent on ads for a plan, in rupees (replaces the earlier figure). Use only a number the owner gave.',
      schema: { type: 'object', properties: { id: str, amount: { type: 'number' } }, required: ['id', 'amount'] },
      run: (input) => guard(async () => { const p = await setSpend(st, email, String(input.id || ''), input.amount); return `Recorded. ${await results(p.id)}`; }),
    },
  ];
}
