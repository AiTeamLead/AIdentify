// Tools: propose an action in a connected app, send an email, ask the user one question, create a lead funnel. Anything that changes something outside waits for the owner's approval (gate).
// Moved from lib/orchestrator.js (TOOL-0): the text of every description, schema and handler is unchanged.
// `rt` is the run's shared state, built once in runAgent().
import { withApprovals } from '../appr-store.js';
import { composioOn } from '../composio.js';
import { review as reviewRule } from '../rules.js';
import { isEmail } from '../text.js';
import { approvalBlocked, clip, uid } from './util.js';
export function commsTools(rt) {
  const { st, email, aid, approvals, conns, ctx, gate, message, mode, funnelOn, canEmail, steps } = rt;
  const runs = {
    propose_action: async (input) => {
      const app = String(input.app || '').toLowerCase().trim() || 'draft';
      if (approvalBlocked('ACTION')) return 'Proposing actions in connected apps is turned off in Settings → Approvals & safety. Tell the user; do not try another way.';
      // Draft approvals: no app needed (a new account still gets an approval queue), and apps connected with a plain
      // key (no Composio) can't be changed directly yet, so their actions become approved drafts too. Approving a
      // draft never sends or posts anything; the user copies the approved text.
      const conn = conns.find((c) => c.id === app);
      const draft = app === 'draft' || !conn || (conn.via !== 'composio' || !composioOn());
      const a = { id: 'a' + uid(), aid, app, summary: clip(input.summary, 200), request: clip(input.request, 3000), status: 'pending', at: Date.now(), ...(draft ? { kind: 'draft' } : {}) };
      if (draft) {
        const why = app === 'draft' ? '' : !conn ? ` ("${app}" isn't connected, so it's saved as a draft: approving it sends nothing; the user posts or sends it themselves, or connects ${app} in Plugins)` : ` (${app} is connected with a key, which can read but can't make changes yet, so approving it sends nothing; the user does it themselves)`;
        return gate(a, a.summary + (app !== 'draft' ? ' in ' + app : ''), 'Draft waiting for your approval', (x) => `Draft ${x.id} is in the user's approval queue${why}. Show the finished text and say it is waiting for their approval; never say it was sent or posted.`);
      }
      return gate(a, a.summary + ' in ' + app, 'Waiting for your approval', (x) => `Approval ${x.id} requested. Tell the user what will happen once they approve; do not claim it is done.`);
    },
    send_email: async (input) => {
      const to = clip(input.to, 200);
      if (!isEmail(to)) return `"${to}" is not a valid email address. Ask the user for the right one.`;
      if (/\[[^\]]{2,40}\]/.test(String(input.subject) + String(input.body))) return 'The email still has [placeholders]. Fill them in from what you know, or ask the user, then call send_email again.';
      if (approvalBlocked('EMAIL')) return 'Sending email is turned off in Settings → Approvals & safety. Tell the user; do not try another way.';
      const a = { id: 'a' + uid(), aid, app: 'gmail', kind: 'email', to, subject: clip(input.subject, 300), body: String(input.body || '').slice(0, 8000), summary: clip('Email ' + to + ': ' + input.subject, 200), request: '', status: 'pending', at: Date.now() };
      return gate(a, `send an email to ${to} (subject: ${clip(input.subject, 120)})`, 'Email waiting for your approval', (x) => `Email to ${to} is ready and waiting for the user's approval (${x.id}). Show the email briefly and say it goes out from their Gmail when they press Approve.`);
    },
    ask_user: async (input) => { rt.setQuestion({ q: clip(input.question, 300), ph: clip(input.placeholder, 80), opts: (Array.isArray(input.options) ? input.options : []).map((o) => clip(o, 80)).filter(Boolean).slice(0, 4) }); rt.stop(); return 'Question shown to the user. Stop here.'; },
    create_funnel: async (input) => {
      if (!funnelOn) return 'Unknown tool.';
      if ((rt.skillList || []).some((k) => k.source === 'builtin' && k.id === 'funnel' && k.off)) return 'The owner paused the Funnel skill on the Skills page. Tell the user; do not create the page another way.';
      const { createFunnel } = await import('../funnels.js');
      let f;
      try { f = await createFunnel(st, email, input); } catch (e) { return e.message; }
      steps.push({ k: 'record', t: `Saved a draft funnel: ${clip(f.name, 60)}` });
      return `Draft "${f.name}" is saved on the Funnels screen. It is not live. Tell the user to open Funnels, check the words and press Publish.`;
    },
  };
  const D = {
    propose_action: { name: 'propose_action', description: 'Propose an action that changes something in a connected app (send or draft an email, create a calendar event, post a message, create a ticket…). It waits for the user\'s approval; never say it is done before approval. With app "draft" (always available, no app needed) the finished text (post, reply, caption, email) goes to the user\'s approval queue as a draft they approve and then send or post themselves.',
      schema: { type: 'object', properties: { app: { type: 'string', description: 'Connected app id, e.g. gmail, gcal, slack, or "draft" when no app is connected' }, summary: { type: 'string', description: 'One line the user approves, e.g. "Email anil@acme.com the revised quote"' }, request: { type: 'string', description: 'Full details needed to do it' } }, required: ['app', 'summary', 'request'] } },
    send_email: { name: 'send_email', description: 'Send an email from the user\'s own connected mailbox: a follow-up to a lead, a reply, a quote, a reminder. Write the final subject and body (no placeholders). It is sent only after the user approves it in chat; never say it was sent before approval.',
    schema: { type: 'object', properties: { to: { type: 'string', description: 'Recipient email address' }, subject: { type: 'string' }, body: { type: 'string', description: 'Plain-text email body, ready to send, signed with the user\'s name' } }, required: ['to', 'subject', 'body'] } },
    ask_user: { name: 'ask_user', description: 'Ask the user ONE missing detail you need to continue. Offer 2-4 likely answers as options when you can. Ends your turn; their reply comes as the next message.',
    schema: { type: 'object', properties: { question: { type: 'string' }, placeholder: { type: 'string', description: 'Hint shown in the reply box' }, options: { type: 'array', items: { type: 'string' }, description: 'Suggested answers shown as buttons (may be empty)' } }, required: ['question'] } },
    create_funnel: { name: 'create_funnel', description: 'Save a draft lead page (funnel) for the business: a free offer, a visit booking, a short quiz or an event sign-up. You write the words; the app builds the page. It is not published: the owner checks it and presses Publish. Use only facts from the business knowledge or the user.',
    schema: { type: 'object', properties: {
      type: { type: 'string', enum: ['offer', 'visit', 'quiz', 'event'] }, name: { type: 'string', description: 'Short name the owner sees' },
      headline: { type: 'string' }, sub: { type: 'string', description: 'One or two sentences under the headline' }, button: { type: 'string', description: 'Button label' },
      bullets: { type: 'array', items: { type: 'string' }, description: 'Up to 5 short points' }, thanks: { type: 'string', description: 'Message after the form is sent' },
      questions: { type: 'array', description: 'Quiz only: up to 4 questions', items: { type: 'object', properties: { q: { type: 'string' }, options: { type: 'array', items: { type: 'string' } } }, required: ['q', 'options'] } },
      deadline: { type: 'string', description: 'Event only: last day to register, YYYY-MM-DD, only if the user gave one' },
      color: { type: 'string', enum: ['orange', 'blue', 'green', 'plum', 'slate'] } },
      required: ['type', 'headline'] } }
  };
  const T = (n) => ({ ...D[n], run: runs[n] });
  const out = [T('propose_action')];
  if (canEmail) out.push(T('send_email'));
  if (mode === 'chat') out.push(T('ask_user'));
  if (funnelOn) out.push(T('create_funnel'));
  return out;
}
