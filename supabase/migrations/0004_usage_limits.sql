-- FridgeChef: per-user daily limits (free / paid plans) and a shared cache for
-- YouTube answers, so one person's search is free for the next.
-- Run once in the Supabase SQL Editor (safe to run again).
--
-- Only the server touches these, using the project's secret key
-- (Netlify env SUPABASE_SECRET_KEY). People can read their own plan and usage.
--
-- Change a limit:      update public.plan_limits set daily_limit = 10 where plan = 'free' and kind = 'youtube_search';
-- Make someone paid:   insert into public.user_plans (user_id, plan)
--                        select id, 'paid' from auth.users where email = 'someone@example.com'
--                      on conflict (user_id) do update set plan = 'paid', paid_until = null;
-- (paid_until, if set, is when a paid plan lapses back to free.)

create table if not exists public.plan_limits (
  plan        text not null check (plan in ('free', 'paid')),
  kind        text not null,
  daily_limit integer not null check (daily_limit >= 0),
  primary key (plan, kind)
);

insert into public.plan_limits (plan, kind, daily_limit) values
  ('free', 'youtube_search', 5),
  ('paid', 'youtube_search', 50),
  ('free', 'ai', 20),
  ('paid', 'ai', 200)
on conflict (plan, kind) do nothing;

create table if not exists public.user_plans (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  plan       text not null default 'free' check (plan in ('free', 'paid')),
  paid_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.usage_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  kind    text not null,
  used    integer not null default 0 check (used >= 0),
  primary key (user_id, day, kind)
);

create table if not exists public.api_cache (
  key        text primary key,
  value      jsonb not null,
  expires_at timestamptz not null
);
create index if not exists api_cache_expires on public.api_cache (expires_at);

alter table public.plan_limits enable row level security;
alter table public.user_plans enable row level security;
alter table public.usage_daily enable row level security;
alter table public.api_cache enable row level security;

drop policy if exists plan_limits_read on public.plan_limits;
create policy plan_limits_read on public.plan_limits for select to authenticated using (true);
drop policy if exists user_plans_read_own on public.user_plans;
create policy user_plans_read_own on public.user_plans for select to authenticated using (user_id = auth.uid());
drop policy if exists usage_daily_read_own on public.usage_daily;
create policy usage_daily_read_own on public.usage_daily for select to authenticated using (user_id = auth.uid());
-- api_cache: no policies, so only the server's secret key (which bypasses RLS) can use it.

revoke all on public.plan_limits, public.user_plans, public.usage_daily, public.api_cache from anon, authenticated;
grant select on public.plan_limits, public.user_plans, public.usage_daily to authenticated;
grant select, insert, update, delete on public.plan_limits, public.user_plans, public.usage_daily, public.api_cache to service_role;
-- Admin controls (0016_admin_controls.sql) let admins change the limits; running this
-- file again keeps that.
do $$
begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'plan_limits' and policyname = 'plan_limits_admin_update') then
    grant insert, update on public.plan_limits to authenticated;
  end if;
end
$$;

-- 0012_referrals.sql and then 0014_family_plan.sql replace this version. Once one of
-- them has, running this file again leaves theirs in place.
-- Use, refund, or just look at today's (UTC) allowance in one step.
--   p_amount > 0  take that many if they all fit (all or nothing)
--   p_amount < 0  give that many back (after a call that failed)
--   p_amount = 0  look only
-- Returns {allowed, plan, kind, used, limit}.
do $guard$
begin
  -- A later version is in place (0012's counts invites, 0014's Family plans): keep it.
  if to_regclass('public.referral_rewards') is not null or to_regprocedure('public.plan_status(uuid)') is not null then
    return;
  end if;
  execute $fn$
create or replace function public.use_quota(p_user uuid, p_kind text, p_amount integer default 1)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day   date := (now() at time zone 'utc')::date;
  v_plan  text;
  v_limit integer;
  v_used  integer;
begin
  select case when up.plan = 'paid' and (up.paid_until is null or up.paid_until > now()) then 'paid' else 'free' end
    into v_plan
    from public.user_plans up where up.user_id = p_user;
  v_plan := coalesce(v_plan, 'free');

  select pl.daily_limit into v_limit from public.plan_limits pl where pl.plan = v_plan and pl.kind = p_kind;
  if v_limit is null then
    raise exception 'Unknown quota kind: %', p_kind using errcode = '22023';
  end if;

  if p_amount > 0 then
    if p_amount <= v_limit then
      insert into public.usage_daily as u (user_id, day, kind, used)
        values (p_user, v_day, p_kind, p_amount)
      on conflict (user_id, day, kind) do update
        set used = u.used + excluded.used
        where u.used + excluded.used <= v_limit
      returning u.used into v_used;
    end if;
    if v_used is not null then
      return jsonb_build_object('allowed', true, 'plan', v_plan, 'kind', p_kind, 'used', v_used, 'limit', v_limit);
    end if;
  elsif p_amount < 0 then
    update public.usage_daily u set used = greatest(0, u.used + p_amount)
      where u.user_id = p_user and u.day = v_day and u.kind = p_kind;
  end if;

  select u.used into v_used from public.usage_daily u where u.user_id = p_user and u.day = v_day and u.kind = p_kind;
  return jsonb_build_object('allowed', p_amount <= 0, 'plan', v_plan, 'kind', p_kind, 'used', coalesce(v_used, 0), 'limit', v_limit);
end;
$$
  $fn$;
end
$guard$;

revoke execute on function public.use_quota(uuid, text, integer) from public, anon, authenticated;
grant execute on function public.use_quota(uuid, text, integer) to service_role;

notify pgrst, 'reload schema';
