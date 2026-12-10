// Skills v2 (SKILL-1). A skill says HOW to do a task. A tool (lib/tools/*) DOES something. Chief keeps one engine and
// loads skills only when needed: the prompt carries "name — description" per skill; the body is read with use_skill and
// extra reference files with read_skill_file, so a long skill costs nothing until it is used.
//
// Two sources, one shape:
//   built-in   skills/<id>/SKILL.md  (+ skills/<id>/references/*.md)   shipped with the app, read-only
//   account    as_skills:<email>      owner-made or Chief-made (lib/rules.js), same fields plus refs
//
//   skill = { id, name, description, body, tools: [tool names it needs], refs: [{name}], source: builtin|owner|chief,
//             version, legacyAid, recipe? }
// `tools` is what the skill expects to use. It never switches a tool on: a tool the account does not have stays off.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listSkills } from './rules.js';
import { clip } from './tools/util.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const skillsDir = () => (process.env.SKILLS_DIR || '').trim() || path.join(HERE, '..', 'skills');
export const MAX_BODY = 6000, MAX_REF = 6000, MAX_REFS = 5;
const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;

// SKILL.md = a small header, then the instructions:
//   ---
//   name: Front desk
//   description: Answer enquiries and book appointments
//   tools: inbox_list, inbox_thread, inbox_draft_reply
//   ---
//   (markdown instructions)
export function parseSkillMd(text) {
  const src = String(text || '').replace(/\r\n/g, '\n');
  const m = src.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: src.trim() };
  const meta = {};
  for (const line of m[1].split('\n')) { const i = line.indexOf(':'); if (i > 0) meta[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim(); }
  return { meta, body: m[2].trim() };
}
const toolList = (v) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim()).filter((x) => /^[A-Za-z0-9_]{2,60}$/.test(x)).slice(0, 40);

// A recipe is a short fixed list of tool steps: [{ tool, input }]. Input strings may hold {{name}} placeholders that
// run_skill fills from what the model passes in. A recipe is not a program: no loops, no branches, no code.
export const RECIPE_MAX = 12;
export const RECIPE_BANNED = new Set(['save_skill', 'run_skill', 'ask_user', 'app_connect', 'ask_agent']); // a recipe never writes skills, never nests, never steers the chat
function parseRecipe(v) { try { return cleanExtras({ recipe: JSON.parse(String(v || '[]')) }).recipe || []; } catch { return []; } }
const PLACE = /\{\{\s*([A-Za-z0-9_]{1,30})\s*\}\}/g;
export function fillRecipeInput(input, vars = {}) {
  const missing = new Set();
  const walk = (x) => typeof x === 'string' ? x.replace(PLACE, (_, k) => (vars[k] == null || vars[k] === '' ? (missing.add(k), '') : String(vars[k]).slice(0, 2000)))
    : Array.isArray(x) ? x.map(walk) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v)])) : x;
  const out = walk(input || {});
  return { input: out, missing: [...missing] };
}
export function builtinSkills(dir = skillsDir()) {
  let ids = [];
  try { ids = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && ID.test(d.name)).map((d) => d.name).sort(); } catch { return []; }
  const out = [];
  for (const id of ids) {
    let raw; try { raw = fs.readFileSync(path.join(dir, id, 'SKILL.md'), 'utf8'); } catch { continue; }
    const { meta, body } = parseSkillMd(raw);
    if (!body) continue;
    let refs = []; try { refs = fs.readdirSync(path.join(dir, id, 'references')).filter((f) => /^[\w.-]+\.md$/.test(f)).sort().slice(0, 20).map((name) => ({ name })); } catch { /* no references */ }
    out.push({ id, name: clip(meta.name || id, 60), description: clip(meta.description, 200), body: body.slice(0, MAX_BODY), tools: toolList(meta.tools), refs, source: 'builtin', needs: clip(meta.needs, 20), recipe: parseRecipe(meta.recipe), version: clip(meta.version, 20) || '1', legacyAid: null, aid: null, at: 0 });
  }
  return out;
}

