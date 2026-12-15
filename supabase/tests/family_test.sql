-- The Family plan: who is covered, the shared allowance, monthly site searches,
-- and my_plan(). Run after auth_stub.sql, 0001, 0004, 0012 and 0014:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0004_usage_limits.sql -f ../migrations/0012_referrals.sql -f ../migrations/0014_family_plan.sql -f family_test.sql

alter table auth.users add column if not exists created_at timestamptz not null default now();
alter table auth.users add column if not exists email_confirmed_at timestamptz;

-- On Supabase the server's role can write every table; the stand-in role needs it granted.
grant select, insert, update, delete on public.households, public.household_members to service_role;

delete from public.usage_daily;
delete from public.user_plans;
delete from public.referral_rewards;
delete from public.household_members;
delete from public.households;

-- p = pays for Family; m1..m6 join after p, in order; x is in no household.
insert into auth.users (id) values
  ('00000000-0000-0000-0000-0000000000a0'), -- p
  ('00000000-0000-0000-0000-0000000000a1'), -- m1
  ('00000000-0000-0000-0000-0000000000a2'), -- m2 (has their own Individual plan)
  ('00000000-0000-0000-0000-0000000000a3'), -- m3
  ('00000000-0000-0000-0000-0000000000a4'), -- m4
  ('00000000-0000-0000-0000-0000000000a5'), -- m5
  ('00000000-0000-0000-0000-0000000000a6'), -- m6 (7th person: not covered)
  ('00000000-0000-0000-0000-0000000000ff')  -- x
on conflict do nothing;

set role service_role;
do $$
declare
  r jsonb;
  p  uuid := '00000000-0000-0000-0000-0000000000a0';
  m1 uuid := '00000000-0000-0000-0000-0000000000a1';
  m2 uuid := '00000000-0000-0000-0000-0000000000a2';
  m3 uuid := '00000000-0000-0000-0000-0000000000a3';
  m5 uuid := '00000000-0000-0000-0000-0000000000a5';
  m6 uuid := '00000000-0000-0000-0000-0000000000a6';
  x  uuid := '00000000-0000-0000-0000-0000000000ff';
  hid uuid;
  month_start date := date_trunc('month', now() at time zone 'utc')::date;
