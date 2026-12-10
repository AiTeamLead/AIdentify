// Tools: the agent's knowledge base, long-term memory and scheduled routines. Moved from lib/orchestrator.js unchanged
// (same descriptions, same schemas, same behaviour). `rt` is the run's shared state, built once in runAgent().
import { clip, uid, getJ, putJ, withKey } from './util.js';

export function memoryTools(rt) {
  const { st, email, agent, aid, tz, steps, kbAdds, kbDocs } = rt;
  const out = [];
  if (agent) out.push({ name: 'save_knowledge', description: 'Add a document to YOUR knowledge base so you can use it for future tasks: a price list, policy, process, checklist, template, supplier list or research the user gives you or you produced. Use a clear title. Do not use for one-off small talk.',
      schema: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string', description: 'The full content to keep, well organised' } }, required: ['title', 'text'] },
      run: async (input) => {
        const title = clip(input.title, 120), text = String(input.text || '').trim().slice(0, 12000);
        if (!title || text.length < 20) return 'Give a title and the full text to save.';
        kbAdds.push({ title, text });
        kbDocs.push({ title, text }); // usable later in this same task
        steps.push({ k: 'kb', t: 'Added to knowledge: ' + title });
        return 'Saved to your knowledge base as "' + title + '".';
      } });
  if (process.env.AGENT_MEMORY !== 'off') out.push({ name: 'remember', description: 'Save a durable fact the user told you (preferences, models, sizes, names, dates, how they like things done) so you know it next time. One fact per call.',
      schema: { type: 'object', properties: { fact: { type: 'string' } }, required: ['fact'] },
      run: (input) => withKey('as_mem:' + email, async () => {
        const fact = clip(input.fact, 400); if (!fact) return 'Empty fact.';
        const all = await getJ(st, 'as_mem:' + email, {}); const list = all[aid] || [];
        if (list.some((m) => m.text.toLowerCase() === fact.toLowerCase())) return 'Already saved.';
        const m = { id: 'm' + uid(), text: fact, at: Date.now() }; list.push(m); all[aid] = list.slice(-200); await putJ(st, 'as_mem:' + email, all);
        steps.push({ k: 'mem', t: 'Saved to memory: ' + clip(fact, 60) });
        return 'Saved as ' + m.id;
      }) });
  out.push({ name: 'forget', description: 'Delete a saved memory by id when the user says it is wrong or asks you to forget it.',
      schema: { type: 'object', properties: { memory_id: { type: 'string' } }, required: ['memory_id'] },
      run: (input) => withKey('as_mem:' + email, async () => {
        const all = await getJ(st, 'as_mem:' + email, {}); const before = (all[aid] || []).length;
        all[aid] = (all[aid] || []).filter((m) => m.id !== input.memory_id); await putJ(st, 'as_mem:' + email, all);
        if (before !== all[aid].length) steps.push({ k: 'mem', t: 'Forgot a memory' });
        return before === all[aid].length ? 'No memory with that id.' : 'Forgotten.';
      }) });
  out.push({ name: 'create_routine', description: 'Schedule work to run later on its own: a reminder, a recurring check, a follow-up. The instruction is what you will do when it runs; the result is posted in this chat.',
      schema: { type: 'object', properties: { title: { type: 'string', description: 'Short name, e.g. "Furnace filter due"' }, instruction: { type: 'string' }, first_run: { type: 'string', description: 'ISO 8601 date-time with timezone offset' }, repeat_every_days: { type: 'number', description: '0 = once; 1 daily; 7 weekly; 30 monthly; 90 quarterly' } }, required: ['title', 'instruction', 'first_run'] },
      run: (input) => withKey('as_rt:' + email, async () => {
        const first = Date.parse(input.first_run);
        if (!first) return 'first_run must be an ISO date-time.';
        const every = Math.max(0, Math.min(366, Number(input.repeat_every_days) || 0));
        const all = await getJ(st, 'as_rt:' + email, []);
        if (all.filter((r) => r.on).length >= 50) return 'Too many routines; cancel some first.';
        const r = { id: 'r' + uid(), aid, title: clip(input.title, 80), prompt: clip(input.instruction, 1500), next: Math.max(first, Date.now() + 60e3), every, on: true, at: Date.now(), tz: tz || '' };
        all.push(r); await putJ(st, 'as_rt:' + email, all);
        steps.push({ k: 'routine', t: r.title, id: r.id });
        return `Routine ${r.id} created: "${r.title}", first run ${new Date(r.next).toISOString()}${every ? ', repeats every ' + every + ' days' : ', once'}.`;
      }) });
  out.push({ name: 'list_routines', description: 'List this agent\'s scheduled routines.', schema: { type: 'object', properties: {} },
      run: async () => {
        const all = (await getJ(st, 'as_rt:' + email, [])).filter((r) => r.on && r.aid === aid);
        return all.length ? all.map((r) => `${r.id}: "${r.title}" next ${new Date(r.next).toISOString()}${r.every ? ' every ' + r.every + ' days' : ''}`).join('\n') : 'No routines.';
      } });
  out.push({ name: 'cancel_routine', description: 'Cancel a routine by id.', schema: { type: 'object', properties: { routine_id: { type: 'string' } }, required: ['routine_id'] },
      run: (input) => withKey('as_rt:' + email, async () => {
        const all = await getJ(st, 'as_rt:' + email, []); const r = all.find((x) => x.id === input.routine_id && x.aid === aid);
        if (!r) return 'No routine with that id.'; r.on = false; await putJ(st, 'as_rt:' + email, all);
        steps.push({ k: 'routine', t: 'Cancelled: ' + r.title }); return 'Cancelled.';
      }) });
  return out;
}
