// Tools: saving and loading skills (lib/skills.js). A skill says how; these tools only read and write skills.
import { clip, uid } from './util.js';
import { listSkills } from '../rules.js';
import { addApproval, withApprovals } from '../appr-store.js';
import { findSkill, readSkillFile, checkSkillDraft } from '../skills.js';

export function skillTools(rt) {
  const { st, email, agent, steps, skillList } = rt;
  const out = [];
  out.push({ name: 'save_skill', description: 'Propose a reusable skill: the steps for a task you will repeat (how this owner wants follow-ups written, a monthly report recipe…). Updates the skill if the name exists. The owner must approve it before it can be used, so tell them it is waiting. Never put keys or passwords in it, and do not write wording that skips approvals. Long material goes in files (reference files, opened only when needed).',
    schema: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string', description: 'One line: when to use it' }, instructions: { type: 'string', description: 'The steps, in markdown' }, tools: { type: 'array', items: { type: 'string' }, description: 'Names of the tools the skill uses (only tools you have)' }, files: { type: 'array', items: { type: 'object', properties: { name: { type: 'string', description: 'e.g. prices.md' }, text: { type: 'string' } } }, description: 'Reference files, at most 5' } }, required: ['name', 'instructions'] },
    run: async (input) => {
      if (rt.untrusted) return 'Skills cannot be created from here. Tell the user to ask in their own Chief chat.';
      const chk = checkSkillDraft(input, { knownTools: rt.toolNames(), builtinNames: skillList.filter((k) => k.source === 'builtin').map((k) => k.name) });
      if (!chk.ok) return 'Not saved: ' + chk.error;
      const cur = (await listSkills(st, email)).find((k) => k.name.toLowerCase() === chk.name.toLowerCase());
      const extras = { ...chk.extras, source: 'chief', version: String(cur ? (Number(cur.version) || 1) + 1 : 1) };
      if (cur && !('tools' in extras)) extras.tools = cur.tools || [];
      // one open proposal per skill name: a newer one replaces the older
      await withApprovals(st, email, (all) => { for (const x of all) if (x && x.kind === 'skill' && x.status === 'pending' && String(x.skill && x.skill.name).toLowerCase() === chk.name.toLowerCase()) { x.status = 'declined'; x.done = Date.now(); x.result = 'Replaced by a newer version.'; } });
      const a = { id: 'a' + uid(), aid: agent ? agent.id : 'assistant', app: 'skills', kind: 'skill', summary: clip(`${cur ? 'Update' : 'New'} skill: ${chk.name}${chk.description ? ' — ' + chk.description : ''}`, 200),
        request: chk.body + ((extras.tools || []).length ? `\n\nUses tools: ${extras.tools.join(', ')}` : '') + ((extras.refs || []).length ? `\nReference files: ${extras.refs.map((r) => r.name).join(', ')}` : ''),
        skill: { name: chk.name, description: chk.description, body: chk.body, aid: agent ? agent.id : null, extras }, status: 'pending', at: Date.now() };
      await addApproval(st, email, a); rt.approvals.push(a);
      steps.push({ k: 'approval', t: `Skill waiting for your approval: ${chk.name}` });
      return `Skill "${chk.name}" is waiting for the owner's approval (${a.id}); it can be used once they approve it. Tell them what it does in one line and stop: do not use it yet.`;
    } });
  if (skillList.length) out.push({ name: 'use_skill', description: 'Load the full instructions of one of your saved skills: ' + skillList.map((k) => k.name).join(', ') + '.', schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    run: async (input) => {
      const k = findSkill(skillList, input.name);
      if (!k) return `No skill named "${clip(input.name, 60)}". Saved skills: ${skillList.map((x) => x.name).join(', ') || 'none'}.`;
      steps.push({ k: 'kb', t: 'Used skill: ' + k.name });
      const refs = (k.refs || []).map((r) => r.name);
      return k.body + (refs.length ? `\n\n[Reference files for this skill (open one with read_skill_file only if you need it): ${refs.join(', ')}]` : '')
        + ((k.tools || []).length ? `\n[This skill uses these tools: ${k.tools.join(', ')}. A tool you do not have is simply not available: say so instead of working around it.]` : '');
    } });
  if (skillList.some((k) => (k.refs || []).length)) out.push({ name: 'read_skill_file', description: 'Read one reference file of a skill (listed after use_skill). Only when the skill\'s own steps send you there.', schema: { type: 'object', properties: { skill: { type: 'string' }, file: { type: 'string' } }, required: ['skill', 'file'] },
    run: async (input) => {
      const k = findSkill(skillList, input.skill);
      if (!k) return `No skill named "${clip(input.skill, 60)}".`;
      const t = await readSkillFile(st, email, k, input.file);
      if (t == null) return `No reference file "${clip(input.file, 60)}" in ${k.name}. Files: ${(k.refs || []).map((r) => r.name).join(', ') || 'none'}.`;
      steps.push({ k: 'kb', t: 'Read ' + clip(input.file, 40) + ' from skill ' + k.name });
      return t;
    } });
  return out;
}
