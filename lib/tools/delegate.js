// Tools: hand part of a task to a teammate agent (Chief delegates to everyone; agents hand work on, max 2 hops, never back up the chain).
// Moved from lib/orchestrator.js (TOOL-0): the text of every description, schema and handler is unchanged.
// `rt` is the run's shared state, built once in runAgent().
import { replaceMarkers } from '../text.js';
import { runAgent } from '../orchestrator.js';
export function delegateTools(rt) {
  const { agent, approvals, steps, sources, delegated, chain, peers, depth, ctx } = rt;
  const runs = {
    ask_agent: async (input) => {
      const sub = peers.find((a) => a.id === Number(input.agent_id)); if (!sub) return 'No such teammate. Agents: ' + peers.map((a) => a.id + '=' + a.name).join('; ');
      steps.push({ k: 'agent', t: 'Asked ' + sub.name, aid: sub.id });
      const r = await runAgent({ ...ctx, agent: sub, app: (ctx.apps && ctx.apps[sub.id]) || '', delegated, chain: [...chain, agent ? agent.id : 'chief'], message: String(input.task), history: [], depth: depth + 1 });
      approvals.push(...r.approvals); r.steps.forEach((s) => steps.push({ ...s, t: sub.name + ': ' + s.t }));
      // record actions the agent wrote (<<DO: op || {...}>>) are carried up and applied in that agent's app by the page
      const acted = [];
      r.answer = replaceMarkers(r.answer, 'DO', (op, args) => { const full = op.includes('.') ? op : sub.name + '.' + op; delegated.push(`<<DO: ${full} || ${args.trim()}>>`); acted.push(full); return ''; }).trim();
      const base = sources.length;
      r.sources.forEach((s) => sources.push(s));
      const actNote = acted.length ? `\n[${sub.name} queued ${acted.length} record action(s) in its app: ${acted.join(', ')}. They are applied automatically when you finish; do NOT write these actions again yourself.]` : '';
      return `${sub.name} answered${r.sources.length ? ` (its sources are now [${base + 1}]–[${sources.length}])` : ''}:\n` + actNote + '\n' + String(r.answer).replace(/\[(\d+)\]/g, (m, n) => '[' + (base + Number(n)) + ']');
    }
  };
  const D = {
    ask_agent: { name: 'ask_agent', description: (agent ? 'Hand part of this task to a teammate agent whose speciality it is (e.g. ask CRM to add a lead, PartPing to order a part, Nudge to start follow-ups) and get its answer. Its records are created in its own app. ' : 'Delegate a question or task to one of the user\'s agents and get its answer. ') + 'Agents: ' + peers.map((a) => `${a.id}=${a.name}${a.label ? ' (' + a.label + ')' : ''}`).join('; '),
    schema: { type: 'object', properties: { agent_id: { type: 'number' }, task: { type: 'string', description: 'What the agent must do, with every detail it needs (names, emails, amounts, dates)' } }, required: ['agent_id', 'task'] } }
  };
  const T = (n) => ({ ...D[n], run: runs[n] });
  if (depth < 2 && peers.length) return [T('ask_agent')];
  return [];
}
