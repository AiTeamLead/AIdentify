// Tools: propose an action in a connected app, send an email, ask the user one question, build a website. Anything that changes something outside waits for the owner's approval (gate).
// Moved from lib/orchestrator.js (TOOL-0): the text of every description, schema and handler is unchanged.
// `rt` is the run's shared state, built once in runAgent().
import { withApprovals } from '../appr-store.js';
import { composioOn } from '../composio.js';
import { canPublishSites } from '../credits.js';
import { review as reviewRule } from '../rules.js';
import { makeSiteImages, priorFromApproval } from '../site-images.js';
import { THEMES, cleanContent, hashHtml, projectName, renderSiteFit, resolveContact } from '../sites.js';
import { isEmail } from '../text.js';
import { approvalBlocked, clip, uid } from './util.js';
export function commsTools(rt) {
  const { st, email, aid, approvals, conns, ctx, gate, message, mode, siteOn, canEmail, steps } = rt;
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
    build_site: async (input) => {
      if (!siteOn) return 'Unknown tool.';
      if ((rt.skillList || []).some((k) => k.source === 'builtin' && k.id === 'website' && k.off)) return 'The owner paused the Website skill on the Skills page. Tell the user; do not build the site another way.'; // SITE-2
      if (approvalBlocked('SITE')) return 'Publishing websites is turned off in Settings → Approvals & safety. Tell the user; do not try another way.';
      const { siteFacts } = await import('../clinic.js');
      const facts = await siteFacts(st, email);
      if (!facts) return 'There is no business profile yet. Ask the user to finish setting up their business in the owner app first (name, city, services, phone), then try again.';
      const cc = cleanContent(input); if (!cc.ok) return cc.error;
      // the contact must be the saved one or one the owner typed in this chat, never something the model made up
      const said = [message, ...(ctx.history || []).filter((m) => m && m.r === 'u').map((m) => m.t)].join('\n').replace(/\[\[mock:[\s\S]*?\]\]/g, ''); // test directives are not what the owner typed
      const ct = resolveContact({ channel: input.contact_channel, value: input.contact_value, facts, said }); if (!ct.ok) return ct.error;
      // the 3 pictures: the account's own AI key through generateImage, a designed card when that is not possible; a picture whose prompt did not change is reused from the version the owner is looking at
      const prior = await withApprovals(st, email, (all) => priorFromApproval(all.find((x) => x && x.kind === 'site_deploy' && x.status === 'pending' && x.imgs)));
      let made = { images: {}, summary: { ai: 0, card: 0, reused: 0 } };
      try {
        made = await makeSiteImages({ ideas: cc.content.imageIdeas, titles: { hero: cc.content.headline, about: facts.biz, banner: cc.content.tagline || cc.content.services[0].name }, facts, brandHex: (THEMES[cc.content.theme] || THEMES.warm).brand, prior });
      } catch (e) { steps.push({ k: 'image', t: 'Could not make the pictures, the page has none: ' + clip(e.message, 100) }); }
      const fit = renderSiteFit({ content: cc.content, contact: ct, facts, images: made.images });
      const html = fit.html, got = Object.keys(fit.images).length, sm = made.summary;
      if (got) steps.push({ k: 'image', t: `${got} pictures on the page` + (sm.ai ? `: ${sm.ai} AI-made` : '') + (sm.card ? `${sm.ai ? ', ' : ': '}${sm.card} designed (no AI image available)` : '') + (sm.reused ? `${sm.ai || sm.card ? ', ' : ': '}${sm.reused} kept from the last version` : '') });
      const picNote = !got ? ' The page has no pictures this time.' : sm.card && !sm.ai ? ' The pictures are designed cards because no AI image key was available (Settings → AI key adds real pictures).' : sm.card ? ' Some pictures are designed cards because an AI image was not available.' : '';
      const planOk = await canPublishSites(st, email); // free plans build and preview; publishing is a paid feature
      const canPublish = !!(process.env.VERCEL_TOKEN || '').trim() && planOk; // told up front, not only after the owner presses Approve
      // an owner's "never" rule still blocks it, but an "allow" rule (or an earlier approval) can never skip the preview: the owner always sees the page first
      const action = `publish a website for ${facts.biz}`;
      const v = await reviewRule({ st, email, aid: null, action, fallback: 'ask' });
      if (v.decision === 'never') { steps.push({ k: 'approval', t: 'Blocked by your rule: ' + v.rule.action }); return `Not allowed: the owner's rule says never ${v.rule.action}. Do not try to work around it; tell the user briefly.`; }
      const a = { id: 'a' + uid(), aid, app: 'vercel', kind: 'site_deploy', summary: clip(`Publish the website for ${facts.biz}`, 200), preview: html, imgs: Object.fromEntries(Object.entries(fit.images).map(([s, v]) => [s, { key: v.key, source: v.source }])), // only the keys: the bytes are in the preview
        hash: hashHtml(html), project: projectName(facts.biz, email), contactLabel: clip(`${ct.label}: ${ct.display}`, 120), canPublish, planLocked: !planOk, request: '', status: 'pending', at: Date.now(), ruleAction: clip(action, 200) };
      await withApprovals(st, email, (all) => { // a newer version replaces the one still waiting
        for (const x of all) if (x && x.kind === 'site_deploy' && x.status === 'pending') { x.status = 'declined'; x.done = Date.now(); x.result = 'Replaced by a newer version.'; delete x.preview; delete x.imgs; }
        all.unshift(a);
      });
      const { imgs: _kept, ...shown } = a; // the picture copies are only for reuse on the next build; the chat response already carries them inside the page
      approvals.push(shown);
      steps.push({ k: 'approval', t: 'Website preview waiting for your approval' });
      return `${canPublish ? '' : !planOk ? 'Publishing a website is part of the paid plans (Standard or higher), so this is a preview only: tell the user they can look at the page now, and that they can publish it after upgrading in Plan & credits. ' : 'Publishing is not set up on this server yet (an admin must add VERCEL_TOKEN in Settings): tell the user they can look at the page but it cannot go live yet. '}The page is built and the user can see it now, with an Approve button (${a.id}). Do NOT say it is published or live: that only happens after they press Approve. In two or three lines say what is on the page (${ct.label.toLowerCase()} contact: ${ct.display}) and invite them to look at it; if they want changes, call build_site again with the changes (pictures that did not change are kept).${picNote}`;
    }
  };
  const D = {
    propose_action: { name: 'propose_action', description: 'Propose an action that changes something in a connected app (send or draft an email, create a calendar event, post a message, create a ticket…). It waits for the user\'s approval; never say it is done before approval. With app "draft" (always available, no app needed) the finished text (post, reply, caption, email) goes to the user\'s approval queue as a draft they approve and then send or post themselves.',
      schema: { type: 'object', properties: { app: { type: 'string', description: 'Connected app id, e.g. gmail, gcal, slack, or "draft" when no app is connected' }, summary: { type: 'string', description: 'One line the user approves, e.g. "Email anil@acme.com the revised quote"' }, request: { type: 'string', description: 'Full details needed to do it' } }, required: ['app', 'summary', 'request'] } },
    send_email: { name: 'send_email', description: 'Send an email from the user\'s own connected mailbox: a follow-up to a lead, a reply, a quote, a reminder. Write the final subject and body (no placeholders). It is sent only after the user approves it in chat; never say it was sent before approval.',
    schema: { type: 'object', properties: { to: { type: 'string', description: 'Recipient email address' }, subject: { type: 'string' }, body: { type: 'string', description: 'Plain-text email body, ready to send, signed with the user\'s name' } }, required: ['to', 'subject', 'body'] } },
    ask_user: { name: 'ask_user', description: 'Ask the user ONE missing detail you need to continue. Offer 2-4 likely answers as options when you can. Ends your turn; their reply comes as the next message.',
    schema: { type: 'object', properties: { question: { type: 'string' }, placeholder: { type: 'string', description: 'Hint shown in the reply box' }, options: { type: 'array', items: { type: 'string' }, description: 'Suggested answers shown as buttons (may be empty)' } }, required: ['question'] } },
    build_site: { name: 'build_site', description: 'Build a one-page website for the user\'s business from the words you write. The app turns them into a finished, mobile-friendly page and shows it to the user with an Approve button; only after they approve is it published. Never write HTML, CSS or code. Use only facts from the business knowledge or from the user; never invent services, prices, reviews, numbers, awards or contact details; no [placeholders]. Ask the user which contact channel to use (ask_user: WhatsApp or Email) BEFORE calling this. Call it again with the changes if they want edits.',
    schema: { type: 'object', properties: {
      headline: { type: 'string', description: 'Main headline, at most 80 characters' }, tagline: { type: 'string', description: 'One supporting line' },
      about: { type: 'string', description: 'Two short paragraphs about the business, separated by a blank line' },
      services: { type: 'array', description: '1 to 8 services or products from the business knowledge', items: { type: 'object', properties: { name: { type: 'string' }, text: { type: 'string', description: 'One short line, no prices unless known' } }, required: ['name'] } },
      highlights: { type: 'array', description: 'Up to 4 qualitative reasons to choose the business (no statistics or testimonials)', items: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' } }, required: ['title'] } },
      images: { type: 'object', description: 'The app adds three pictures to the page. For each, say in ONE short line what it should show (a scene or subject that fits this business, for example "a bright treatment room with a dental chair"). Never ask for text, signs, logos, prices or people\'s faces to be readable in a picture. If you leave one out, the app picks a generic scene', properties: { hero: { type: 'string', description: 'Main picture at the top of the page' }, about: { type: 'string', description: 'Picture next to the About text' }, banner: { type: 'string', description: 'Wide picture above the contact section' } } },
      steps: { type: 'array', description: 'Optional "How it works": up to 3 short steps a customer goes through (for example Message us, Pick a time, Visit). Only steps that are true for this business', items: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' } }, required: ['title'] } },
      faq: { type: 'array', description: 'Up to 5 questions customers really ask', items: { type: 'object', properties: { q: { type: 'string' }, a: { type: 'string' } }, required: ['q', 'a'] } },
      cta: { type: 'string', description: 'Button text, for example "Book a visit"' }, theme: { type: 'string', enum: ['warm', 'fresh', 'bold', 'ocean', 'rose', 'forest'], description: 'Colour style: warm (orange), fresh (teal), bold (dark purple), ocean (blue), rose (pink), forest (green). Pick what suits the business' },
      contact_channel: { type: 'string', enum: ['whatsapp', 'email'], description: 'What the user chose with ask_user' },
      contact_value: { type: 'string', description: 'Only if the user typed a different number or address than the one saved; copy it exactly as they typed it' } },
      required: ['headline', 'services', 'contact_channel'] } }
  };
  const T = (n) => ({ ...D[n], run: runs[n] });
  const out = [T('propose_action')];
  if (canEmail) out.push(T('send_email'));
  if (mode === 'chat') out.push(T('ask_user'));
  if (siteOn) out.push(T('build_site'));
  return out;
}
