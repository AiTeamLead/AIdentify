// Tool: ask the owner to connect one of their apps (shows a Connect card with a secure sign-in).
// Moved from lib/orchestrator.js (TOOL-0): the text of every description, schema and handler is unchanged.
// `rt` is the run's shared state, built once in runAgent().
import { composioOn, connectorIdFor, prettyToolkit } from '../composio.js';
import { clip } from './util.js';
import { blockedMailApp } from '../connectors.js';
export function connectTools(rt) {
  const { steps, conns, acctKits, acctIn, mode } = rt;
  const runs = {
    app_connect: async (input) => {
      const slug = String(input.app || '').toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (!composioOn() && !acctIn) return 'Connecting apps needs a Composio sign-in. Tell the user to open Apps and press "Sign in to Composio" (free, no key), then connect the app.';
      if (!/^[a-z0-9_]{2,60}$/.test(slug)) return 'Give the app slug, e.g. gmail, googlecalendar, slack, notion, github.';
      if (blockedMailApp(slug)) return 'Email is sent by AIdentify itself: nothing to connect. Use send_email. The owner can set their own sending address in Settings.';
      const id = connectorIdFor(slug);
      if (conns.some((c) => c.id === id) || acctKits.includes(slug)) return prettyToolkit(slug) + ' is already connected. Continue.';
      rt.setConnectCard({ id, slug, name: prettyToolkit(slug), why: clip(input.reason, 200) });
      steps.push({ k: 'app', t: 'Asked you to connect ' + prettyToolkit(slug) });
      rt.stop();
      return `A Connect ${prettyToolkit(slug)} card is shown to the user. Stop here; you will continue once they connect it.`;
    }
  };
  const D = {
    app_connect: { name: 'app_connect', description: 'Ask the user to connect one of their apps (shows a Connect card with a secure sign-in) when the task needs an app that is not connected yet. Ends your turn; you continue once they connect it.',
    schema: { type: 'object', properties: { app: { type: 'string', description: 'App slug, e.g. gmail, googlecalendar, slack, notion, github, hubspot' }, reason: { type: 'string', description: 'One line: why you need it' } }, required: ['app'] } }
  };
  const T = (n) => ({ ...D[n], run: runs[n] });
  if (mode === 'chat' && (composioOn() || acctIn)) return [T('app_connect')];
  return [];
}
