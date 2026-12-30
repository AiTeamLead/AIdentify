// Chief's tool registry (TOOL-0). One place that knows every tool a run can use.
//
//   tool = { name, description, schema, risk, run?(input) }
//
// Tools do things (API calls, records, messages). Skills (lib/rules.js, skills/) say HOW to do a task. They stay separate:
// a skill may list the tools it needs, but it can never switch on a tool the account does not have.
//
// risk says what a tool can do to the outside world, so we can test the safety rule ("nothing leaves the business without
// approval") in one place:
//   read      only reads (records, the web, connected apps)
//   record    changes this account's own records or settings (memory, routines, skills, leads); nothing leaves the business
//   outbound  can send, post, book, publish or change another app. Must go through gate() / the approval queue.
//   control   steers the conversation (ask the user, connect an app, hand work to a teammate)
//   unclassified   a tool nobody classified yet; the registry test fails on it, so every new tool gets a risk
export const RISKS = ['read', 'record', 'outbound', 'control'];

export const RISK_OF = {
  search_my_data: 'read', read_connected_app: 'read', app_search_tools: 'read', app_trigger_types: 'read', app_list_triggers: 'read',
  app_run_tools: 'outbound', app_create_trigger: 'record', app_remove_trigger: 'record',
  save_knowledge: 'record', remember: 'record', forget: 'record', create_routine: 'record', list_routines: 'read', cancel_routine: 'record',
  propose_action: 'outbound', send_email: 'outbound', build_site: 'outbound',
  ask_user: 'control', app_connect: 'control', ask_agent: 'control',
  save_skill: 'record', use_skill: 'read',
  web_search: 'read', read_webpage: 'read', source_leads: 'record', lead_sourcing_add: 'record',
  browser_open: 'read', browser_read: 'read', browser_links: 'read', browser_scroll: 'read', find_social_posts: 'read',
  browser_click: 'outbound', browser_type: 'outbound', browser_press: 'outbound', browser_upload: 'outbound', browser_comment: 'outbound',
  inbox_list: 'read', inbox_thread: 'read', inbox_draft_reply: 'outbound',
  read_dashboard: 'read', list_approvals: 'read', front_desk: 'record', crm: 'record', social_calendar: 'record', follow_ups: 'record', review_requests: 'record', read_skill_file: 'read', run_skill: 'control',
  customer_activity: 'read', recent_activity: 'read', outreach_rows: 'read', outreach_status: 'read',
  save_lead: 'record', crm_import_contacts: 'record', outreach_start: 'outbound',
  publish_social_post: 'outbound', create_image: 'record',
  marketing_plan_save: 'record', marketing_plan_list: 'read', marketing_report: 'read', marketing_spend: 'record',
  // Composio's own tools through the owner's account: reading runs now, changing waits for approval inside the call
  COMPOSIO_SEARCH_TOOLS: 'read', COMPOSIO_MULTI_EXECUTE_TOOL: 'outbound', COMPOSIO_GET_TOOL_SCHEMAS: 'read',
  // per-agent factory tools (lib/factory.js)
  project_files: 'read', read_file: 'read', write_file: 'record', run_command: 'outbound', github_publish: 'outbound', gumroad_create_draft: 'outbound', gumroad_stats: 'read',
  list_schedules: 'read', set_schedule_paused: 'record', create_schedule: 'record', list_board_tasks: 'read', cancel_board_task: 'record',
  remote_browser: 'outbound', propose_reply: 'outbound', lead_feeds: 'read',
};

export function createRegistry() {
  const list = [];
  const byName = new Map();
  return {
    // Adds a tool. A tool that carries its own `risk` keeps it; otherwise RISK_OF decides; otherwise it is unclassified.
    add(t) {
      if (!t || !t.name) throw new Error('A tool needs a name.');
      if (byName.has(t.name)) return;                      // first registration wins (same as the old tool list)
      const risk = RISKS.includes(t.risk) ? t.risk : (RISK_OF[t.name] || 'unclassified');
      const tool = { ...t, risk };
      byName.set(t.name, tool); list.push(tool);
    },
    addAll(ts) { for (const t of ts) this.add(t); },
    has(name) { return byName.has(name); },
    find(name) { return byName.get(name) || null; },
    risk(name) { const t = byName.get(name); return t ? t.risk : null; },
    names() { return list.map((t) => t.name); },
    all() { return list.slice(); },
    // what the model is told: name, description, schema, in registration order
    tools() { return list.map((t) => ({ name: t.name, description: t.description, schema: t.schema })); },
    async run(name, input) { const t = byName.get(name); if (!t || !t.run) return 'Unknown tool.'; return t.run(input); },
  };
}
