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
    // no PUBLIC EXECUTE on any of them; the platform login gets its rights from applyPlatformGrants (it may not exist yet)
    ...Object.entries(PLAT_SIGS).map(([n, a], i) => [41 + i, `revoke all on function ${QS}${n}(${a}) from public`]),
    [41 + Object.keys(PLAT_SIGS).length, `revoke all on function ${QS}aaas_plat_actor(text) from public`],
  ];
}
