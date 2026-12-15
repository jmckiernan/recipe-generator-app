-- FridgeChef: the Family plan, tighter AI allowances, and a monthly allowance
-- for searching recipe sites.
-- Run once in the Supabase SQL Editor (safe to run again), after
-- 0001_household.sql, 0004_usage_limits.sql and 0012_referrals.sql.
--
-- What it changes:
-- 1. A third plan, 'family' (user_plans.plan and plan_limits.plan). The person
--    who pays has plan = 'family'; everyone in their household is covered, up to
--    6 people in all (the payer plus the first 5 others to join).
-- 2. Everyone on a Family plan draws from ONE shared allowance, counted in the
--    payer's usage_daily rows. However many people join, the AI cost of a family
--    is capped by that one allowance.
-- 3. Allowances can be per day or per month (plan_limits.period). Searching your
--    chosen recipe sites ('site_search') is now its own monthly allowance: each
--    one runs several web searches, so it costs about ten times a normal request.
--    For monthly kinds, usage_daily.day holds the first day of the month (UTC).
-- 4. New numbers. Each plan stays profitable even if every request is used:
--
--                     free        paid (Individual)   family (shared)
--      ai             3 a day     15 a day            30 a day
--      site_search    2 a month   10 a month          15 a month
--      youtube_search 5 a day     50 a day            100 a day
--
--    plan_limits.daily_limit is the limit for the row's period (the name is
--    older than monthly limits). Running this file again puts these numbers back.
--
-- Which plan someone is on (plan_status below), first match wins:
--   their own paid or family plan in user_plans (while paid_until is unset or ahead)
--   → a Family plan bought by someone in their household (if they're among the 6 covered)
--   → paid time the admin gave them (plan_grants, if 0016_admin_controls.sql has run)
--   → a free week from an invite (referral_rewards, 0012) counts as paid
--   → free.
--
-- 0004, 0012 and the first admin-controls file (0013_admin_controls.sql, now
-- 0016_admin_controls.sql, which no longer touches use_quota) hold older versions
-- of use_quota that don't know about Family: run this file after them. Running 0004
-- or 0012 again later leaves this version in place; the old 0013_admin_controls.sql
-- doesn't, so run this file again after it.
--
-- Change a number:  update public.plan_limits set daily_limit = 20 where plan = 'paid' and kind = 'ai';
-- Make someone family by hand:
--   insert into public.user_plans (user_id, plan)
--     select id, 'family' from auth.users where email = 'someone@example.com'
--   on conflict (user_id) do update set plan = 'family', paid_until = null;

-- ---------------------------------------------------------------------------
-- 1. The 'family' plan, and daily or monthly limits
-- ---------------------------------------------------------------------------

alter table public.plan_limits drop constraint if exists plan_limits_plan_check;
alter table public.plan_limits add constraint plan_limits_plan_check check (plan in ('free', 'paid', 'family'));
alter table public.user_plans drop constraint if exists user_plans_plan_check;
alter table public.user_plans add constraint user_plans_plan_check check (plan in ('free', 'paid', 'family'));

alter table public.plan_limits add column if not exists period text not null default 'day';
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'plan_limits_period_check') then
    alter table public.plan_limits add constraint plan_limits_period_check check (period in ('day', 'month'));
  end if;
end $$;

insert into public.plan_limits (plan, kind, daily_limit, period) values
  ('free',   'ai',             3,   'day'),
  ('paid',   'ai',             15,  'day'),
  ('family', 'ai',             30,  'day'),
  ('free',   'site_search',    2,   'month'),
  ('paid',   'site_search',    10,  'month'),
  ('family', 'site_search',    15,  'month'),
  ('free',   'youtube_search', 5,   'day'),
  ('paid',   'youtube_search', 50,  'day'),
  ('family', 'youtube_search', 100, 'day')
on conflict (plan, kind) do update set daily_limit = excluded.daily_limit, period = excluded.period;

-- ---------------------------------------------------------------------------
-- 2. Who is on which plan, and whose allowance they use
-- ---------------------------------------------------------------------------

