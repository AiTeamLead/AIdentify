// Tools: posting on social media (one approval per post) and making pictures for posts.
// Moved from lib/orchestrator.js (TOOL-0): the text of every description, schema and handler is unchanged.
// `rt` is the run's shared state, built once in runAgent().
import { approvalBlocked } from './util.js';
import { xConnected } from '../orchestrator.js';
export function socialTools(rt) {
  const { st, email, secret, aid, data, steps, ctx } = rt;
  const runs = {
    publish_social_post: async (input) => {
      if (approvalBlocked('ACTION')) return 'Proposing actions is turned off in Settings → Approvals & safety. Tell the user; do not try another way.';
      let r;
      try { const { queueSocialPost } = await import('../clinic.js'); const { withDataLock } = await import('../backend.js'); r = await queueSocialPost(st, email, { text: input.text, platforms: input.networks, image: input.image, when: input.when, aid }, withDataLock); }
      catch (e) { return 'Not queued: ' + e.message; }
      const p = r.post, pub = p.publish || {};
      if (r.existing) {
        const state = pub.status === 'published' ? 'already published' + ((pub.links || [])[0] ? ': ' + pub.links[0] : '') : pub.status === 'publishing' ? 'being published right now' : p.status === 'draft' ? 'already waiting for the user’s approval (one approval only)' : pub.status ? 'tried already: ' + (pub.status === 'failed' ? 'not published — ' : '') + ((pub.per || []).map((x) => x.line).join('; ') || pub.status) + ' (the user can press Try again on Social Media)' : 'approved and scheduled';
        return `This post is ${state}. Do not create it again, do not make a new picture, do not propose another approval. Tell the user this in one line.`;
      }
      steps.push({ k: 'approval', t: 'Post waiting for approval (' + p.platforms.join(', ') + ')' });
      let xNote = '';
      if (p.platforms.includes('X')) {
        const api = await xConnected(st, email, secret).catch(() => false);
        const xb = api ? null : await import('../xbrowser.js').then((m) => m.xBrowserState(st, email)).catch(() => null);
        xNote = api ? ' X: posts automatically with the picture through the X app.' : xb && xb.signedIn ? ` X: posts automatically with the picture through the app's browser (signed in as ${xb.handle}).` : ' X is not connected: after approval the user presses "Post on X (free)" on Social Media (the picture is copied; Ctrl+V in X attaches it). Tell the user this, and that signing in to X once in Settings › Integrations › X makes it automatic.';
      }
      return `Post #${p.id} with ${p.image ? 'its picture' : 'no picture (one will be made when it is published)'} is on Social Media, waiting for the user's approval (${r.approval.id}). Once approved the app publishes it on ${p.platforms.join(', ')} and shows the live link there. Show the text, say it waits for approval, and stop: do not post it any other way or make another approval.${xNote}`;
    },
    create_image: async (input) => {
      const { generateImage, publicMediaUrl } = await import('../media.js');
      const bizName = (data && data.wp && data.wp.profile && data.wp.profile.business) || ctx.bizName || '';
      let m; try { m = await generateImage(input.prompt, { size: input.size, brand: { name: bizName } }); } catch (e) { return e.message + ' Do not post without a picture when one was asked for: tell the user why.'; }
      steps.push({ k: 'image', t: m.provider === 'local' ? 'Made a designed picture (the AI image models were unavailable)' : 'Made an image', shot: m.path });
      let url = '', why = ''; try { url = await publicMediaUrl(m.path); } catch (e) { why = e.message; }
      return url
        ? `Image ready (shown to the user). Public link for posts: ${url}\nUse this exact link as the image (image_url / media url in the social apps' tools). Model: ${m.model}.${m.provider === 'local' ? ' (The AI image models were unavailable, so this is a designed picture with the headline. It is a real picture: post it; never fall back to a text-only post.)' : ''}`
        : `Image ready (shown to the user): ${m.path}. A public link couldn't be made (${why}). Still try the social app's tool with image ${m.path}: it is retried with a public link when the post runs. If that fails, post it through your browser: open the site (browser_open), start a new post, then browser_upload with image ${m.path}. Tell the user the fix in one line if both fail.`;
    }
  };
  const D = {
    publish_social_post: { name: 'publish_social_post', description: 'THE way to post on Instagram, Facebook, LinkedIn or X. Puts ONE post (text + its picture) on Social Media with ONE approval; when the user approves, the app publishes it with that exact picture and shows the live link. Never use propose_action or app tools to post; never make a second approval or a new picture for the same post.',
    schema: { type: 'object', properties: { text: { type: 'string', description: 'The finished post text (no picture links in it)' }, networks: { type: 'array', items: { type: 'string' }, description: 'Any of Instagram, Facebook, LinkedIn, X' }, image: { type: 'string', description: 'The picture link: the one the user attached ("Image attached by the user: <link>") or the link create_image returned' }, when: { type: 'string', description: 'Optional ISO date-time to publish later; empty = as soon as it is approved' } }, required: ['text', 'networks'] } },
    create_image: { name: 'create_image', description: 'Make an image (a post graphic, festival greeting, product or property visual) from a detailed description: subject, style, colours, text on it, brand. Returns its link for social posts or browser_upload, and shows it to the user.',
    schema: { type: 'object', properties: { prompt: { type: 'string', description: 'Detailed description of the image' }, size: { type: 'string', description: 'square (Instagram feed, default), portrait (stories/reels) or landscape (X, LinkedIn)' } }, required: ['prompt'] } }
  };
  const T = (n) => ({ ...D[n], run: runs[n] });
  return [T('publish_social_post'), T('create_image')];
}
