-- FridgeChef: Invite a friend (referral links). Both people get a free week of
-- the paid plan when a new friend signs up through your link.
-- Run once in the Supabase SQL Editor (safe to run again).
--
-- Follows 0011 (meal plan cooks) by number only: it doesn't depend on it, so
-- running it before or after 0011 is fine. It does need 0004_usage_limits.sql
-- (user_plans, plan_limits, use_quota), because it teaches use_quota about the
-- free weeks.
--
-- Who writes what:
-- - Only the server writes here (netlify/functions/referral.mts, with the
--   project's secret key). People can read their own invite code, their own
--   free-week row, and the redemptions they're part of. No one can write
--   through the app's anon key.
-- - Free weeks live in referral_rewards.bonus_until, NOT in user_plans.paid_until:
--   the Stripe webhook rewrites user_plans on every subscription event and would
--   wipe them. "Paid" now means: user_plans says paid OR bonus_until is in the future.
--
-- Change the rules: the numbers are arguments to redeem_referral(), passed by
-- the server (server/referral.ts, REFERRAL_RULES). Defaults: 7 free days each,
-- invitee account at most 7 days old, at most 10 rewarded invites per referrer
-- per year (after that the friend still gets their week; the referrer doesn't).

-- Each person's invite code (lower-case letters and digits, no look-alikes).
create table if not exists public.referral_codes (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  code       text not null unique check (code ~ '^[a-z0-9]{6,20}$'),
  created_at timestamptz not null default now()
);

-- One row per invitee: you can only ever use one invite, and only once.
create table if not exists public.referral_redemptions (
  invitee_id        uuid primary key references auth.users (id) on delete cascade,
  referrer_id       uuid not null references auth.users (id) on delete cascade,
  code              text not null,
  -- False when the referrer had already hit the yearly cap (the friend still got their week).
  referrer_rewarded boolean not null default true,
  redeemed_at       timestamptz not null default now(),
  constraint referral_not_self check (invitee_id <> referrer_id)
);
create index if not exists referral_redemptions_referrer on public.referral_redemptions (referrer_id, redeemed_at);

-- Free paid-plan time earned through invites. Weeks stack: each one is added
-- after the end of the current free time (or from now, if it's over).
create table if not exists public.referral_rewards (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  bonus_until timestamptz not null,
  weeks       integer not null default 0 check (weeks >= 0),
  updated_at  timestamptz not null default now()
);
create index if not exists referral_rewards_bonus_until on public.referral_rewards (bonus_until);

alter table public.referral_codes enable row level security;
alter table public.referral_redemptions enable row level security;
alter table public.referral_rewards enable row level security;

drop policy if exists referral_codes_read_own on public.referral_codes;
create policy referral_codes_read_own on public.referral_codes
  for select to authenticated using (user_id = auth.uid());
drop policy if exists referral_redemptions_read_own on public.referral_redemptions;
create policy referral_redemptions_read_own on public.referral_redemptions
  for select to authenticated using (invitee_id = auth.uid() or referrer_id = auth.uid());
drop policy if exists referral_rewards_read_own on public.referral_rewards;
create policy referral_rewards_read_own on public.referral_rewards
  for select to authenticated using (user_id = auth.uid());

revoke all on public.referral_codes, public.referral_redemptions, public.referral_rewards from anon, authenticated;
grant select on public.referral_codes, public.referral_redemptions, public.referral_rewards to authenticated;
grant select, insert, update, delete on public.referral_codes, public.referral_redemptions, public.referral_rewards to service_role;

-- Redeem an invite, all in one transaction. The server checks the same rules
-- first (to give a friendly message); this is the final word, and it's what
-- makes the yearly cap and "only once" hold when two requests race.
-- Returns {status, bonus_until?, referrer_rewarded?}; status is one of
-- redeemed, already_redeemed, used_another, unknown_code, own_code,
-- unknown_user, account_too_old, email_unconfirmed.
create or replace function public.redeem_referral(
  p_invitee uuid,
  p_code text,
  p_bonus_days integer default 7,
  p_max_per_year integer default 10,
  p_max_account_age_days integer default 7
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code      text := lower(trim(p_code));
  v_referrer  uuid;
  v_prev_code text;
  v_created   timestamptz;
  v_confirmed timestamptz;
  v_rewarded  integer;
  v_reward_referrer boolean;
  v_until     timestamptz;
  v_bonus     interval := make_interval(days => greatest(p_bonus_days, 0));
begin
  -- Redeeming twice does nothing extra.
  select r.code into v_prev_code from public.referral_redemptions r where r.invitee_id = p_invitee;
  if found then
    return jsonb_build_object('status', case when v_prev_code = v_code then 'already_redeemed' else 'used_another' end);
  end if;

  select rc.user_id into v_referrer from public.referral_codes rc where rc.code = v_code;
  if v_referrer is null then
    return jsonb_build_object('status', 'unknown_code');
  end if;
  if v_referrer = p_invitee then
    return jsonb_build_object('status', 'own_code');
  end if;

  select u.created_at, u.email_confirmed_at into v_created, v_confirmed from auth.users u where u.id = p_invitee;
  if not found then
    return jsonb_build_object('status', 'unknown_user');
  end if;
  if v_created < now() - make_interval(days => p_max_account_age_days) then
    return jsonb_build_object('status', 'account_too_old');
  end if;
  if v_confirmed is null then
    return jsonb_build_object('status', 'email_unconfirmed');
  end if;

  -- One redemption per referrer at a time, so the cap can't be raced past.
  perform pg_advisory_xact_lock(hashtextextended('referral:' || v_referrer::text, 0));
  select count(*) into v_rewarded
    from public.referral_redemptions r
   where r.referrer_id = v_referrer and r.referrer_rewarded and r.redeemed_at > now() - interval '1 year';
  v_reward_referrer := v_rewarded < p_max_per_year;

  insert into public.referral_redemptions (invitee_id, referrer_id, code, referrer_rewarded)
    values (p_invitee, v_referrer, v_code, v_reward_referrer)
  on conflict (invitee_id) do nothing;
  if not found then
    -- Another request for the same person got there first.
    return jsonb_build_object('status', 'already_redeemed');
  end if;

  insert into public.referral_rewards as rr (user_id, bonus_until, weeks)
    values (p_invitee, now() + v_bonus, 1)
  on conflict (user_id) do update
    set bonus_until = greatest(rr.bonus_until, now()) + v_bonus, weeks = rr.weeks + 1, updated_at = now()
  returning rr.bonus_until into v_until;

  if v_reward_referrer then
    insert into public.referral_rewards as rr (user_id, bonus_until, weeks)
      values (v_referrer, now() + v_bonus, 1)
    on conflict (user_id) do update
      set bonus_until = greatest(rr.bonus_until, now()) + v_bonus, weeks = rr.weeks + 1, updated_at = now();
  end if;

  return jsonb_build_object('status', 'redeemed', 'bonus_until', v_until, 'referrer_rewarded', v_reward_referrer);
end;
$$;

revoke execute on function public.redeem_referral(uuid, text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.redeem_referral(uuid, text, integer, integer, integer) to service_role;

-- Same as 0004's use_quota, except a free week from an invite counts as paid.
-- (If you change use_quota again later, keep the referral_rewards check.)
-- 0014_family_plan.sql replaces this version. Once it has, running this file again
-- leaves 0014's in place.
do $guard$
begin
  -- 0014's version (Family plans, monthly allowances) is in place: keep it.
  if to_regprocedure('public.plan_status(uuid)') is not null then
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
  if v_plan = 'free' and exists (
    select 1 from public.referral_rewards rr where rr.user_id = p_user and rr.bonus_until > now()
  ) then
    v_plan := 'paid';
  end if;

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
