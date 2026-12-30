// Tools: marketing plans (MKT). Chief writes a plan and queues ONE approval for it, and reads results.
// Nothing here sends or posts: approving a plan only creates drafts that each wait for their own approval. Chief only, business accounts only.
import { approvalBlocked } from './util.js';
import { savePlan, report } from '../campaigns.js';

const str = { type: 'string' };

export function marketingTools(rt) {
  const { st, email, steps, approvals } = rt;
  const guard = async (fn) => { try { return await fn(); } catch (e) { return 'Couldn’t do that: ' + e.message; } };
  const results = async (id) => JSON.stringify(await report(st, email, id));
  return [
    {
      name: 'marketing_plan_save',
      description: 'Save a marketing plan (campaign plan) and queue it for the owner\'s approval. First call marketing_plan_list to learn what earlier plans brought, and use web_search if you need facts. Write every word yourself from the business\'s real services and offers: no invented prices, numbers or testimonials, no [placeholders]. Put {{link}} where the booking link belongs. Times (posts[].when, outreach.send_at) are ISO date-times with a timezone, such as 2027-08-05T10:00:00+05:30, in the future (posts at least 2 hours ahead); leave empty for as soon as approved. posts: up to 8. outreach: a message to people already in the CRM; set consent true ONLY after the owner said those people agreed to be messaged. Approving creates drafts only; each post and message still waits for its own approval. Pass id to change a plan that is not launched.',
      schema: { type: 'object', properties: {
        id: str, name: str, goal: str, audience: str, offer: str, start_date: str, end_date: str,
        posts: { type: 'array', items: { type: 'object', properties: { text: str, networks: { type: 'array', items: str }, when: str, image: str }, required: ['text', 'networks'] } },
        outreach: { type: 'object', properties: { audience: str, channels: { type: 'array', items: str }, whatsapp_message: str, email_subject: str, email_body: str, send_at: str, consent: { type: 'boolean' } } },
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
      description: 'The marketing plans so far with what each brought: leads, bookings, paid revenue and the booking link. Read-only.',
      schema: { type: 'object', properties: {} },
      run: () => guard(() => results()),
    },
    {
      name: 'marketing_report',
      description: 'Results of one marketing plan, counted from the business records. Never estimate a number that is not there.',
      schema: { type: 'object', properties: { id: str }, required: ['id'] },
      run: (input) => guard(() => results(String(input.id || ''))),
    },
  ];
}