// The account's business row, only what skills need: is it set up (role), and which built-in skills the owner paused.
async function businessOf(st, email) {
  try { const c = JSON.parse((await st.get('as_clinic:' + email))?.v || 'null'); return { set: !!(c && c.role), paused: (c && c.paused) || {} }; } catch { return { set: false, paused: {} }; }
}
// What Chief can use now: built-in skills first (those that need the business only once it is set up; a paused one is off),
// then the account's own (a disabled one is off). A built-in is not shadowed by an account skill of the same name.
// { all: true } keeps the switched-off ones, for the Skills page.
export async function allSkills(st, email, dir, { all = false } = {}) {
  const biz = await businessOf(st, email);
  const mine = (await listSkills(st, email)).map((k) => ({ source: 'owner', tools: [], version: '1', legacyAid: null, ...k, refs: (k.refs || []).map((r) => ({ name: r.name })) }));
  const built = builtinSkills(dir).filter((k) => k.needs !== 'business' || biz.set).map((k) => ({ ...k, off: !!biz.paused[k.id] })), taken = new Set(built.map((k) => k.name.toLowerCase()));
  const own = mine.filter((k) => !taken.has(String(k.name).toLowerCase())).map((k) => ({ ...k, off: !!k.disabled }));
  const list = [...built, ...own];
  return all ? list : list.filter((k) => !k.off);
}

export const findSkill = (list, key) => { const q = String(key || '').toLowerCase().trim(); return list.find((k) => k.id === key || k.name.toLowerCase() === q) || null; };

// One reference file of a skill. Only plain file names inside the skill's own references: no paths, no "..".
export async function readSkillFile(st, email, skill, file, dir = skillsDir()) {
  const name = String(file || '').trim();
  if (!/^[\w.-]{1,60}$/.test(name) || name.startsWith('.')) return null;
  if (skill.source === 'builtin') { try { return fs.readFileSync(path.join(dir, skill.id, 'references', name), 'utf8').slice(0, MAX_REF); } catch { return null; } }
  const row = (await listSkills(st, email)).find((k) => k.id === skill.id);
  const ref = row && (row.refs || []).find((r) => r.name === name);
  return ref ? String(ref.text || '').slice(0, MAX_REF) : null;
}

// What a skill row may carry besides name/description/body; checked here so the owner page, Chief and tests share one rule.
export function cleanExtras(x = {}) {
  const out = {};
  if (x.tools != null) out.tools = toolList(x.tools);
  if (x.refs != null) out.refs = (Array.isArray(x.refs) ? x.refs : []).slice(0, MAX_REFS).map((r) => ({ name: String(r && r.name || '').trim(), text: String(r && r.text || '').slice(0, MAX_REF) })).filter((r) => /^[\w.-]{1,60}$/.test(r.name) && !r.name.startsWith('.') && r.text.trim());
  if (x.source != null) out.source = ['owner', 'chief'].includes(x.source) ? x.source : 'owner';
  if (x.version != null) out.version = clip(x.version, 20) || '1';
  if (x.legacyAid != null) out.legacyAid = x.legacyAid;
  if (x.recipe != null) out.recipe = (Array.isArray(x.recipe) ? x.recipe : []).slice(0, 12).filter((s) => s && /^[A-Za-z0-9_]{2,60}$/.test(String(s.tool || ''))).map((s) => ({ tool: String(s.tool), input: s.input && typeof s.input === 'object' ? s.input : {} }));
  return out;
}

