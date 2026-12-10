// Tools: saving and loading skills (lib/skills.js). A skill says how; these tools only read and write skills.
import { clip } from './util.js';
import { saveSkill } from '../rules.js';
import { findSkill, readSkillFile } from '../skills.js';

export function skillTools(rt) {
  const { st, email, agent, steps, skillList } = rt;
  const out = [];
  out.push({ name: 'save_skill', description: 'Save a reusable skill: step-by-step instructions for a task you will repeat (how this owner wants follow-ups written, a monthly report recipe…). Updates the skill if the name exists.',
    schema: { type: 'object', properties: { name: { type: 'string' }, description: { type: 'string', description: 'One line: when to use it' }, instructions: { type: 'string', description: 'The steps, in markdown' } }, required: ['name', 'instructions'] },
    run: async (input) => {
      try { const k = await saveSkill(st, email, { name: input.name, description: input.description, body: input.instructions, aid: agent ? agent.id : null }); steps.push({ k: 'kb', t: 'Learned a skill: ' + k.name }); return `Skill "${k.name}" saved.`; }
      catch (e) { return 'Could not save the skill: ' + e.message; }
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