begin
  -- New numbers.
  r := public.use_quota(x, 'ai', 0);
  if (r->>'limit')::int <> 3 or r->>'plan' <> 'free' or r->>'period' <> 'day' or (r->>'shared')::boolean then raise exception 'FAIL free ai: %', r; end if;
  r := public.use_quota(x, 'site_search', 2);
  if not (r->>'allowed')::boolean or r->>'period' <> 'month' or (r->>'limit')::int <> 2 then raise exception 'FAIL free site_search: %', r; end if;
  r := public.use_quota(x, 'site_search', 1);
  if (r->>'allowed')::boolean then raise exception 'FAIL 3rd free site search allowed: %', r; end if;
  -- Monthly kinds count on the 1st of the month.
  if not exists (select 1 from public.usage_daily where user_id = x and kind = 'site_search' and day = month_start and used = 2) then
    raise exception 'FAIL monthly row not on the 1st';
  end if;

  -- A Family payer with no household yet: their own pool.
  insert into public.user_plans (user_id, plan) values (p, 'family');
  r := public.plan_status(p);
  if r->>'plan' <> 'family' or r->>'source' <> 'own' or (r->>'pool')::uuid <> p then raise exception 'FAIL payer alone: %', r; end if;

  -- The household: p first, then m1..m6, and m2 has their own Individual plan.
  insert into public.households (name, invite_code, created_by) values ('Home', 'FAMTST', p) returning id into hid;
  insert into public.household_members (household_id, user_id, joined_at) values
    (hid, p,  now() - interval '10 days'),
    (hid, m1, now() - interval '9 days'),
    (hid, m2, now() - interval '8 days'),
    (hid, '00000000-0000-0000-0000-0000000000a3', now() - interval '7 days'),
    (hid, '00000000-0000-0000-0000-0000000000a4', now() - interval '6 days'),
    (hid, m5, now() - interval '5 days'),
    (hid, m6, now() - interval '4 days');
  insert into public.user_plans (user_id, plan) values (m2, 'paid');

  r := public.plan_status(m1);
  if r->>'plan' <> 'family' or r->>'source' <> 'household' or (r->>'pool')::uuid <> p or (r->>'payer')::uuid <> p then raise exception 'FAIL m1 covered: %', r; end if;
  r := public.plan_status(m5);
  if r->>'plan' <> 'family' then raise exception 'FAIL m5 (6th person) covered: %', r; end if;
  r := public.plan_status(m6);
  if r->>'plan' <> 'free' then raise exception 'FAIL m6 (7th person) should not be covered: %', r; end if;
  -- Their own Individual plan comes first.
  r := public.plan_status(m2);
  if r->>'plan' <> 'paid' or r->>'source' <> 'own' or (r->>'pool')::uuid <> m2 then raise exception 'FAIL m2 own plan: %', r; end if;

  -- One shared allowance: 30 AI requests a day between everyone covered.
  r := public.use_quota(m1, 'ai', 20);
  if not (r->>'allowed')::boolean or (r->>'used')::int <> 20 or (r->>'limit')::int <> 30 or not (r->>'shared')::boolean then raise exception 'FAIL m1 take: %', r; end if;
  r := public.use_quota(p, 'ai', 10);
  if not (r->>'allowed')::boolean or (r->>'used')::int <> 30 then raise exception 'FAIL payer shares the pool: %', r; end if;
  r := public.use_quota(m3, 'ai', 1);
  if (r->>'allowed')::boolean or (r->>'used')::int <> 30 then raise exception 'FAIL pool full: %', r; end if;
  -- Use is counted on the payer's row only.
  if exists (select 1 from public.usage_daily where user_id in (m1, m3) and kind = 'ai') then raise exception 'FAIL members got their own rows'; end if;
  -- A refund goes back to the pool.
  r := public.use_quota(m1, 'ai', -1);
  if (r->>'used')::int <> 29 then raise exception 'FAIL refund to pool: %', r; end if;
  -- m2's own plan and m6's free plan aren't touched by the pool.
  r := public.use_quota(m2, 'ai', 1);
  if not (r->>'allowed')::boolean or (r->>'limit')::int <> 15 or (r->>'used')::int <> 1 then raise exception 'FAIL m2 own pool: %', r; end if;
  r := public.use_quota(m6, 'ai', 1);
  if not (r->>'allowed')::boolean or (r->>'limit')::int <> 3 then raise exception 'FAIL m6 free: %', r; end if;
  -- Monthly site searches are shared too.
  r := public.use_quota(m1, 'site_search', 15);
  if not (r->>'allowed')::boolean or r->>'period' <> 'month' then raise exception 'FAIL family site searches: %', r; end if;
  r := public.use_quota(p, 'site_search', 1);
  if (r->>'allowed')::boolean then raise exception 'FAIL 16th family site search allowed: %', r; end if;

  -- When the Family plan lapses, members go back to their own plan.
  update public.user_plans set paid_until = now() - interval '1 hour' where user_id = p;
  r := public.plan_status(m1);
  if r->>'plan' <> 'free' or (r->>'pool')::uuid <> m1 then raise exception 'FAIL lapsed family: %', r; end if;
  r := public.plan_status(p);
  if r->>'plan' <> 'free' then raise exception 'FAIL lapsed payer: %', r; end if;
  -- A free week from an invite still counts as paid.
  insert into public.referral_rewards (user_id, bonus_until, weeks) values (m1, now() + interval '3 days', 1);
  r := public.plan_status(m1);
  if r->>'plan' <> 'paid' or r->>'source' <> 'invite' then raise exception 'FAIL invite week: %', r; end if;
  delete from public.referral_rewards;
  update public.user_plans set paid_until = null where user_id = p;

  -- Renewed: m1 is covered again.
  if (public.plan_status(m1)->>'pool')::uuid <> p then raise exception 'FAIL m1 back on family'; end if;

  -- Unknown kinds are still an error.
  begin
    perform public.use_quota(m1, 'nope', 1);
    raise exception 'FAIL unknown kind accepted';
  exception when sqlstate '22023' then null;
  end;
end $$;
reset role;

