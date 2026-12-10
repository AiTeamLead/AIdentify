// Tools: Chief's hands on the business (CTRL-1..3): dashboard, front desk, CRM, social calendar, approvals, follow-ups, review requests.
// They read, or change this account's own records with the same checks the owner's pages use (lib/clinic.js chiefDesk).
// None of them sends anything to a customer: messages and posts keep going through the approval queue, and only the
// owner approves. Chief gets them only in the owner's own chat (not as a sub-agent) and only once the business is set up.
import { clip } from './util.js';

const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}) });
export function controlTools(rt) {
  const { st, email, secret, steps } = rt;
  const go = (area, action, input, label) => async () => {
    const { chiefDesk } = await import('../clinic.js'), { withDataLock } = await import('../backend.js');
    const r = await chiefDesk(st, email, withDataLock, area, action, input, secret);
    steps.push({ k: 'desk', t: label });
    return r;
  };
  const tools = [
    { name: 'read_dashboard', description: 'Read the business dashboard: what waits for approval, open enquiries, bookings, customer conversations, social posts, invoices and the next appointments. Use it before answering "how is the business doing" or "what needs my attention".',
      schema: obj({}), run: (input) => go('dashboard', 'read', input, 'Read the dashboard')() },
    { name: 'list_approvals', description: 'List what is waiting for the owner\'s approval (id, kind, summary). Only the owner approves or denies; tell them to open Approvals.',
      schema: obj({}), run: (input) => go('approvals', 'list', input, 'Looked at what waits for approval')() },
    { name: 'front_desk', description: 'The front desk records. action: list_enquiries (status new|booked|closed), set_enquiry_status (id, status), list_appointments (days, status), set_appointment_status (id, status booked|completed|noshow|cancelled, optional at = new ISO time). Changes the record only: the customer is NOT messaged, so draft any message for the owner\'s approval separately.',
      schema: obj({ action: { type: 'string', enum: ['list_enquiries', 'set_enquiry_status', 'list_appointments', 'set_appointment_status'] }, id: { type: 'number' }, status: { type: 'string' }, days: { type: 'number' }, at: { type: 'string', description: 'ISO 8601 date-time with timezone offset' } }, ['action']),
      run: (input) => go('front_desk', String(input.action || ''), input, 'Front desk: ' + clip(String(input.action || '').replace(/_/g, ' '), 40))() },
    { name: 'crm', description: 'The CRM records. action: find (query = name, phone or email), update_person (id, name / phone / email), mark_lost (id of a lead, reason), opt_out (id of a lead, opt_out true or false). Use crm_import_contacts for uploads. Never delete people. Changes the record only; nothing is sent.',
      schema: obj({ action: { type: 'string', enum: ['find', 'update_person', 'mark_lost', 'opt_out'] }, query: { type: 'string' }, id: { type: 'number' }, name: { type: 'string' }, phone: { type: 'string' }, email: { type: 'string' }, reason: { type: 'string', description: 'Budget too low | Location did not suit | Bought elsewhere | Not buying now | No response | Other' }, opt_out: { type: 'boolean' } }, ['action']),
      run: (input) => go('crm', String(input.action || ''), input, 'CRM: ' + clip(String(input.action || '').replace(/_/g, ' '), 40))() },
    { name: 'social_calendar', description: 'The social media calendar. action: list (optional status draft|scheduled|published|rejected), cancel (id: a post that is waiting for approval or scheduled and not yet published), reschedule (id, when = new ISO time; a post still waiting for approval keeps waiting). To create a new post use publish_social_post.',
      schema: obj({ action: { type: 'string', enum: ['list', 'cancel', 'reschedule'] }, id: { type: 'number' }, status: { type: 'string' }, when: { type: 'string', description: 'ISO 8601 date-time with timezone offset' } }, ['action']),
      run: (input) => go('social', String(input.action || ''), input, 'Social calendar: ' + clip(String(input.action || ''), 20))() },
    { name: 'follow_ups', description: 'Follow-ups: who has gone quiet. action: list (people due for a follow-up, longest gap first), draft (id = person id from the list: writes the follow-up message in the owner\'s tone and puts it in Approvals). Nothing is sent from here; the owner approves each message.',
      schema: obj({ action: { type: 'string', enum: ['list', 'draft'] }, id: { type: 'number', description: 'Person id, for draft' } }, ['action']),
      run: (input) => go('follow_ups', String(input.action || ''), input, 'Follow-ups: ' + clip(String(input.action || ''), 20))() },
    { name: 'review_requests', description: 'Review requests: who finished a visit recently and has not been asked. action: list, draft (id = person id from the list: writes the review request and puts it in Approvals). Nothing is sent from here; the owner approves each message.',
      schema: obj({ action: { type: 'string', enum: ['list', 'draft'] }, id: { type: 'number', description: 'Person id, for draft' } }, ['action']),
      run: (input) => go('reviews', String(input.action || ''), input, 'Review requests: ' + clip(String(input.action || ''), 20))() },
  ];
  return tools;
}