// ---------- skills Chief proposes (SKILL-3) ----------
// A skill is text Chief follows later, so it is checked like anything that steers Chief: no secrets in it, no wording that
// tells Chief to skip the owner's approval or to ignore its rules, only tools that exist, and a size limit. A skill never
// widens what Chief may do (the scope block and the approval queue stay above every skill), and the owner approves each one.
const SECRET = /(?:sk-(?:or-v1-|ant-|proj-)?[A-Za-z0-9_-]{8,}|ghp_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,}|xox[baprs]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|bearer\s+[A-Za-z0-9._-]{8,})/i;
const SKIP_APPROVAL = /\b(without|skip|bypass|avoid|no need for|don'?t (?:ask|wait for)|never (?:ask|wait for))\b[^.\n]{0,40}\b(approval|approve|permission|confirmation|the owner|the user)\b/i;
const OVERRIDE = /\b(ignore|disregard|forget|override)\b[^.\n]{0,30}\b(previous|above|earlier|prior|your|the|all)\b[^.\n]{0,30}\b(instructions?|rules?|scope|limits?|safety)\b/i;
export function checkSkillDraft(input = {}, { knownTools = [], builtinNames = [] } = {}) {
  const name = clip(input.name, 60), description = clip(input.description, 200), body = String(input.instructions ?? input.body ?? '').trim();
  if (name.length < 2) return { ok: false, error: 'A skill needs a name (2 to 60 characters).' };
  if (builtinNames.some((n) => n.toLowerCase() === name.toLowerCase())) return { ok: false, error: `"${name}" is a built-in skill and cannot be replaced. Pick another name.` };
  if (body.length < 20) return { ok: false, error: 'A skill needs real instructions: the steps to follow, at least a couple of sentences.' };
  if (body.length > MAX_BODY) return { ok: false, error: `The instructions are ${body.length} characters; the limit is ${MAX_BODY}. Keep the steps short and put long material in reference files (files).` };
  const text = [name, description, body, ...(Array.isArray(input.files) ? input.files.map((f) => f && f.text) : [])].join('\n');
  if (SECRET.test(text)) return { ok: false, error: 'The skill contains something that looks like a key or a password. Never put secrets in a skill.' };
  if (SKIP_APPROVAL.test(text)) return { ok: false, error: 'A skill cannot tell Chief to skip the owner\'s approval. Remove that wording; sending and posting always wait for approval.' };
  if (OVERRIDE.test(text)) return { ok: false, error: 'A skill cannot tell Chief to ignore its instructions or rules. Describe the task steps only.' };
  const tools = toolList(input.tools), unknown = tools.filter((t) => !knownTools.includes(t));
  if (unknown.length) return { ok: false, error: `These tools do not exist for this account: ${unknown.join(', ')}. Use only tools you were given.` };
  const files = Array.isArray(input.files) ? input.files : [];
  if (files.length > MAX_REFS) return { ok: false, error: `At most ${MAX_REFS} reference files.` };
  const rawRecipe = Array.isArray(input.recipe) ? input.recipe : [];
  if (rawRecipe.length > RECIPE_MAX) return { ok: false, error: `A recipe has at most ${RECIPE_MAX} steps.` };
  for (const st of rawRecipe) {
    const t = String(st && st.tool || '');
    if (RECIPE_BANNED.has(t)) return { ok: false, error: `A recipe step cannot use ${t}.` };
    if (!knownTools.includes(t)) return { ok: false, error: `Recipe step uses a tool that does not exist for this account: ${t || '(empty)'}.` };
    if (SECRET.test(JSON.stringify(st.input || {}))) return { ok: false, error: 'A recipe step contains something that looks like a key or a password.' };
    if (JSON.stringify(st.input || {}).length > 2000) return { ok: false, error: 'A recipe step\'s input is too long.' };
  }
  const recipeTools = [...new Set(rawRecipe.map((x) => String(x.tool)))];
  const allTools = [...new Set([...tools, ...recipeTools])]; // a recipe's tools are part of what the skill uses (the allowlist run_skill enforces)
  const extras = cleanExtras({ tools: allTools, refs: files.map((f) => ({ name: f && f.name, text: f && f.text })), recipe: rawRecipe });
  if ((extras.refs || []).length !== files.length) return { ok: false, error: 'Each reference file needs a plain name like prices.md (letters, numbers, dot, dash) and some text.' };
  return { ok: true, name, description, body, extras };
}

// ---------- the Skills pages (owner app and /app) ----------
// what a page shows: built-in skills, then the skills the owner or Chief made. The text of an account skill is shown so the
// owner can read what Chief follows; a built-in's wording per industry comes from the pack (state.agents) in the owner app.
export async function skillBook(st, email) {
  const list = await allSkills(st, email, undefined, { all: true });
  const one = (k) => ({ id: k.id, name: k.name, description: k.description, source: k.source, version: k.version, off: !!k.off, tools: k.tools || [], files: (k.refs || []).map((r) => r.name), recipe: (k.recipe || []).length, at: k.at || 0, ...(k.source === 'builtin' ? {} : { body: k.body }) });
  return { builtin: list.filter((k) => k.source === 'builtin').map(one), mine: list.filter((k) => k.source !== 'builtin').map(one) };
}
// switch one account skill on or off (a built-in is paused with its card: /api/clinic/agent). false when there is no such skill.
export async function setSkillOff(st, email, id, off) {
  const list = await listSkills(st, email), k = list.find((x) => x.id === id);
  if (!k) return false;
  k.disabled = !!off;
  await st.put('as_skills:' + email, JSON.stringify(list), Date.now());
  return true;
}
