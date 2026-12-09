// WhatsApp message templates (Meta). A business can start a conversation with someone who has not written in the last 24 hours only with a
// template that WhatsApp has approved. A campaign's message becomes one template: {{business_name}} turns into the variable {{1}}, the
// sender name is written into the text, and a STOP line is the footer. Meta reviews it (usually minutes, sometimes a day); the campaign
// waits for APPROVED and pauses with the reason on REJECTED. Templates are created in the owner's own WhatsApp Business account.
import { waCreds, graph, isMock } from './whatsapp-cloud.js';

const LANG = () => String(process.env.WA_TEMPLATE_LANG || 'en').trim() || 'en';
const clean = (v) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
const fail = (message, code) => { const e = new Error(message); e.bad = true; e.code = code; return e; };

// Meta template names: lowercase letters, digits, underscores. One name per campaign wording, so editing the text makes a new template.
export const templateName = (c) => ('aaas_' + String(c.id || '').toLowerCase().replace(/[^a-z0-9]/g, '') + '_' + String(c.tplHash || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6)).slice(0, 80);

// { text, vars, sample } from the campaign wording. vars is 1 when the message names the business, else 0.
export function buildTemplate(c, sender, sampleName = 'Acme Traders') {
  const from = clean(sender) || 'our team';
  let hasVar = false;
  let text = String(c.body || '').replace(/\r\n/g, '\n').replace(/\{\{\s*([A-Za-z0-9_]*)\s*\}\}/g, (_, k) => {
    const key = k.toLowerCase();
    if (key === 'business_name' || key === 'name') { hasVar = true; return '{{1}}'; } // {{name}} is {{business_name}} under its everyday name
    if (key === 'sender_name') return from;
    return '';
  }).trim();
  // Meta refuses a variable at the very start or end of the text, and the same variable twice in a row gains nothing
  if (hasVar && /^\{\{1\}\}/.test(text)) text = 'Hello ' + text;
  if (hasVar && /\{\{1\}\}$/.test(text)) text += ' team';
  text = (text + '\n\n— ' + from).slice(0, 1024);
  return { text, vars: hasVar ? 1 : 0, sample: clean(sampleName) };
}

// What to put in the {{1}} slot for one row: the business name, one line, short, never empty.
export const varFor = (row) => clean(row && row.name).slice(0, 60) || 'there';

function components(t) {
  const body = { type: 'BODY', text: t.text };
  if (t.vars) body.example = { body_text: [[t.sample || 'Acme Traders']] };
  return [body, { type: 'FOOTER', text: 'Reply STOP to opt out.' }];
}
const normStatus = (s) => String(s || '').toUpperCase();

// Create (or find) the template for this campaign. Returns { name, lang, status, reason, id }.
export async function ensureTemplate(creds, c, sender, sampleName) {
  const wa = waCreds(creds);
  if (!wa) throw fail('Connect WhatsApp first in Settings › Integrations.', 'not_connected');
  const name = templateName(c), lang = LANG(), t = buildTemplate(c, sender, sampleName);
  if (isMock(wa)) return { name, lang, status: 'APPROVED', reason: '', id: 'mock-tpl-' + name, vars: t.vars };
  if (!wa.waba_id) throw fail('Add your WhatsApp Business Account ID in Settings › Integrations so the message can be registered with WhatsApp.', 'no_waba');
  try {
    const j = await graph(wa, wa.waba_id + '/message_templates', { payload: { name, language: lang, category: 'MARKETING', components: components(t) } });
    return { name, lang, status: normStatus(j.status) || 'PENDING', reason: '', id: String(j.id || ''), vars: t.vars };
  } catch (e) {
    if (e && e.subcode === 2388023) { const s = await templateStatus(creds, { name, lang }); return { name, lang, status: s.status, reason: s.reason, id: '', vars: t.vars }; } // already registered under that name
    throw e;
  }
}

// Where Meta's review stands: { status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAUSED' | 'DISABLED' | 'UNKNOWN', reason }.
export async function templateStatus(creds, tpl) {
  const wa = waCreds(creds);
  if (!wa) throw fail('Connect WhatsApp first in Settings › Integrations.', 'not_connected');
  if (isMock(wa)) return { status: 'APPROVED', reason: '' };
  if (!wa.waba_id) return { status: 'UNKNOWN', reason: '' };
  const j = await graph(wa, wa.waba_id + '/message_templates?name=' + encodeURIComponent(tpl.name) + '&fields=name,status,rejected_reason,language', { method: 'GET' });
  const row = (j.data || []).find((x) => x.name === tpl.name && (!x.language || x.language === tpl.lang)) || (j.data || [])[0];
  if (!row) return { status: 'UNKNOWN', reason: '' };
  const reason = row.rejected_reason && row.rejected_reason !== 'NONE' ? String(row.rejected_reason).replace(/_/g, ' ').toLowerCase() : '';
  return { status: normStatus(row.status) || 'UNKNOWN', reason };
}
