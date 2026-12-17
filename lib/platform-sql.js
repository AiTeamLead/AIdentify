// PLT-1: the database side of the Platform Super Admin. Owner-only migrations (run by db.js init / npm run db:setup) create
//   aaas_platform_admins  who may use /api/platform (separate from tenant roles; the app login has no rights on it)
//   aaas_admin_audit      append-only: UPDATE, DELETE and TRUNCATE raise for every login (the table owner could still drop the
//                         triggers; a hash chain would make that visible: shortcut, add it with the first mutating action)
// and SECURITY DEFINER functions plat_*: the ONLY way the separate login aaas_platform reads across tenants. Each one checks the
// actor against aaas_platform_admins, sets system scope for its own statements only, and puts it back before it returns.
// The app login (aaas_app) and PUBLIC get no EXECUTE, so a bug on a tenant route cannot call them.

export const PLAT_SIGS = {
  plat_login_info: 'text',
  plat_me: 'text',
  plat_audit_add: 'text,text,text,text,text,jsonb,jsonb,text,text',
  plat_list_tenants: 'text,text,int,int',
  plat_tenant_detail: 'text,text,text,text',
  plat_audit_read: 'text,int,bigint,text,text,text',
  plat_credit_post: 'text,text,text,text,numeric,text,text,text,text',
  plat_credit_ledger: 'text,text,int,bigint',
  plat_set_suspended: 'text,text,text,text,boolean,text,text',
  plat_set_plan: 'text,text,text,text,text,text,text,text',
  plat_tenant_create: 'text,text,text,text,text,text,text,text,text,text',
  plat_user_add: 'text,text,text,text,text,text,text,int,text,text',
  plat_user_remove: 'text,text,text,text,text,text',
};

