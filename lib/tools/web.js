// Tools: search the public web, read a page, and find potential clients (lead sourcing).
// Moved from lib/orchestrator.js (TOOL-0): the text of every description, schema and handler is unchanged.
// `rt` is the run's shared state, built once in runAgent().
import { clip } from './util.js';
import { readPage, webSearch, webOn } from '../web.js';
export function webTools(rt) {
  const { st, email, agent, mode, steps, addSources } = rt;
  const runs = {
    web_search: async (input) => {
      let res = [];
      try { res = await webSearch(input.query, 6); } catch (e) { return 'Web search failed: ' + e.message; }
      steps.push({ k: 'web', t: 'Searched the web: ' + clip(input.query, 60) });
      return res.length ? addSources(res.map((x) => ({ agent: 'Web', kind: 'Web', title: x.title, at: null, text: x.text + '\nLink: ' + x.url, url: x.url }))) : 'No web results for that search.';
    },
    read_webpage: async (input) => {
      try {
        const pg = await readPage(input.url);
        steps.push({ k: 'web', t: 'Read ' + clip(new URL(String(input.url)).hostname, 60) });
        return addSources([{ agent: 'Web', kind: 'Web', title: pg.title, at: null, text: pg.text + '\nLink: ' + input.url, url: String(input.url) }]);
      } catch (e) { return 'Could not read that page: ' + e.message; }
    },
    source_leads: async (input) => {
      steps.push({ k: 'web', t: 'Looking for leads: ' + clip((input.what || '') + (input.where ? ' in ' + input.where : ''), 70) });
      const { chiefSearch } = await import('../leadsource.js');
      return chiefSearch({ st, email, input: input && typeof input === 'object' ? input : {} });
    },
    // LSR-2: "Send to CRM" in the chat. Files leads already found (never searches, never sends): numbers from the last search's list, or every new one.
    lead_sourcing_add: async (input) => {
      const { chiefAddToCrm } = await import('../leadsource.js');
      const r = await chiefAddToCrm({ st, email, input: input && typeof input === 'object' ? input : {} });
      steps.push({ k: 'record', t: 'Added leads to the CRM' });
      return r;
    }
  };
  const D = {
    web_search: { name: 'web_search', description: 'Search the public web for current information (news, prices, companies, people, products, how-tos). Returns titles, links and snippets.', schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    read_webpage: { name: 'read_webpage', description: 'Open a web page (a link from web_search or one the user gave) and read its text. This does not use the real browser.', schema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] } },
    source_leads: { name: 'source_leads', description: 'Find potential clients: businesses of one kind in one place, with their public business phone number and email read from their own websites. Saved in the Lead sourcing tab, where the user adds the ones they want to the CRM. It contacts nobody. At most 25 leads per search and a monthly limit per user; if a limit is reached, say so plainly.',
    schema: { type: 'object', properties: { what: { type: 'string', description: 'The kind of business, for example "dental clinics" or "interior designers"' }, where: { type: 'string', description: 'City or area, for example "Pune"' }, limit: { type: 'integer', description: 'How many leads: 5, 10, 15 or 25 (default 10)' } }, required: ['what'] } },
    lead_sourcing_add: { name: 'lead_sourcing_add', description: 'Add leads that source_leads already found to the CRM, when the user asks (for example "Send to CRM" or "add them"). numbers: the numbers from the last search\'s list; or all_new: true for every lead not added yet. It records them with consent unknown and sends nothing.',
    schema: { type: 'object', properties: { numbers: { type: 'array', items: { type: 'integer' }, description: 'Numbers from the last search list, for example [1, 3]' }, all_new: { type: 'boolean', description: 'true: every lead in the Lead sourcing tab not added yet' } } } }
  };
  const T = (n) => ({ ...D[n], run: runs[n] });
  const out = [];
  if (webOn()) out.push(T('web_search'), T('read_webpage'));
  // LSR-1: Chief and the Lead Sourcing agent only, and only in a chat the user started (a scheduled run must not spend the monthly lead limit)
  if (webOn() && mode === 'chat' && (!agent || agent.kind === 'leadsourcing')) out.push(T('source_leads'));
  if (mode === 'chat' && (!agent || agent.kind === 'leadsourcing')) out.push(T('lead_sourcing_add')); // LSR-2: no web needed, it files leads already found
  return out;
}