-- Returns {plan, source, pool, payer, max_people}:
--   plan    free | paid | family
--   source  own (their own subscription) | household (a family member pays)
--           | gift (paid time from the admin) | invite (a free week from an invite) | none
--   pool    the user whose usage_daily rows count this person's use: the payer
--           on a Family plan, otherwise the person themselves
--   payer   who pays for the Family plan (null on other plans)
create or replace function public.plan_status(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  -- How many people one Family plan covers, the payer included.
  c_family_people constant integer := 6;
  v_own    text;
  v_hid    uuid;
  v_joined timestamptz;
  v_payer  uuid;
  v_place  integer;
  v_gift   boolean;
begin
  select up.plan into v_own
    from public.user_plans up
   where up.user_id = p_user
     and up.plan in ('paid', 'family')
     and (up.paid_until is null or up.paid_until > now());
  if v_own is not null then
    return jsonb_build_object('plan', v_own, 'source', 'own', 'pool', p_user,
      'payer', case when v_own = 'family' then p_user end, 'max_people', c_family_people);
  end if;

  -- Covered by a Family plan someone in the household pays for?
  select m.household_id, m.joined_at into v_hid, v_joined from public.household_members m where m.user_id = p_user;
  if v_hid is not null then
    select pm.user_id into v_payer
      from public.household_members pm
      join public.user_plans up on up.user_id = pm.user_id
     where pm.household_id = v_hid
       and up.plan = 'family'
       and (up.paid_until is null or up.paid_until > now())
     order by pm.joined_at, pm.user_id
     limit 1;
    if v_payer is not null then
      -- The payer plus the first (c_family_people - 1) others to join are covered.
      select count(*) into v_place
        from public.household_members o
       where o.household_id = v_hid
         and o.user_id <> v_payer
         and (o.joined_at, o.user_id) <= (v_joined, p_user);
      if v_place <= c_family_people - 1 then
        return jsonb_build_object('plan', 'family', 'source', 'household', 'pool', v_payer,
          'payer', v_payer, 'max_people', c_family_people);
      end if;
    end if;
  end if;

  -- Paid time the admin gave them (plan_grants, from 0016_admin_controls.sql, if it has run).
  -- Looked up by name so this file also runs where that table doesn't exist.
  if to_regclass('public.plan_grants') is not null then
    execute 'select exists (select 1 from public.plan_grants g where g.user_id = $1 and g.paid_until > now())'
      into v_gift using p_user;
    if v_gift then
      return jsonb_build_object('plan', 'paid', 'source', 'gift', 'pool', p_user, 'payer', null, 'max_people', c_family_people);
    end if;
  end if;

  -- A free week from an invite counts as paid (0012_referrals.sql).
  if exists (select 1 from public.referral_rewards rr where rr.user_id = p_user and rr.bonus_until > now()) then
    return jsonb_build_object('plan', 'paid', 'source', 'invite', 'pool', p_user, 'payer', null, 'max_people', c_family_people);
  end if;

  return jsonb_build_object('plan', 'free', 'source', 'none', 'pool', p_user, 'payer', null, 'max_people', c_family_people);
end;
$$;

revoke execute on function public.plan_status(uuid) from public, anon, authenticated;
grant execute on function public.plan_status(uuid) to service_role;

-- The first day of the current period (UTC): today, or the 1st of this month.
create or replace function public.quota_period_start(p_period text)
returns date
language sql
stable
set search_path = ''
as $$
  select case when p_period = 'month'
    then date_trunc('month', now() at time zone 'utc')::date
    else (now() at time zone 'utc')::date
  end;
$$;

-- ---------------------------------------------------------------------------
-- 3. use_quota: the same calls as before, now with shared family allowances
--    and monthly kinds
-- ---------------------------------------------------------------------------

-- Use, refund, or just look at this period's allowance in one step.
--   p_amount > 0  take that many if they all fit (all or nothing)
--   p_amount < 0  give that many back (after a call that failed)
--   p_amount = 0  look only
-- Returns {allowed, plan, kind, used, limit, period, shared}; shared is true on
-- a Family plan, where the count is the whole household's.
create or replace function public.use_quota(p_user uuid, p_kind text, p_amount integer default 1)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status jsonb := public.plan_status(p_user);
  v_plan   text := v_status->>'plan';
  v_pool   uuid := (v_status->>'pool')::uuid;
  v_limit  integer;
  v_period text;
  v_day    date;
  v_used   integer;
begin
  select pl.daily_limit, pl.period into v_limit, v_period
    from public.plan_limits pl where pl.plan = v_plan and pl.kind = p_kind;
  if v_limit is null then
    raise exception 'Unknown quota kind: %', p_kind using errcode = '22023';
  end if;
  v_day := public.quota_period_start(v_period);

  if p_amount > 0 then
    if p_amount <= v_limit then
      insert into public.usage_daily as u (user_id, day, kind, used)
        values (v_pool, v_day, p_kind, p_amount)
      on conflict (user_id, day, kind) do update
        set used = u.used + excluded.used
        where u.used + excluded.used <= v_limit
      returning u.used into v_used;
    end if;
    if v_used is not null then
      return jsonb_build_object('allowed', true, 'plan', v_plan, 'kind', p_kind, 'used', v_used, 'limit', v_limit,
        'period', v_period, 'shared', v_plan = 'family');
    end if;
  elsif p_amount < 0 then
    update public.usage_daily u set used = greatest(0, u.used + p_amount)
      where u.user_id = v_pool and u.day = v_day and u.kind = p_kind;
  end if;

  select u.used into v_used from public.usage_daily u where u.user_id = v_pool and u.day = v_day and u.kind = p_kind;
  return jsonb_build_object('allowed', p_amount <= 0, 'plan', v_plan, 'kind', p_kind, 'used', coalesce(v_used, 0),
    'limit', v_limit, 'period', v_period, 'shared', v_plan = 'family');
end;
$$;

revoke execute on function public.use_quota(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.use_quota(uuid, text, integer) to service_role;

-- ---------------------------------------------------------------------------
-- 4. my_plan: what the Plan screen shows the signed-in person
-- ---------------------------------------------------------------------------

-- Family members can't read the payer's rows directly (row-level security), so
-- the app asks this instead. Returns {plan, source, usage: [{kind, period, used,
-- limit}], family?: {payer_name, is_payer, people, max_people}}. It never
-- returns other people's ids.
create or replace function public.my_plan()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user   uuid := auth.uid();
  v_status jsonb;
  v_pool   uuid;
  v_payer  uuid;
  v_usage  jsonb;
  v_family jsonb;
  v_people integer;
  v_max    integer;
begin
  if v_user is null then
    raise exception 'Sign in first' using errcode = '42501';
  end if;
  v_status := public.plan_status(v_user);
  v_pool := (v_status->>'pool')::uuid;

  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', pl.kind, 'period', pl.period, 'limit', pl.daily_limit, 'used', coalesce(u.used, 0)
         ) order by pl.kind), '[]'::jsonb)
    into v_usage
    from public.plan_limits pl
    left join public.usage_daily u
      on u.user_id = v_pool and u.kind = pl.kind and u.day = public.quota_period_start(pl.period)
   where pl.plan = v_status->>'plan';

  if v_status->>'plan' = 'family' then
    v_payer := (v_status->>'payer')::uuid;
    v_max := (v_status->>'max_people')::integer;
    select count(*) into v_people
      from public.household_members m
     where m.household_id = (select p.household_id from public.household_members p where p.user_id = v_payer);
    v_family := jsonb_build_object(
      'payer_name', (select nullif(m.display_name, '') from public.household_members m where m.user_id = v_payer),
      'is_payer', v_payer = v_user,
      -- The payer counts even before they've made a household.
      'people', least(greatest(v_people, 1), v_max),
      'max_people', v_max
    );
  end if;

  return jsonb_build_object('plan', v_status->>'plan', 'source', v_status->>'source', 'usage', v_usage)
    || case when v_family is null then '{}'::jsonb else jsonb_build_object('family', v_family) end;
end;
$$;

revoke execute on function public.my_plan() from public, anon;
grant execute on function public.my_plan() to authenticated;

notify pgrst, 'reload schema';