export function platformMigrations(S, QS, QSN) {
  const def = (name, args, body) => `create or replace function ${QS}${name}(${args}) returns jsonb language plpgsql security definer set search_path = ${QSN}, pg_temp as $f$ ${body} $f$`;
  const sys = `perform set_config('app.scope', 'system', true);`, back = `perform set_config('app.scope', '', true);`;
  // the account fields a platform admin may see: never the password hash, AI keys or preferences
  const pick = (em, u) => `jsonb_build_object('email', ${em}, 'name', ${u}->>'name', 'role', coalesce(${u}->>'role', 'customer'), 'kind', coalesce(${u}->>'kind', ''), 'agency', coalesce(${u}->>'agency', ''), 'agencyRole', coalesce(${u}->>'agencyRole', ''), 'suspended', coalesce(${u}->>'suspended', '') not in ('', 'false', '0', 'null'), 'joined', ${u}->'joined', 'last', ${u}->'last', 'plan', ${u}->>'plan')`;
  const users = `select coalesce(${QS}aaas_jsonb(v), '{}'::jsonb) into us from ${QS}agentsphere_kv where k = 'as_users';`;
  return [
    [26, `create table if not exists ${S}aaas_platform_admins (email text primary key, name text not null default '', hash text not null, active boolean not null default true, created_at timestamptz not null default now(), created_by text not null default '')`],
    [27, `create table if not exists ${S}aaas_admin_audit (id bigserial primary key, ts timestamptz not null default now(), actor text not null, actor_ip text not null default '', action text not null, tenant_email text not null default '', target_email text not null default '', before jsonb, after jsonb, reason text not null default '', request_id text not null default '')`],
    [28, `revoke all on ${S}aaas_platform_admins, ${S}aaas_admin_audit from public`],
    [29, `create or replace function ${QS}aaas_audit_guard() returns trigger language plpgsql as $f$ begin raise exception 'aaas_admin_audit is append-only' using errcode = '42501'; end $f$`],
    [30, `drop trigger if exists aaas_audit_no_change on ${S}aaas_admin_audit`],
    [31, `create trigger aaas_audit_no_change before update or delete on ${S}aaas_admin_audit for each row execute function ${QS}aaas_audit_guard()`],
    [32, `drop trigger if exists aaas_audit_no_truncate on ${S}aaas_admin_audit`],
    [33, `create trigger aaas_audit_no_truncate before truncate on ${S}aaas_admin_audit for each statement execute function ${QS}aaas_audit_guard()`],
    // internal: the actor must be an active platform admin (42501 = permission denied, mapped to 403)
    [34, `create or replace function ${QS}aaas_plat_actor(e text) returns text language plpgsql security definer set search_path = ${QSN}, pg_temp as $f$
      declare a text := lower(btrim(coalesce(e, '')));
      begin
        if a = '' or not exists (select 1 from ${QS}aaas_platform_admins where email = a and active) then raise exception 'platform: not a platform admin' using errcode = '42501'; end if;
        return a;
      end $f$`],
    [35, def('plat_login_info', 'p_email text', `begin return (select jsonb_build_object('email', email, 'name', name, 'hash', hash) from ${QS}aaas_platform_admins where email = lower(btrim(coalesce(p_email, ''))) and active); end;`)],
    [36, def('plat_me', 'p_actor text', `declare a text := ${QS}aaas_plat_actor(p_actor); begin return (select jsonb_build_object('email', email, 'name', name) from ${QS}aaas_platform_admins where email = a); end;`)],
    [37, def('plat_audit_add', 'p_actor text, p_ip text, p_action text, p_tenant text, p_target text, p_before jsonb, p_after jsonb, p_reason text, p_req text',
      `declare a text := ${QS}aaas_plat_actor(p_actor); n bigint;
       begin
         insert into ${QS}aaas_admin_audit (actor, actor_ip, action, tenant_email, target_email, before, after, reason, request_id)
           values (a, left(coalesce(p_ip, ''), 80), left(coalesce(p_action, ''), 80), lower(left(coalesce(p_tenant, ''), 200)), lower(left(coalesce(p_target, ''), 200)), p_before, p_after, left(coalesce(p_reason, ''), 500), left(coalesce(p_req, ''), 80)) returning id into n;
         return to_jsonb(n);
       end;`)],
    [38, def('plat_list_tenants', 'p_actor text, p_q text, p_lim int, p_off int',
      `declare a text := ${QS}aaas_plat_actor(p_actor); us jsonb; res jsonb; needle text := lower(btrim(coalesce(p_q, ''))); l int := least(greatest(coalesce(p_lim, 50), 1), 200); o int := greatest(coalesce(p_off, 0), 0);
       begin
         ${sys} ${users}
         with u as (select e.key as email, e.value as v, case when e.value->>'joined' ~ '^[0-9]+$' then (e.value->>'joined')::numeric end as j from jsonb_each(us) e
                      where jsonb_typeof(e.value) = 'object' and coalesce(e.value->>'role', 'customer') = 'customer' and coalesce(e.value->>'kind', '') <> 'staff'),
              f as (select * from u where needle = '' or position(needle in lower(email)) > 0 or position(needle in lower(coalesce(v->>'name', ''))) > 0),
              page as (select * from f order by j desc nulls last, email limit l offset o)
         select jsonb_build_object('total', (select count(*) from f), 'rows', coalesce((select jsonb_agg(${pick('email', 'v')} || jsonb_build_object('wallet_plan', (select ${QS}aaas_jsonb(w.v)->>'plan' from ${QS}agentsphere_kv w where w.k = 'as_credits:' || email)) order by j desc nulls last, email) from page), '[]'::jsonb)) into res;
         ${back} return res;
       end;`)],
    [39, def('plat_tenant_detail', 'p_actor text, p_ip text, p_tenant text, p_req text',
      `declare a text := ${QS}aaas_plat_actor(p_actor); t text := lower(btrim(coalesce(p_tenant, ''))); us jsonb; me jsonb; w jsonb; res jsonb;
       begin
         if t = '' then raise exception 'platform: a tenant email is required' using errcode = '22023'; end if;
         ${sys} ${users}
         me := us->t;
         if me is null or jsonb_typeof(me) <> 'object' then raise exception 'platform: no such account' using errcode = 'P0002'; end if;
         select ${QS}aaas_jsonb(v) into w from ${QS}agentsphere_kv where k = 'as_credits:' || t;
         res := jsonb_build_object('account', ${pick('t', 'me')},
           'members', coalesce((select jsonb_agg(${pick('e.key', 'e.value')} order by e.key) from jsonb_each(us) e where e.key <> t and jsonb_typeof(e.value) = 'object' and lower(coalesce(e.value->>'agency', '')) = t), '[]'::jsonb),
           'wallet', case when w is null then null else jsonb_build_object('plan', w->>'plan', 'month', w->>'month', 'used', w->'used', 'extra', w->'extra', 'trial', w->'trial', 'totals', w->'totals', 'tokens', w->'tokens') end);
         ${back}
         insert into ${QS}aaas_admin_audit (actor, actor_ip, action, tenant_email, request_id) values (a, left(coalesce(p_ip, ''), 80), 'tenant_view', t, left(coalesce(p_req, ''), 80));
         return res;
       end;`)],
    [40, def('plat_audit_read', 'p_actor text, p_lim int, p_before bigint, p_f_actor text, p_f_tenant text, p_f_action text',
      `declare a text := ${QS}aaas_plat_actor(p_actor);
       begin
         return (select coalesce(jsonb_agg(to_jsonb(r) order by r.id desc), '[]'::jsonb) from (
           select id, ts, actor, actor_ip, action, tenant_email, target_email, before, after, reason, request_id from ${QS}aaas_admin_audit
           where (p_before is null or id < p_before) and (coalesce(p_f_actor, '') = '' or actor = lower(p_f_actor)) and (coalesce(p_f_tenant, '') = '' or tenant_email = lower(p_f_tenant)) and (coalesce(p_f_action, '') = '' or action = p_f_action)
           order by id desc limit least(greatest(coalesce(p_lim, 50), 1), 200)) r);
       end;`)],
    // no PUBLIC EXECUTE on any of them; the platform login gets its rights from applyPlatformGrants (it may not exist yet).
    // Version numbers are pinned: an applied step is never renumbered, so a function added later gets its own revoke step below.
    ...PLT1_FUNCTIONS.map((n, i) => [41 + i, `revoke all on function ${QS}${n}(${PLAT_SIGS[n]}) from public`]),
    [47, `revoke all on function ${QS}aaas_plat_actor(text) from public`],
    ...creditMigrations(S, QS, QSN),
  ];
}