-- People can't call plan_status or use_quota, but can call my_plan for themselves.
set role authenticated;
select set_config('test.uid', '00000000-0000-0000-0000-0000000000a1', false);
do $$
declare r jsonb;
begin
  begin
    perform public.plan_status('00000000-0000-0000-0000-0000000000a1');
    raise exception 'FAIL: a signed-in user could call plan_status';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.use_quota('00000000-0000-0000-0000-0000000000a1', 'ai', -30);
    raise exception 'FAIL: a signed-in user could call use_quota';
  exception when insufficient_privilege then null;
  end;

  r := public.my_plan();
  if r->>'plan' <> 'family' or r->>'source' <> 'household' then raise exception 'FAIL my_plan plan: %', r; end if;
  if (r->'family'->>'is_payer')::boolean or (r->'family'->>'people')::int <> 6 or (r->'family'->>'max_people')::int <> 6 then
    raise exception 'FAIL my_plan family: %', r;
  end if;
  if not exists (select 1 from jsonb_array_elements(r->'usage') u where u->>'kind' = 'ai' and (u->>'used')::int = 29 and (u->>'limit')::int = 30 and u->>'period' = 'day') then
    raise exception 'FAIL my_plan usage: %', r;
  end if;
  if not exists (select 1 from jsonb_array_elements(r->'usage') u where u->>'kind' = 'site_search' and (u->>'used')::int = 15 and u->>'period' = 'month') then
    raise exception 'FAIL my_plan monthly usage: %', r;
  end if;
  if r::text like '%00000000-0000-0000-0000-0000000000a0%' then raise exception 'FAIL my_plan leaks the payer id: %', r; end if;
end $$;

select set_config('test.uid', '00000000-0000-0000-0000-0000000000ff', false);
do $$
declare r jsonb := public.my_plan();
begin
  if r->>'plan' <> 'free' or r ? 'family' then raise exception 'FAIL my_plan free: %', r; end if;
  if not exists (select 1 from jsonb_array_elements(r->'usage') u where u->>'kind' = 'site_search' and (u->>'used')::int = 2 and (u->>'limit')::int = 2) then
    raise exception 'FAIL my_plan free usage: %', r;
  end if;
end $$;

select set_config('test.uid', '', false);
do $$ begin
  begin
    perform public.my_plan();
    raise exception 'FAIL: my_plan without signing in';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Paid time from the admin (plan_grants, from 0016_admin_controls.sql). Everything above
-- ran without that table; here it's the real one if that migration ran, or a stand-in.
create table if not exists public.plan_grants (user_id uuid primary key, paid_until timestamptz not null);
grant select, insert, update, delete on public.plan_grants to service_role;
delete from public.plan_grants;

set role service_role;
do $$
declare
  x  uuid := '00000000-0000-0000-0000-0000000000ff';
  m1 uuid := '00000000-0000-0000-0000-0000000000a1';
  r  jsonb;
begin
  insert into public.plan_grants (user_id, paid_until) values (x, now() + interval '7 days');
  r := public.plan_status(x);
  if r->>'plan' <> 'paid' or r->>'source' <> 'gift' or (r->>'pool')::uuid <> x then raise exception 'FAIL gift: %', r; end if;
  r := public.use_quota(x, 'ai', 0);
  if r->>'plan' <> 'paid' or (r->>'limit')::int <> 15 or (r->>'shared')::boolean then raise exception 'FAIL gift allowance: %', r; end if;

  -- Ended: free again.
  update public.plan_grants set paid_until = now() - interval '1 minute' where user_id = x;
  if public.plan_status(x)->>'plan' <> 'free' then raise exception 'FAIL ended gift'; end if;

  -- Covered by the household's Family plan: the shared allowance wins over a gift.
  insert into public.plan_grants (user_id, paid_until) values (m1, now() + interval '7 days');
  r := public.plan_status(m1);
  if r->>'plan' <> 'family' or r->>'source' <> 'household' then raise exception 'FAIL gift inside a family: %', r; end if;
  delete from public.plan_grants;
end $$;
reset role;

select set_config('test.uid', '00000000-0000-0000-0000-0000000000ff', false);
insert into public.plan_grants (user_id, paid_until) values ('00000000-0000-0000-0000-0000000000ff', now() + interval '7 days');
set role authenticated;
do $$
declare r jsonb := public.my_plan();
begin
  if r->>'plan' <> 'paid' or r->>'source' <> 'gift' then raise exception 'FAIL my_plan gift: %', r; end if;
end $$;
reset role;
select set_config('test.uid', '', false);
delete from public.plan_grants;

select 'family plan tests passed';
