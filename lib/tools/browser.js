// Tools: each agent has its own computer (open-dot): Chief and the Research / Browser agents (or any agent given the browser tool) use theirs.
// Moved from lib/orchestrator.js (TOOL-0): the text of every description, schema and handler is unchanged.
// `rt` is the run's shared state, built once in runAgent().
import { clip, uid, approvalBlocked } from './util.js';
import { browserAct, shotUrl } from '../browser.js';
import { signInNote } from '../orchestrator.js';

// Recent public posts per network: the network's own search (when the agent's browser is signed in) or Google.
const SOCIAL_POST = {
  instagram: { site: 'instagram.com/p', post: /(?:https?:\/\/)?(?:www\.)?instagram\.com\/(?:[\w.]+\/)?(?:p|reel)\/[\w-]+/, native: (q, l, tag) => 'https://www.instagram.com/explore/tags/' + encodeURIComponent(tag) + '/' },
  x: { site: 'x.com', post: /(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/\w+\/status\/\d+/, native: (q, l) => 'https://x.com/search?f=live&q=' + encodeURIComponent((q + ' ' + l).trim()) },
  linkedin: { site: 'linkedin.com/posts', post: /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/(?:posts\/[\w%.-]+|feed\/update\/urn:li:(?:activity|share|ugcPost):\d+)/, native: (q, l) => 'https://www.linkedin.com/search/results/content/?sortBy=%22date_posted%22&keywords=' + encodeURIComponent((q + ' ' + l).trim()) },
  facebook: { site: 'facebook.com', post: /(?:https?:\/\/)?(?:www\.|m\.)?facebook\.com\/(?:[\w.]+\/(?:posts|videos)\/[\w]+|permalink\.php\?[^\s"]+|groups\/[\w.]+\/posts\/\d+)/, native: (q, l) => 'https://www.facebook.com/search/posts?q=' + encodeURIComponent((q + ' ' + l).trim()) },
};

export function browserTools(rt) {
  const { email, secret, agent, aid, ctx, conns, acctKits, canBrowse, steps, gate } = rt;
  const h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links = async (name, input) => {
      if (!canBrowse) return 'This agent has no browser. Ask Chief, the Research agent or the Browser agent.';
      const op = name.slice('browser_'.length);
      // A network connected through Composio is posted to with its connected account, never through the browser:
      // the browser is not signed in and would only show a login page (and ask the owner for a password).
      if (op === 'open' || op === 'read') {
        let host = ''; try { host = new URL(String(input.url || '')).hostname.replace(/^(www|m|mobile)\./, ''); } catch { /* no url */ }
        const net = { 'facebook.com': 'facebook', 'fb.com': 'facebook', 'instagram.com': 'instagram', 'linkedin.com': 'linkedin', 'x.com': 'twitter', 'twitter.com': 'twitter' }[host];
        const ids = new Set([...(acctKits || []).map((k) => String(k).toLowerCase()), ...conns.map((c) => String(c.id).toLowerCase())]);
        const has = net && (ids.has(net) || (net === 'twitter' && ids.has('x')) || (net === 'facebook' && ids.has('facebook_page')));
        if (has) { steps.push({ k: 'browser', t: 'Used the connected ' + net + ' account instead of the browser' }); return `${net === 'twitter' ? 'X' : net[0].toUpperCase() + net.slice(1)} is connected through Composio. Do NOT use the browser for it and do not ask the user to sign in. Use the connected account's tools: search for the ${net} tool for this (for posting: create the post with the image link), then run it. If that tool fails, report its exact error.`; }
      }
      let r;
      const send = ctx.approvedSend; // set only for a task created from an approved reply (see factory.js propose_reply)
      if (send && op === 'open') { let h = ''; try { h = new URL(String(input.url)).hostname.replace(/^www\./, ''); } catch { /* bad url */ } if (!h || !(h === send.host || h.endsWith('.' + send.host))) return `This send task may only use ${send.host}.`; }
      try { r = await browserAct({ email, aid, op, input, approved: !!send && op !== 'open' }); }
      catch (e) { return 'Browser: ' + e.message; }
      if (r.needsApproval) {
        if (approvalBlocked('BROWSER')) return 'That browser step (pay, submit, sign in or delete) is turned off in Settings → Approvals & safety.';
        const a = { id: 'a' + uid(), aid, app: 'browser', kind: 'browser', op, input, summary: clip(r.summary, 200), status: 'pending', at: Date.now() };
        return gate(a, 'in the browser: ' + clip(r.summary, 200), 'Browser step waiting for your approval', () => r.summary + ' This step waits for the user to press Approve. Do not say it is done.');
      }
      let shot = '';
      try { if (r.shot) shot = shotUrl(r.shot, email, await secret()); } catch { /* shot is optional */ }
      steps.push({ k: 'browser', t: clip((op === 'open' ? 'Opened ' : op + ' ') + (r.title || r.url || ''), 90), shot });
      if (r.loginWall) { steps.push({ k: 'signin', t: 'Sign in to ' + r.loginWall + ' on ' + (agent ? agent.name : 'Chief') + '’s computer' }); return signInNote(r.loginWall, r.url); }
      if (op === 'links') { const want = String(input.match || '').toLowerCase(); const ls = (r.links || []).filter((l) => !want || (l.href + ' ' + l.text).toLowerCase().includes(want)); const seen = new Set(); return `Links on ${r.url}:\n` + (ls.filter((l) => !seen.has(l.href) && seen.add(l.href)).slice(0, 60).map((l) => `- ${l.text ? clip(l.text, 80) + ' → ' : ''}${l.href}`).join('\n') || '(none)'); }
      return `Browser page: ${r.title || '(no title)'}\nURL: ${r.url || ''}\n${r.text || ''}`;
    };
  const runs = {
    browser_open: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_open', input),
    browser_read: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_read', input),
    browser_click: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_click', input),
    browser_type: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_type', input),
    browser_press: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_press', input),
    browser_scroll: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_scroll', input),
    browser_upload: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_upload', input),
    browser_comment: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_comment', input),
    browser_links: (input) => h_browser_open_browser_read_browser_click_browser_type_browser_press_browser_scroll_browser_upload_browser_comment_browser_links('browser_links', input),
    find_social_posts: async (input) => {
      if (!canBrowse) return 'This agent has no browser. Ask Chief.';
      const net = String(input.network || 'instagram').toLowerCase().replace(/twitter/, 'x').trim();
      const q = String(input.query || '').trim().slice(0, 120), loc = String(input.location || '').trim().slice(0, 60), lim = Math.max(1, Math.min(20, Number(input.limit) || 10));
      const P = SOCIAL_POST[net]; if (!P) return 'Networks: instagram, x, linkedin, facebook.';
      const tag = String(input.hashtag || (q + loc)).replace(/^#/, '').replace(/[^\p{L}\p{N}_]/gu, '').toLowerCase().slice(0, 60);
      const tries = [P.native(q, loc, tag), 'https://www.google.com/search?hl=en&tbs=qdr:m&q=' + encodeURIComponent(`site:${P.site} ${q} ${loc}`.trim())];
      const found = new Map(); let wall = '';
      for (const url of tries) {
        try {
          const r1 = await browserAct({ email, aid, op: 'open', input: { url } });
          if (r1.loginWall) { wall = r1.loginWall; continue; }
          const r2 = await browserAct({ email, aid, op: 'links', input: {} });
          for (const l of r2.links || []) {
            let h = l.href; try { const u = new URL(h); if (/google\./.test(u.hostname) && u.pathname === '/url') h = u.searchParams.get('q') || h; } catch { /* keep */ }
            const m = h.match(P.post); if (!m) continue;
            const key = m[0].replace(/\/$/, ''); if (!found.has(key)) found.set(key, { url: (key.startsWith('http') ? key : 'https://' + key).replace(/^https?:\/\/(?!www\.)(instagram|facebook|linkedin)/, 'https://www.$1'), text: l.text });
          }
          steps.push({ k: 'browser', t: 'Searched ' + (url.includes('google.') ? 'Google' : net) + ' for ' + clip(q + (loc ? ' ' + loc : ''), 60) });
          if (found.size >= lim) break;
        } catch (e) { /* try the next way */ }
      }
      const list = [...found.values()].slice(0, lim);
      if (wall) steps.push({ k: 'signin', t: 'Sign in to ' + wall + ' on ' + (agent ? agent.name : 'Chief') + '’s computer' });
      const note = wall ? '\n\n' + signInNote(wall, '') : '';
      if (!list.length) return 'No public posts found for that.' + (wall ? '' : ' Try other words, a hashtag, or another network.') + note;
      return `Posts on ${net} about "${q}${loc ? ' ' + loc : ''}" (open each with browser_open, read the post and its comments, then comment where you can genuinely help):\n` + list.map((p, i) => `${i + 1}. ${p.url}${p.text ? ' — ' + clip(p.text, 120) : ''}`).join('\n') + note;
    }
  };
  const D = {
    browser_open: { name: 'browser_open', description: 'Open a public http(s) page in this agent’s real browser and read it. Private, localhost and internal addresses are refused.', schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
    browser_read: { name: 'browser_read', description: 'Read the page currently open in this agent’s browser.', schema: { type: 'object', properties: {} } },
    browser_click: { name: 'browser_click', description: 'Click visible text on the open page. Paying, buying, submitting, deleting, or signing in waits for the owner’s approval.', schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
    browser_type: { name: 'browser_type', description: 'Type into a field identified by its label or placeholder. Passwords and one-time codes wait for approval. Never invent a password.', schema: { type: 'object', properties: { into: { type: 'string' }, text: { type: 'string' }, secret: { type: 'boolean' } }, required: ['into', 'text'] } },
    browser_press: { name: 'browser_press', description: 'Press one keyboard key, usually Enter.', schema: { type: 'object', properties: { key: { type: 'string' } } } },
    browser_scroll: { name: 'browser_scroll', description: 'Scroll the open page down (positive) or up (negative) to see more, e.g. more comments or posts.', schema: { type: 'object', properties: { dy: { type: 'number', description: 'Pixels, e.g. 800 or -800' } } } },
    browser_upload: { name: 'browser_upload', description: 'Put an image into the open page’s file picker, e.g. Instagram’s new post. image = the /api/media/… link from create_image or an attached image, or a public image link. click = the button that opens the picker (e.g. "Select from computer") when the page has no file field yet.', schema: { type: 'object', properties: { image: { type: 'string' }, click: { type: 'string' } }, required: ['image'] } },
    browser_comment: { name: 'browser_comment', description: 'Post a comment (or an @reply to someone) on a social post in your browser, in one step: opens the post, writes the text in its comment box, submits it and checks it appeared. Waits for the owner\'s approval. Use this instead of browser_type + browser_click for comments and replies on Instagram, Facebook, LinkedIn and X.',
      schema: { type: 'object', properties: { url: { type: 'string', description: 'The post link' }, text: { type: 'string', description: 'The comment: short, specific to the post, in the business\'s voice' }, reply_to: { type: 'string', description: 'Their @handle when replying to a commenter (optional)' } }, required: ['url', 'text'] } },
    browser_links: { name: 'browser_links', description: 'List the links on the open page (posts, profiles, results) with their text, to pick which post or profile to open next.', schema: { type: 'object', properties: { match: { type: 'string', description: 'Only links containing this text, e.g. "/p/" for Instagram posts or "/status/" for X' } } } },
    find_social_posts: { name: 'find_social_posts', description: 'Find recent public posts about a topic on Instagram, X, LinkedIn or Facebook (e.g. people asking for skincare advice in Hyderabad, posts under #hyderabadskincare) to comment on and start conversations. Uses the network itself when your browser is signed in, otherwise Google. Returns post links to open with browser_open.',
      schema: { type: 'object', properties: { network: { type: 'string', description: 'instagram | x | linkedin | facebook' }, query: { type: 'string', description: 'Topic words, e.g. "skin care tips", "acne treatment"' }, location: { type: 'string', description: 'City or area, e.g. Hyderabad (optional)' }, hashtag: { type: 'string', description: 'Instagram hashtag without #, e.g. hyderabadskincare (optional)' }, limit: { type: 'number' } }, required: ['query'] } }
  };
  const T = (n) => ({ ...D[n], run: runs[n] });
  if (!canBrowse) return [];
  return ['browser_open', 'browser_read', 'browser_click', 'browser_type', 'browser_press', 'browser_scroll', 'browser_upload', 'browser_comment', 'browser_links', 'find_social_posts'].map(T);
}