// PLT-3: the credit ledger and the platform admin's credit actions (48+)
const PLT1_FUNCTIONS = ['plat_login_info', 'plat_me', 'plat_audit_add', 'plat_list_tenants', 'plat_tenant_detail', 'plat_audit_read'];
function creditMigrations(S, QS, QSN) {
  const def = (name, args, body) => `create or replace function ${QS}${name}(${args}) returns jsonb language plpgsql security definer set search_path = ${QSN}, pg_temp as $f$ ${body} $f$`;
  const kv = `${QS}agentsphere_kv`, ms = `(extract(epoch from clock_timestamp()) * 1000)::bigint`;
  return [
    // The ledger is a journal of every credit change a platform admin makes. The wallet row (as_credits:<email>) stays the live
    // balance the AI calls check: shortcut, per-call usage is not in the ledger yet and the balance is not derived from it.
    [48, `create table if not exists ${S}aaas_credit_ledger (id bigserial primary key, ts timestamptz not null default now(), tenant_email text not null,
      kind text not null check (kind in ('grant', 'adjust', 'reset', 'allocation')), delta numeric not null default 0, period text not null default '', idempotency_key text,
      actor text not null, reason text not null, request_id text not null default '', before_state jsonb, after_state jsonb)`],
    [49, `create unique index if not exists aaas_credit_ledger_key on ${S}aaas_credit_ledger (tenant_email, idempotency_key) where idempotency_key is not null`],
    [50, `create index if not exists aaas_credit_ledger_tenant on ${S}aaas_credit_ledger (tenant_email, id desc)`],
    [51, `revoke all on ${S}aaas_credit_ledger from public`],
    [52, `drop trigger if exists aaas_ledger_no_change on ${S}aaas_credit_ledger`],
    [53, `create trigger aaas_ledger_no_change before update or delete on ${S}aaas_credit_ledger for each row execute function ${QS}aaas_audit_guard()`],
    [54, `drop trigger if exists aaas_ledger_no_truncate on ${S}aaas_credit_ledger`],
    [55, `create trigger aaas_ledger_no_truncate before truncate on ${S}aaas_credit_ledger for each statement execute function ${QS}aaas_audit_guard()`],
    // One transaction: lock the account's credits, change the wallet row, append the ledger line and the admin audit line.
    // p_kind: grant (+extra credits), adjust (+/- extra credits, never below 0), reset (this month's used credits back to 0),
    // allocation (this account's monthly allowance; p_amount null = back to the plan's). Same key twice = the first result, no second change.
    [56, def('plat_credit_post', 'p_actor text, p_ip text, p_tenant text, p_kind text, p_amount numeric, p_period text, p_reason text, p_key text, p_req text',
      `declare a text := ${QS}aaas_plat_actor(p_actor); t text := lower(btrim(coalesce(p_tenant, ''))); ikey text := nullif(btrim(coalesce(p_key, '')), ''); why text := btrim(coalesce(p_reason, ''));
         w jsonb; b jsonb; x numeric := 0; ex jsonb; applied numeric := 0; ent jsonb;
       begin
         if p_kind not in ('grant', 'adjust', 'reset', 'allocation') then raise exception 'platform: unknown credit action' using errcode = '22023'; end if;
         if length(why) < 3 or ikey is null or coalesce(p_period, '') !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'platform: a reason, a request key and the billing period are required' using errcode = '22023'; end if;
         if p_kind = 'grant' and (p_amount is null or p_amount < 1 or p_amount > 1000000 or p_amount <> trunc(p_amount)) then raise exception 'platform: grant a whole number of credits, 1 to 1,000,000' using errcode = '22023'; end if;
         if p_kind = 'adjust' and (p_amount is null or p_amount = 0 or abs(p_amount) > 1000000 or p_amount <> trunc(p_amount)) then raise exception 'platform: adjust by a whole number of credits, not 0, up to 1,000,000' using errcode = '22023'; end if;
         if p_kind = 'allocation' and p_amount is not null and (p_amount < 0 or p_amount > 10000000 or p_amount <> trunc(p_amount)) then raise exception 'platform: the allowance is a whole number of credits' using errcode = '22023'; end if;
         ${sys()} perform pg_advisory_xact_lock(hashtext('credits:' || t));
         if not exists (select 1 from ${kv} where k = 'as_users' and ${QS}aaas_jsonb(v) ? t) then raise exception 'platform: no such account' using errcode = 'P0002'; end if;
         select to_jsonb(l) into ex from ${QS}aaas_credit_ledger l where l.tenant_email = t and l.idempotency_key = ikey;
         if ex is not null then ${back()} return jsonb_build_object('replayed', true, 'entry', ex); end if;
         select ${QS}aaas_jsonb(v) into w from ${kv} where k = 'as_credits:' || t for update;
         -- an account that never used credits has no wallet row yet: start the same wallet the app starts (the app tops the trial up on its first read)
         if w is null then w := jsonb_build_object('v', 1, 'plan', 'free', 'trial', jsonb_build_object('granted', 0, 'used', 0), 'month', p_period, 'used', 0, 'extra', 0,
           'tokens', jsonb_build_object('in', 0, 'out', 0, 'calls', 0), 'totals', jsonb_build_object('credits', 0, 'calls', 0), 'grants', '[]'::jsonb); end if;
         b := jsonb_build_object('extra', coalesce((w->>'extra')::numeric, 0), 'used', case when w->>'month' = p_period then coalesce((w->>'used')::numeric, 0) else 0 end, 'allowance', w->'allowance');
         if p_kind = 'grant' then x := p_amount; w := jsonb_set(w, '{extra}', to_jsonb((b->>'extra')::numeric + x)); applied := x;
         elsif p_kind = 'adjust' then x := greatest(-(b->>'extra')::numeric, p_amount); w := jsonb_set(w, '{extra}', to_jsonb((b->>'extra')::numeric + x)); applied := x;
         elsif p_kind = 'reset' then applied := (b->>'used')::numeric; w := jsonb_set(jsonb_set(jsonb_set(w, '{month}', to_jsonb(p_period)), '{used}', '0'::jsonb), '{tokens}', jsonb_build_object('in', 0, 'out', 0, 'calls', 0));
         else w := case when p_amount is null then w - 'allowance' else jsonb_set(w, '{allowance}', to_jsonb(p_amount)) end; end if;
         ent := jsonb_build_object('extra', coalesce((w->>'extra')::numeric, 0), 'used', case when w->>'month' = p_period then coalesce((w->>'used')::numeric, 0) else 0 end, 'allowance', w->'allowance');
         insert into ${kv} (k, v, at, tenant_id, ver) values ('as_credits:' || t, w::text, ${ms}, ${QS}aaas_tenant_id(t), 1)
           on conflict (k) do update set v = excluded.v, at = excluded.at, ver = ${kv}.ver + 1, updated_at = now();
         insert into ${QS}aaas_credit_ledger (tenant_email, kind, delta, period, idempotency_key, actor, reason, request_id, before_state, after_state)
           values (t, p_kind, applied, p_period, ikey, a, left(why, 500), left(coalesce(p_req, ''), 80), b, ent) returning to_jsonb(aaas_credit_ledger.*) into ex;
         insert into ${QS}aaas_admin_audit (actor, actor_ip, action, tenant_email, before, after, reason, request_id)
           values (a, left(coalesce(p_ip, ''), 80), 'credits_' || p_kind, t, b, ent, left(why, 500), left(coalesce(p_req, ''), 80));
         ${back()} return jsonb_build_object('replayed', false, 'entry', ex);
       end;`)],
    [57, def('plat_credit_ledger', 'p_actor text, p_tenant text, p_lim int, p_before bigint',
      `declare a text := ${QS}aaas_plat_actor(p_actor); t text := lower(btrim(coalesce(p_tenant, ''))); w jsonb; rows jsonb;
       begin
         ${sys()} select ${QS}aaas_jsonb(v) into w from ${kv} where k = 'as_credits:' || t;
         ${back()}
         select coalesce(jsonb_agg(to_jsonb(r) order by r.id desc), '[]'::jsonb) into rows from (select id, ts, kind, delta, period, actor, reason, request_id, before_state, after_state
           from ${QS}aaas_credit_ledger where tenant_email = t and (p_before is null or id < p_before) order by id desc limit least(greatest(coalesce(p_lim, 50), 1), 200)) r;
         return jsonb_build_object('wallet', case when w is null then null else jsonb_build_object('plan', w->>'plan', 'month', w->>'month', 'used', w->'used', 'extra', w->'extra', 'allowance', w->'allowance', 'trial', w->'trial', 'totals', w->'totals', 'tokens', w->'tokens') end, 'rows', rows);
       end;`)],
    [58, `revoke all on function ${QS}plat_credit_post(${PLAT_SIGS.plat_credit_post}) from public`],
    [59, `revoke all on function ${QS}plat_credit_ledger(${PLAT_SIGS.plat_credit_ledger}) from public`],
    // PLT-4: suspend / reactivate a whole workspace (the owner, staff and clients) or one login. It sets the same per-user "suspended" flag the three
    // sign-in gates already check, so it takes effect on the next request. suspendedBy marks the platform's own suspensions: reactivating never lifts one
    // an owner set. Platform admin and pricing logins are never touched. p_target '' = everyone in the workspace.
    [60, def('plat_set_suspended', 'p_actor text, p_ip text, p_tenant text, p_target text, p_on boolean, p_reason text, p_req text',
      `declare a text := ${QS}aaas_plat_actor(p_actor); t text := lower(btrim(coalesce(p_tenant, ''))); g text := lower(btrim(coalesce(p_target, ''))); why text := btrim(coalesce(p_reason, ''));
         u jsonb; nu jsonb; hit text[]; chg text[];
       begin
         if length(why) < 3 or p_on is null then raise exception 'platform: a reason is required' using errcode = '22023'; end if;
         ${sys()} perform pg_advisory_xact_lock(hashtext('users'));
         select ${QS}aaas_jsonb(v) into u from ${kv} where k = 'as_users' for update;
         select coalesce(array_agg(e.key), '{}') into hit from jsonb_each(coalesce(u, '{}'::jsonb)) e
           where (e.key = t or e.value->>'agency' = t) and (g = '' or e.key = g) and coalesce(e.value->>'role', 'customer') = 'customer';
         if cardinality(hit) = 0 then raise exception 'platform: no such account' using errcode = 'P0002'; end if;
         select coalesce(array_agg(e.key), '{}') into chg from jsonb_each(u) e where e.key = any(hit)
           and (case when p_on then coalesce(e.value->>'suspended', '') in ('', 'false', '0', 'null') else e.value->>'suspendedBy' = 'platform' end);
         select jsonb_object_agg(e.key, case when e.key = any(chg) then
             (case when p_on then e.value || jsonb_build_object('suspended', true, 'suspendedBy', 'platform') else (e.value - 'suspendedBy') || jsonb_build_object('suspended', false) end)
           else e.value end) into nu from jsonb_each(u) e;
         if cardinality(chg) > 0 then
           update ${kv} set v = nu::text, at = ${ms}, ver = ver + 1, updated_at = now() where k = 'as_users';
         end if;
         insert into ${QS}aaas_admin_audit (actor, actor_ip, action, tenant_email, target_email, before, after, reason, request_id)
           values (a, left(coalesce(p_ip, ''), 80), case when g = '' then (case when p_on then 'tenant_suspend' else 'tenant_reactivate' end) else (case when p_on then 'user_deactivate' else 'user_reactivate' end) end,
             t, g, jsonb_build_object('suspended', not p_on), jsonb_build_object('suspended', p_on, 'users', to_jsonb(chg)), left(why, 500), left(coalesce(p_req, ''), 80));
         ${back()} return jsonb_build_object('changed', to_jsonb(chg), 'unchanged', cardinality(hit) - cardinality(chg));
       end;`)],
    [61, `revoke all on function ${QS}plat_set_suspended(${PLAT_SIGS.plat_set_suspended}) from public`],
    // PLT-2.1: assign a plan. The plan lives only in the credit wallet, so this changes the wallet's plan and writes a ledger line (kind 'plan') and an audit
    // line in one transaction. The plan id is validated against lib/pricing.js by the route; here it only has to be a plain lowercase word. Same request key twice = no second change.
    [62, `alter table ${S}aaas_credit_ledger drop constraint if exists aaas_credit_ledger_kind_check, add constraint aaas_credit_ledger_kind_check check (kind in ('grant', 'adjust', 'reset', 'allocation', 'plan'))`],
    [63, def('plat_set_plan', 'p_actor text, p_ip text, p_tenant text, p_plan text, p_period text, p_reason text, p_key text, p_req text',
      `declare a text := ${QS}aaas_plat_actor(p_actor); t text := lower(btrim(coalesce(p_tenant, ''))); ikey text := nullif(btrim(coalesce(p_key, '')), ''); why text := btrim(coalesce(p_reason, ''));
         pl text := lower(btrim(coalesce(p_plan, ''))); w jsonb; b jsonb; ex jsonb; ent jsonb;
       begin
         if pl !~ '^[a-z]{2,20}$' then raise exception 'platform: pick a plan' using errcode = '22023'; end if;
         if length(why) < 3 or ikey is null or coalesce(p_period, '') !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'platform: a reason, a request key and the billing period are required' using errcode = '22023'; end if;
         ${sys()} perform pg_advisory_xact_lock(hashtext('credits:' || t));
         if not exists (select 1 from ${kv} where k = 'as_users' and ${QS}aaas_jsonb(v) ? t) then raise exception 'platform: no such account' using errcode = 'P0002'; end if;
         select to_jsonb(l) into ex from ${QS}aaas_credit_ledger l where l.tenant_email = t and l.idempotency_key = ikey;
         if ex is not null then ${back()} return jsonb_build_object('replayed', true, 'entry', ex); end if;
         select ${QS}aaas_jsonb(v) into w from ${kv} where k = 'as_credits:' || t for update;
         if w is null then w := jsonb_build_object('v', 1, 'plan', 'free', 'trial', jsonb_build_object('granted', 0, 'used', 0), 'month', p_period, 'used', 0, 'extra', 0,
           'tokens', jsonb_build_object('in', 0, 'out', 0, 'calls', 0), 'totals', jsonb_build_object('credits', 0, 'calls', 0), 'grants', '[]'::jsonb); end if;
         b := jsonb_build_object('plan', coalesce(w->>'plan', 'free'));
         w := jsonb_set(w, '{plan}', to_jsonb(pl)); ent := jsonb_build_object('plan', pl);
         insert into ${kv} (k, v, at, tenant_id, ver) values ('as_credits:' || t, w::text, ${ms}, ${QS}aaas_tenant_id(t), 1)
           on conflict (k) do update set v = excluded.v, at = excluded.at, ver = ${kv}.ver + 1, updated_at = now();
         insert into ${QS}aaas_credit_ledger (tenant_email, kind, delta, period, idempotency_key, actor, reason, request_id, before_state, after_state)
           values (t, 'plan', 0, p_period, ikey, a, left(why, 500), left(coalesce(p_req, ''), 80), b, ent) returning to_jsonb(aaas_credit_ledger.*) into ex;
         insert into ${QS}aaas_admin_audit (actor, actor_ip, action, tenant_email, before, after, reason, request_id)
           values (a, left(coalesce(p_ip, ''), 80), 'plan_change', t, b, ent, left(why, 500), left(coalesce(p_req, ''), 80));
         ${back()} return jsonb_build_object('replayed', false, 'entry', ex);
       end;`)],
    [64, `revoke all on function ${QS}plat_set_plan(${PLAT_SIGS.plat_set_plan}) from public`],
    // PLT-4.1: create a tenant, add a team login to an Enterprise workspace, remove a login. The password hash is made by the route (Node), never here.
    // Errors: 22023 bad input, P0002 not found, 23505 the email already has a login, PT402 the plan's seat limit is reached.
    [65, def('plat_tenant_create', 'p_actor text, p_ip text, p_email text, p_name text, p_hash text, p_plan text, p_period text, p_reason text, p_key text, p_req text',
      `declare a text := ${QS}aaas_plat_actor(p_actor); t text := lower(btrim(coalesce(p_email, ''))); nm text := btrim(coalesce(p_name, '')); ikey text := nullif(btrim(coalesce(p_key, '')), '');
         why text := btrim(coalesce(p_reason, '')); pl text := lower(btrim(coalesce(p_plan, ''))); u jsonb; ex jsonb; w jsonb; ent jsonb;
       begin
         if t !~ '^[^[:space:]@:]+@[^[:space:]@:]+[.][^[:space:]@:]+$' or length(t) > 254 then raise exception 'platform: enter a valid email address' using errcode = '22023'; end if;
         if nm = '' or length(nm) > 120 then raise exception 'platform: enter the account name' using errcode = '22023'; end if;
         if pl !~ '^[a-z]{2,20}$' then raise exception 'platform: pick a plan' using errcode = '22023'; end if;
         if p_hash is null or p_hash not like 'scrypt$%' then raise exception 'platform: no password was set' using errcode = '22023'; end if;
         if length(why) < 3 or ikey is null or coalesce(p_period, '') !~ '^[0-9]{4}-[0-9]{2}$' then raise exception 'platform: a reason, a request key and the billing period are required' using errcode = '22023'; end if;
         ${sys()} perform pg_advisory_xact_lock(hashtext('users'));
         select to_jsonb(l) into ex from ${QS}aaas_credit_ledger l where l.tenant_email = t and l.idempotency_key = ikey;
         if ex is not null then ${back()} return jsonb_build_object('replayed', true, 'email', t, 'plan', ex->'after_state'->>'plan'); end if;
         select ${QS}aaas_jsonb(v) into u from ${kv} where k = 'as_users' for update;
         if u is null then raise exception 'platform: no accounts exist yet' using errcode = '22023'; end if;
         if u ? t then raise exception 'platform: that email already has a login' using errcode = '23505'; end if;
         update ${kv} set v = (u || jsonb_build_object(t, jsonb_build_object('name', nm, 'role', 'customer', 'hash', p_hash, 'joined', ${ms}, 'last', ${ms}, 'lastMethod', 'password', 'sv', 1)))::text,
           at = ${ms}, ver = ver + 1, updated_at = now() where k = 'as_users';
         w := jsonb_build_object('v', 1, 'plan', pl, 'trial', jsonb_build_object('granted', 0, 'used', 0), 'month', p_period, 'used', 0, 'extra', 0,
           'tokens', jsonb_build_object('in', 0, 'out', 0, 'calls', 0), 'totals', jsonb_build_object('credits', 0, 'calls', 0), 'grants', '[]'::jsonb);
         insert into ${kv} (k, v, at, tenant_id, ver) values ('as_credits:' || t, w::text, ${ms}, ${QS}aaas_tenant_id(t), 1)
           on conflict (k) do update set v = excluded.v, at = excluded.at, ver = ${kv}.ver + 1, updated_at = now();
         ent := jsonb_build_object('plan', pl);
         insert into ${QS}aaas_credit_ledger (tenant_email, kind, delta, period, idempotency_key, actor, reason, request_id, before_state, after_state)
           values (t, 'plan', 0, p_period, ikey, a, left(why, 500), left(coalesce(p_req, ''), 80), '{}'::jsonb, ent);
         insert into ${QS}aaas_admin_audit (actor, actor_ip, action, tenant_email, before, after, reason, request_id)
           values (a, left(coalesce(p_ip, ''), 80), 'tenant_create', t, null, jsonb_build_object('plan', pl, 'name', nm), left(why, 500), left(coalesce(p_req, ''), 80));
         ${back()} return jsonb_build_object('replayed', false, 'email', t, 'plan', pl);
       end;`)],
    [66, `revoke all on function ${QS}plat_tenant_create(${PLAT_SIGS.plat_tenant_create}) from public`],
    // a team login (kind staff) on a main account that already has its team workspace; p_cap is the plan's seat limit (null = uncapped), checked under the user-list lock
    [67, def('plat_user_add', 'p_actor text, p_ip text, p_tenant text, p_email text, p_name text, p_role text, p_hash text, p_cap int, p_reason text, p_req text',
      `declare a text := ${QS}aaas_plat_actor(p_actor); t text := lower(btrim(coalesce(p_tenant, ''))); em text := lower(btrim(coalesce(p_email, ''))); nm text := btrim(coalesce(p_name, ''));
         rl text := btrim(coalesce(p_role, '')); why text := btrim(coalesce(p_reason, '')); u jsonb; n int;
       begin
         if em !~ '^[^[:space:]@:]+@[^[:space:]@:]+[.][^[:space:]@:]+$' or length(em) > 254 then raise exception 'platform: enter a valid email address' using errcode = '22023'; end if;
         if nm = '' or length(nm) > 120 then raise exception 'platform: enter the person''s name' using errcode = '22023'; end if;
         if rl not in ('admin', 'member') then raise exception 'platform: a team role is admin or member' using errcode = '22023'; end if;
         if p_hash is null or p_hash not like 'scrypt$%' then raise exception 'platform: no password was set' using errcode = '22023'; end if;
         if length(why) < 3 then raise exception 'platform: a reason is required' using errcode = '22023'; end if;
         ${sys()} perform pg_advisory_xact_lock(hashtext('users'));
         select ${QS}aaas_jsonb(v) into u from ${kv} where k = 'as_users' for update;
         if u is null or not (u ? t) or coalesce(u->t->>'role', 'customer') <> 'customer' then raise exception 'platform: no such account' using errcode = 'P0002'; end if;
         if (u->t) ? 'agency' then raise exception 'platform: add logins to the main account, not to a team login' using errcode = '22023'; end if;
         if not exists (select 1 from ${kv} where k = 'as_ag:' || t) then raise exception 'platform: this account has no team workspace yet; the owner creates it in the app first' using errcode = '22023'; end if;
         if u ? em then raise exception 'platform: that email already has a login' using errcode = '23505'; end if;
         select count(*) into n from jsonb_each(u) e where e.value->>'kind' = 'staff' and e.value->>'agency' = t;
         if p_cap is not null and n >= p_cap then raise exception 'platform: the plan includes % team logins', p_cap using errcode = 'PT402'; end if;
         update ${kv} set v = (u || jsonb_build_object(em, jsonb_build_object('name', nm, 'role', 'customer', 'kind', 'staff', 'agency', t, 'agencyRole', rl, 'hash', p_hash, 'joined', ${ms}, 'sv', 1)))::text,
           at = ${ms}, ver = ver + 1, updated_at = now() where k = 'as_users';
         insert into ${QS}aaas_admin_audit (actor, actor_ip, action, tenant_email, target_email, before, after, reason, request_id)
           values (a, left(coalesce(p_ip, ''), 80), 'user_add', t, em, null, jsonb_build_object('role', rl, 'name', nm), left(why, 500), left(coalesce(p_req, ''), 80));
         ${back()} return jsonb_build_object('email', em, 'role', rl, 'seats_used', n + 1);
       end;`)],
    [68, `revoke all on function ${QS}plat_user_add(${PLAT_SIGS.plat_user_add}) from public`],
    // removes a team login or client from the workspace: the login stops working and its seat is freed. Its stored data is kept (not deleted).
    [69, def('plat_user_remove', 'p_actor text, p_ip text, p_tenant text, p_user text, p_reason text, p_req text',
      `declare a text := ${QS}aaas_plat_actor(p_actor); t text := lower(btrim(coalesce(p_tenant, ''))); g text := lower(btrim(coalesce(p_user, ''))); why text := btrim(coalesce(p_reason, '')); u jsonb; b jsonb;
       begin
         if length(why) < 3 then raise exception 'platform: a reason is required' using errcode = '22023'; end if;
         ${sys()} perform pg_advisory_xact_lock(hashtext('users'));
         select ${QS}aaas_jsonb(v) into u from ${kv} where k = 'as_users' for update;
         if u is null or not (u ? g) or g = '' or u->g->>'agency' is distinct from t or coalesce(u->g->>'kind', '') not in ('staff', 'client') then raise exception 'platform: no such login in this workspace' using errcode = 'P0002'; end if;
         b := jsonb_build_object('kind', u->g->>'kind', 'role', u->g->>'agencyRole', 'name', u->g->>'name');
         update ${kv} set v = (u - g)::text, at = ${ms}, ver = ver + 1, updated_at = now() where k = 'as_users';
         insert into ${QS}aaas_admin_audit (actor, actor_ip, action, tenant_email, target_email, before, after, reason, request_id)
           values (a, left(coalesce(p_ip, ''), 80), 'user_remove', t, g, b, null, left(why, 500), left(coalesce(p_req, ''), 80));
         ${back()} return jsonb_build_object('removed', g);
       end;`)],
    [70, `revoke all on function ${QS}plat_user_remove(${PLAT_SIGS.plat_user_remove}) from public`],
  ];
}
const sys = () => `perform set_config('app.scope', 'system', true);`, back = () => `perform set_config('app.scope', '', true);`;
