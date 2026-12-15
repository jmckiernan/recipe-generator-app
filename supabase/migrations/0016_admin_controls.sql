-- FridgeChef: more control from the Admin screen.
-- Run once in the Supabase SQL Editor (safe to run again), after 0001–0014:
-- it needs 0013_ai_calls.sql and 0014_family_plan.sql (and says so if they're missing).
-- (It was 0013_admin_controls.sql before the Family plan; running it again is safe.)
--
-- What it adds:
-- - admin_activity: a log of admin changes (who, when, old → new). Changes to
--   app_settings and plan_limits are logged by triggers, so an edit made in the
--   SQL Editor shows up too (with no name: "SQL Editor or server").
-- - Admins can change the daily limits (plan_limits) from Admin → Plans & limits.
-- - plan_grants: paid time the admin gives someone (Admin → Users → Give paid time).
--   Kept apart from user_plans, which the Stripe webhook rewrites on every
--   subscription event. plan_status() and use_quota() in 0014_family_plan.sql
--   already count it as paid; this file doesn't redefine use_quota.
-- - "Reset limits" moves the person's use this period (today, or this month for
--   monthly kinds; on a Family plan, the household's shared use) into
--   '<kind>_reset' rows. Those don't count against the limit, but still count in
--   Stats and in the app-wide daily AI spending cap, so the totals stay true.
-- - ai_requests_today() and ai_spend_today(): AI requests and measured AI dollars
--   across everyone today, for the server's daily AI spending cap (Admin → AI).
-- - Admin-only functions to find people and act on their account. Each one
--   checks is_admin() itself and logs what it did in the same transaction; the
--   app can't skip either step.

-- ---------- Needs the Family plan and AI cost tracking ----------

do $$
begin
  if to_regprocedure('public.plan_status(uuid)') is null
     or to_regprocedure('public.quota_period_start(text)') is null
     or to_regclass('public.ai_calls') is null then
    raise exception 'Run 0013_ai_calls.sql and 0014_family_plan.sql first, then this file.';
  end if;
end $$;

-- ---------- Activity log ----------

create table if not exists public.admin_activity (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  -- Who did it; null when it came from the SQL Editor or the server's secret key.
  actor_id    uuid,
  -- setting, plan_limit, gift_paid, end_gift, end_invite_time, reset_usage
  action      text not null check (action ~ '^[a-z_]{1,40}$'),
  -- The person an account action was about.
  target_user uuid,
  detail      jsonb not null default '{}'::jsonb
);
create index if not exists admin_activity_recent on public.admin_activity (id desc);
create index if not exists admin_activity_target on public.admin_activity (target_user, id desc) where target_user is not null;

-- Nobody reads or writes it through the API; admins read it with admin_activity_log().
-- The server's secret key may add entries but never change or remove them (Supabase gives
-- service_role every privilege on a new table, so take the rest back first).
alter table public.admin_activity enable row level security;
revoke all on public.admin_activity from anon, authenticated, service_role;
grant select, insert on public.admin_activity to service_role;

