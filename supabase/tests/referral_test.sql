-- Invite a friend: redeem_referral() rules, the yearly cap, free weeks in
-- use_quota, and row-level security. Run after auth_stub.sql, 0004 and 0012:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0004_usage_limits.sql -f ../migrations/0012_referrals.sql -f referral_test.sql

-- The stub's auth.users is minimal; Supabase's has these columns.
alter table auth.users add column if not exists created_at timestamptz not null default now();
alter table auth.users add column if not exists email_confirmed_at timestamptz;

delete from public.referral_rewards;
delete from public.referral_redemptions;
delete from public.referral_codes;
delete from public.usage_daily;
delete from public.user_plans;

insert into auth.users (id, created_at, email_confirmed_at) values
  ('a1111111-0000-0000-0000-000000000001', now() - interval '100 days', now() - interval '100 days'), -- Alice, referrer
  ('b2222222-0000-0000-0000-000000000002', now() - interval '1 day', now() - interval '1 day'),       -- Bob, new friend
  ('c3333333-0000-0000-0000-000000000003', now() - interval '30 days', now() - interval '30 days'),   -- Carol, old account
  ('d4444444-0000-0000-0000-000000000004', now(), null)                                               -- Dan, unconfirmed
on conflict (id) do update set created_at = excluded.created_at, email_confirmed_at = excluded.email_confirmed_at;
insert into public.referral_codes (user_id, code) values ('a1111111-0000-0000-0000-000000000001', 'alicecode2');

-- People can't redeem or write rewards themselves.
set role authenticated;
select set_config('test.uid', 'b2222222-0000-0000-0000-000000000002', false);
do $$ begin
  begin
    perform public.redeem_referral('b2222222-0000-0000-0000-000000000002', 'alicecode2');
    raise exception 'FAIL: a signed-in user could call redeem_referral';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.referral_rewards (user_id, bonus_until) values ('b2222222-0000-0000-0000-000000000002', now() + interval '1 year');
    raise exception 'FAIL: a signed-in user could give themselves free time';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role service_role;
do $$
declare
  r jsonb;
  a uuid := 'a1111111-0000-0000-0000-000000000001';
  b uuid := 'b2222222-0000-0000-0000-000000000002';
  n int;
begin
  if public.use_quota(b, 'ai', 0)->>'plan' <> 'free' then raise exception 'FAIL: Bob paid before redeeming'; end if;

  r := public.redeem_referral(b, 'AliceCode2');
  if r->>'status' <> 'redeemed' or not (r->>'referrer_rewarded')::boolean then raise exception 'FAIL redeem: %', r; end if;
  -- Idempotent: again gives nothing extra.
  r := public.redeem_referral(b, 'alicecode2');
  if r->>'status' <> 'already_redeemed' then raise exception 'FAIL repeat: %', r; end if;
  select weeks into n from public.referral_rewards where user_id = a;
  if n <> 1 then raise exception 'FAIL: Alice has % weeks after a repeat', n; end if;

  if public.redeem_referral(a, 'alicecode2')->>'status' <> 'own_code' then raise exception 'FAIL: own code accepted'; end if;
  if public.redeem_referral('c3333333-0000-0000-0000-000000000003', 'alicecode2')->>'status' <> 'account_too_old' then raise exception 'FAIL: old account accepted'; end if;
  if public.redeem_referral('d4444444-0000-0000-0000-000000000004', 'alicecode2')->>'status' <> 'email_unconfirmed' then raise exception 'FAIL: unconfirmed email accepted'; end if;
  if public.redeem_referral('d4444444-0000-0000-0000-000000000004', 'nobodycode')->>'status' <> 'unknown_code' then raise exception 'FAIL: unknown code accepted'; end if;

  -- A free week counts as paid in the daily limits, and lives outside user_plans.
  r := public.use_quota(b, 'ai', 0);
  if r->>'plan' <> 'paid' or (r->>'limit')::int <> 200 then raise exception 'FAIL: free week not paid: %', r; end if;
  if exists (select 1 from public.user_plans where user_id = b) then raise exception 'FAIL: wrote user_plans'; end if;
  -- An expired week is free again.
  update public.referral_rewards set bonus_until = now() - interval '1 minute' where user_id = b;
  if public.use_quota(b, 'ai', 0)->>'plan' <> 'free' then raise exception 'FAIL: expired week still paid'; end if;
end $$;
reset role;

-- The yearly cap (2 here): friends 2 and 3 still get a week; Alice stops at 2 weeks total.
insert into auth.users (id, created_at, email_confirmed_at)
  select ('e000000' || g || '-0000-0000-0000-00000000000' || g)::uuid, now(), now() from generate_series(1, 3) g
on conflict (id) do nothing;
set role service_role;
do $$
declare n int; r jsonb;
begin
  for g in 1..3 loop
    r := public.redeem_referral(('e000000' || g || '-0000-0000-0000-00000000000' || g)::uuid, 'alicecode2', 7, 2);
    if r->>'status' <> 'redeemed' then raise exception 'FAIL cap redeem %: %', g, r; end if;
    if (r->>'referrer_rewarded')::boolean <> (g = 1) then raise exception 'FAIL cap %: %', g, r; end if;
  end loop;
  select weeks into n from public.referral_rewards where user_id = 'a1111111-0000-0000-0000-000000000001';
  if n <> 2 then raise exception 'FAIL: Alice has % weeks, expected 2', n; end if;
  -- Stacked: two weeks from now.
  if not exists (select 1 from public.referral_rewards where user_id = 'a1111111-0000-0000-0000-000000000001' and bonus_until > now() + interval '13 days') then
    raise exception 'FAIL: weeks did not stack';
  end if;
end $$;
reset role;

-- Row-level security: you see your own code, rewards and redemptions only.
set role authenticated;
select set_config('test.uid', 'b2222222-0000-0000-0000-000000000002', false);
do $$ begin
  if (select count(*) from public.referral_codes) <> 0 then raise exception 'FAIL: Bob sees others'' codes'; end if;
  if (select count(*) from public.referral_rewards) <> 1 then raise exception 'FAIL: Bob sees others'' rewards'; end if;
  if (select count(*) from public.referral_redemptions) <> 1 then raise exception 'FAIL: Bob sees others'' redemptions'; end if;
end $$;
select set_config('test.uid', 'a1111111-0000-0000-0000-000000000001', false);
do $$ begin
  if (select count(*) from public.referral_codes) <> 1 then raise exception 'FAIL: Alice can''t see her code'; end if;
  if (select count(*) from public.referral_redemptions) <> 4 then raise exception 'FAIL: Alice should see the 4 friends who joined'; end if;
end $$;
reset role;

select 'referral tests passed' as result;