-- Internal: add one entry. The caller (auth.uid()) is recorded as the actor.
create or replace function public.admin_log(p_action text, p_target uuid, p_detail jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_activity (actor_id, action, target_user, detail)
  values (auth.uid(), p_action, p_target, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function public.admin_log(text, uuid, jsonb) from public, anon, authenticated;

-- Every change to an app setting.
create or replace function public.app_settings_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.value is not distinct from new.value then
    return null;
  end if;
  perform public.admin_log('setting', null, jsonb_build_object(
    'key', new.key,
    'old', case when tg_op = 'UPDATE' then old.value end,
    'new', new.value));
  return null;
end $$;

drop trigger if exists app_settings_log on public.app_settings;
create trigger app_settings_log after insert or update on public.app_settings
  for each row execute function public.app_settings_log();

-- ---------- Daily limits, from the app ----------

-- A sanity ceiling for typos (existing rows aren't checked).
alter table public.plan_limits drop constraint if exists plan_limits_daily_limit_max;
alter table public.plan_limits add constraint plan_limits_daily_limit_max check (daily_limit <= 100000) not valid;

grant insert, update on public.plan_limits to authenticated;
drop policy if exists plan_limits_admin_insert on public.plan_limits;
create policy plan_limits_admin_insert on public.plan_limits for insert to authenticated
  with check (public.is_admin());
drop policy if exists plan_limits_admin_update on public.plan_limits;
create policy plan_limits_admin_update on public.plan_limits for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.plan_limits_log() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.daily_limit is not distinct from new.daily_limit then
    return null;
  end if;
  perform public.admin_log('plan_limit', null, jsonb_build_object(
    'plan', new.plan,
    'kind', new.kind,
    'period', new.period,
    'old', case when tg_op = 'UPDATE' then old.daily_limit end,
    'new', new.daily_limit));
  return null;
end $$;

drop trigger if exists plan_limits_log on public.plan_limits;
create trigger plan_limits_log after insert or update on public.plan_limits
  for each row execute function public.plan_limits_log();

-- ---------- Paid time from the admin ----------

create table if not exists public.plan_grants (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  paid_until timestamptz not null,
  -- The admin's own note ("refund for the outage"); people can't read it.
  note       text not null default '' check (char_length(note) <= 200),
  granted_by uuid,
  updated_at timestamptz not null default now()
);
create index if not exists plan_grants_paid_until on public.plan_grants (paid_until);

alter table public.plan_grants enable row level security;
drop policy if exists plan_grants_read_own on public.plan_grants;
create policy plan_grants_read_own on public.plan_grants for select to authenticated using (user_id = auth.uid());

revoke all on public.plan_grants from anon, authenticated;
-- People read only when their own paid time ends (the Plan screen), not the note.
grant select (user_id, paid_until, updated_at) on public.plan_grants to authenticated;
grant select, insert, update, delete on public.plan_grants to service_role;

-- Why someone is on a paid plan right now, from plan_status() (0014): 'plan' (their
-- own subscription in user_plans, Individual or Family), 'household' (a Family plan
-- someone in their household pays for), 'gift' (paid time from the admin),
-- 'invite' (a free week), or null = free. (Before the Family plan this file also
-- redefined use_quota(); 0014's version counts gifts, so it no longer does.)
create or replace function public.paid_reason(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case public.plan_status(p_user)->>'source'
    when 'own' then 'plan'
    when 'household' then 'household'
    when 'gift' then 'gift'
    when 'invite' then 'invite'
  end
$$;
revoke all on function public.paid_reason(uuid) from public, anon, authenticated;
grant execute on function public.paid_reason(uuid) to service_role;

-- ---------- The app-wide daily AI spending cap ----------

create index if not exists usage_daily_day_kind on public.usage_daily (day, kind);

-- AI requests by everyone today (UTC), including use moved aside by "Reset today's limits".
create or replace function public.ai_requests_today() returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(u.used), 0)::integer
    from public.usage_daily u
   where u.day = (now() at time zone 'utc')::date and u.kind in ('ai', 'ai_reset')
$$;
revoke all on function public.ai_requests_today() from public, anon, authenticated;
grant execute on function public.ai_requests_today() to service_role;

-- Dollars of AI everyone used today (UTC), as measured in ai_calls (0013_ai_calls.sql).
-- The spending cap compares this with the budget; it counts requests only if this
-- can't be read.
create or replace function public.ai_spend_today() returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(c.cost_usd), 0)
    from public.ai_calls c
   where c.created_at >= (date_trunc('day', now() at time zone 'utc') at time zone 'utc')
$$;
revoke all on function public.ai_spend_today() from public, anon, authenticated;
grant execute on function public.ai_spend_today() to service_role;

-- ---------- Admin-only account tools ----------

-- Internal: stop unless the caller is an admin.
create or replace function public.admin_guard() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Only the app''s admin can do this.' using errcode = '42501';
  end if;
end $$;
revoke all on function public.admin_guard() from public, anon, authenticated;

-- People whose email contains the words (or with this exact id); the newest
-- sign-ups when the words are empty. At most 25.
create or replace function public.admin_find_users(p_query text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q   text := lower(trim(coalesce(p_query, '')));
  pat text;
  out jsonb;
begin
  perform public.admin_guard();
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id,
           'email', r.email,
           'created_at', r.created_at,
           'last_sign_in_at', r.last_sign_in_at,
           'paid_reason', public.paid_reason(r.id),
           'plan', public.plan_status(r.id)->>'plan'
         ) order by r.exact desc, r.created_at desc), '[]'::jsonb)
    into out
    from (
      select u.id, u.email, u.created_at, u.last_sign_in_at, coalesce(lower(u.email) = q, false) as exact
        from auth.users u
       where q = '' or u.id::text = q or lower(coalesce(u.email, '')) like pat
       order by coalesce(lower(u.email) = q, false) desc, u.created_at desc nulls last
       limit 25
    ) r;
  return out;
end $$;

-- Everything about one person that support needs. Null if there's no such account.
create or replace function public.admin_user_detail(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_day    date := (now() at time zone 'utc')::date;
  u        record;
  v_status jsonb;
begin
  perform public.admin_guard();
  select au.id, au.email, au.created_at, au.last_sign_in_at, au.email_confirmed_at
    into u from auth.users au where au.id = p_user;
  if not found then
    return null;
  end if;
  v_status := public.plan_status(p_user);

  return jsonb_build_object(
    'id', u.id,
    'email', u.email,
    'created_at', u.created_at,
    'last_sign_in_at', u.last_sign_in_at,
    'email_confirmed_at', u.email_confirmed_at,
    'is_admin', exists (select 1 from public.app_admins a where a.user_id = p_user),
    'paid_reason', public.paid_reason(p_user),
    -- {plan, source, pool, payer, max_people} from 0014, plus who pays for a Family plan.
    'plan_status', v_status || jsonb_build_object(
        'payer_email', (select pu.email from auth.users pu where pu.id = (v_status->>'payer')::uuid)),
    -- This period's use against their plan's allowances (the household's, on Family).
    -- `reset` is what was used before a reset this period (it doesn't count against the limit).
    'usage', (select coalesce(jsonb_agg(jsonb_build_object(
                 'kind', pl.kind, 'period', pl.period, 'limit', pl.daily_limit,
                 'used', coalesce(d.used, 0), 'reset', coalesce(r.used, 0)
               ) order by pl.kind), '[]'::jsonb)
        from public.plan_limits pl
        left join public.usage_daily d
          on d.user_id = (v_status->>'pool')::uuid and d.kind = pl.kind and d.day = public.quota_period_start(pl.period)
        left join public.usage_daily r
          on r.user_id = (v_status->>'pool')::uuid and r.kind = pl.kind || '_reset' and r.day = public.quota_period_start(pl.period)
       where pl.plan = v_status->>'plan'),
    'plan', (select to_jsonb(x) from (
        select up.plan, up.paid_until, up.updated_at from public.user_plans up where up.user_id = p_user) x),
    'billing', (select to_jsonb(x) from (
        select b.stripe_customer_id, b.stripe_subscription_id, b.subscription_status,
               b.cancel_at_period_end, b.current_period_end, b.updated_at
          from public.billing_customers b where b.user_id = p_user) x),
    'gift', (select to_jsonb(x) from (
        select g.paid_until, g.note, g.updated_at, gu.email as granted_by_email
          from public.plan_grants g left join auth.users gu on gu.id = g.granted_by
         where g.user_id = p_user) x),
    'invite', jsonb_build_object(
        'code', (select rc.code from public.referral_codes rc where rc.user_id = p_user),
        'bonus_until', (select rr.bonus_until from public.referral_rewards rr where rr.user_id = p_user),
        'weeks', coalesce((select rr.weeks from public.referral_rewards rr where rr.user_id = p_user), 0),
        'friends_joined', (select count(*) from public.referral_redemptions r where r.referrer_id = p_user),
        'invited_by', (select to_jsonb(x) from (
            select ru.email, r.redeemed_at
              from public.referral_redemptions r left join auth.users ru on ru.id = r.referrer_id
             where r.invitee_id = p_user) x)),
    'usage_today', (select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'used', d.used) order by d.kind), '[]'::jsonb)
        from public.usage_daily d where d.user_id = p_user and d.day = v_day),
    'ai_last_30_days', (select coalesce(sum(d.used), 0) from public.usage_daily d
        where d.user_id = p_user and d.kind in ('ai', 'ai_reset') and d.day > v_day - 30),
    'last_active_day', (select max(d.day) from public.usage_daily d where d.user_id = p_user and d.used > 0),
    'household', (select to_jsonb(x) from (
        select h.id, h.name, h.created_at, (h.created_by = p_user) as created_it,
               (select coalesce(jsonb_agg(jsonb_build_object(
                         'user_id', m2.user_id, 'email', mu.email, 'display_name', m2.display_name, 'joined_at', m2.joined_at
                       ) order by m2.joined_at), '[]'::jsonb)
                  from public.household_members m2 left join auth.users mu on mu.id = m2.user_id
                 where m2.household_id = h.id) as members
          from public.household_members m join public.households h on h.id = m.household_id
         where m.user_id = p_user) x),
    'activity', (select coalesce(jsonb_agg(to_jsonb(a) order by a.id desc), '[]'::jsonb) from (
        select x.id, x.at, x.action, x.detail, ax.email as actor_email
          from public.admin_activity x left join auth.users ax on ax.id = x.actor_id
         where x.target_user = p_user
         order by x.id desc limit 20) a)
  );
end $$;

-- Give paid time: adds `p_days` after the end of any paid time from the admin
-- that's still running (or from now). Returns {paid_until}.
create or replace function public.admin_gift_paid(p_user uuid, p_days integer, p_note text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old  timestamptz;
  v_new  timestamptz;
  v_note text := left(trim(coalesce(p_note, '')), 200);
begin
  perform public.admin_guard();
  if p_days is null or p_days < 1 or p_days > 3650 then
    raise exception 'Pick from 1 to 3650 days.' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'There''s no account with that id.' using errcode = '22023';
  end if;

  select g.paid_until into v_old from public.plan_grants g where g.user_id = p_user for update;
  v_new := greatest(coalesce(v_old, now()), now()) + make_interval(days => p_days);

  insert into public.plan_grants as g (user_id, paid_until, note, granted_by, updated_at)
    values (p_user, v_new, v_note, auth.uid(), now())
  on conflict (user_id) do update
    set paid_until = excluded.paid_until,
        note = case when excluded.note = '' then g.note else excluded.note end,
        granted_by = excluded.granted_by,
        updated_at = now();

  perform public.admin_log('gift_paid', p_user, jsonb_build_object(
    'days', p_days, 'note', v_note, 'old_until', v_old, 'new_until', v_new));
  return jsonb_build_object('paid_until', v_new);
end $$;

-- End the admin's paid time now. Returns {ended: true/false}.
create or replace function public.admin_end_gift(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old timestamptz;
begin
  perform public.admin_guard();
  select g.paid_until into v_old from public.plan_grants g
   where g.user_id = p_user and g.paid_until > now() for update;
  if not found then
    return jsonb_build_object('ended', false);
  end if;
  update public.plan_grants g set paid_until = now(), granted_by = auth.uid(), updated_at = now()
   where g.user_id = p_user;
  perform public.admin_log('end_gift', p_user, jsonb_build_object('old_until', v_old));
  return jsonb_build_object('ended', true);
end $$;

-- End a running free week from an invite now (e.g. invite abuse). Returns {ended}.
create or replace function public.admin_end_invite_time(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old timestamptz;
begin
  perform public.admin_guard();
  select rr.bonus_until into v_old from public.referral_rewards rr
   where rr.user_id = p_user and rr.bonus_until > now() for update;
  if not found then
    return jsonb_build_object('ended', false);
  end if;
  update public.referral_rewards rr set bonus_until = now(), updated_at = now() where rr.user_id = p_user;
  perform public.admin_log('end_invite_time', p_user, jsonb_build_object('old_until', v_old));
  return jsonb_build_object('ended', true);
end $$;

-- Reset someone's limits: their use this period (today, or this month for a
-- monthly kind), of one kind or all, moves to '<kind>_reset', which doesn't count
-- against the limit but stays in the totals. On a Family plan the household shares
-- one allowance (the payer's rows), so that's what is reset.
-- Returns {cleared: [{kind, used}], pool}.
create or replace function public.admin_reset_usage(p_user uuid, p_kind text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pool    uuid;
  r         record;
  v_cleared jsonb := '[]'::jsonb;
begin
  perform public.admin_guard();
  v_pool := coalesce((public.plan_status(p_user)->>'pool')::uuid, p_user);
  for r in
    delete from public.usage_daily d
     using (select distinct on (pl.kind) pl.kind, public.quota_period_start(pl.period) as start
              from public.plan_limits pl order by pl.kind, pl.plan) k
     where d.user_id = v_pool and d.kind = k.kind and d.day = k.start and d.used > 0
       and (p_kind is null or d.kind = p_kind)
    returning d.kind, d.used, d.day
  loop
    insert into public.usage_daily as u (user_id, day, kind, used)
      values (v_pool, r.day, r.kind || '_reset', r.used)
    on conflict (user_id, day, kind) do update set used = u.used + excluded.used;
    v_cleared := v_cleared || jsonb_build_array(jsonb_build_object('kind', r.kind, 'used', r.used));
  end loop;
  perform public.admin_log('reset_usage', p_user,
    jsonb_build_object('kind', p_kind, 'cleared', v_cleared)
    || case when v_pool <> p_user then jsonb_build_object('household', true) else '{}'::jsonb end);
  return jsonb_build_object('cleared', v_cleared, 'pool', v_pool);
end $$;

-- The activity log, newest first: `p_limit` entries (at most 200) older than entry `p_before`.
create or replace function public.admin_activity_log(p_limit integer default 50, p_before bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  out jsonb;
begin
  perform public.admin_guard();
  select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]'::jsonb) into out
    from (
      select a.id, a.at, a.action, a.detail, a.target_user, tu.email as target_email, a.actor_id, au.email as actor_email
        from public.admin_activity a
        left join auth.users au on au.id = a.actor_id
        left join auth.users tu on tu.id = a.target_user
       where p_before is null or a.id < p_before
       order by a.id desc
       limit greatest(1, least(coalesce(p_limit, 50), 200))
    ) x;
  return out;
end $$;

-- Signed-in people may call these; each one refuses anyone who isn't an admin.
revoke all on function public.admin_find_users(text) from public, anon;
revoke all on function public.admin_user_detail(uuid) from public, anon;
revoke all on function public.admin_gift_paid(uuid, integer, text) from public, anon;
revoke all on function public.admin_end_gift(uuid) from public, anon;
revoke all on function public.admin_end_invite_time(uuid) from public, anon;
revoke all on function public.admin_reset_usage(uuid, text) from public, anon;
revoke all on function public.admin_activity_log(integer, bigint) from public, anon;
grant execute on function public.admin_find_users(text) to authenticated;
grant execute on function public.admin_user_detail(uuid) to authenticated;
grant execute on function public.admin_gift_paid(uuid, integer, text) to authenticated;
grant execute on function public.admin_end_gift(uuid) to authenticated;
grant execute on function public.admin_end_invite_time(uuid) to authenticated;
grant execute on function public.admin_reset_usage(uuid, text) to authenticated;
grant execute on function public.admin_activity_log(integer, bigint) to authenticated;

notify pgrst, 'reload schema';
