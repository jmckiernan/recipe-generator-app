-- Admin controls (0013): who may use the admin tools, the activity log, paid time
-- from the admin, resetting today's limits, and the daily AI total.
-- Run after auth_stub.sql and migrations 0001–0013, in order:
--   psql -v ON_ERROR_STOP=1 -d fc_test -f auth_stub.sql -f ../migrations/0001_household.sql … -f ../migrations/0013_admin_controls.sql -f admin_controls_test.sql
-- (README, "Checks", has the full command.)

-- The stub's auth.users is minimal; Supabase's has these columns.
alter table auth.users add column if not exists created_at timestamptz not null default now();
alter table auth.users add column if not exists email_confirmed_at timestamptz;
alter table auth.users add column if not exists last_sign_in_at timestamptz;

delete from public.admin_activity;
delete from public.plan_grants;
delete from public.usage_daily;
delete from public.user_plans;
delete from public.referral_rewards;
delete from public.app_admins;

insert into auth.users (id, email, created_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner@example.com', now() - interval '300 days'),   -- the admin
  ('b0000000-0000-0000-0000-00000000000b', 'bea@example.com', now() - interval '20 days'),      -- free
  ('c0000000-0000-0000-0000-00000000000c', 'cal@example.com', now() - interval '10 days'),      -- paid (user_plans)
  ('d0000000-0000-0000-0000-00000000000d', 'dee_100%@example.com', now() - interval '1 day')    -- free week from an invite
on conflict (id) do update set email = excluded.email, created_at = excluded.created_at;
insert into public.app_admins (user_id) values ('a0000000-0000-0000-0000-00000000000a');
insert into public.user_plans (user_id, plan) values ('c0000000-0000-0000-0000-00000000000c', 'paid');
insert into public.referral_rewards (user_id, bonus_until, weeks) values ('d0000000-0000-0000-0000-00000000000d', now() + interval '5 days', 1);

-- ---------- Not an admin: refused everywhere ----------

set role authenticated;
select set_config('test.uid', 'b0000000-0000-0000-0000-00000000000b', false);
do $$
declare n int;
begin
  begin
    perform public.admin_find_users('');
    raise exception 'FAIL: a non-admin could search people';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_user_detail('b0000000-0000-0000-0000-00000000000b');
    raise exception 'FAIL: a non-admin could read an account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_gift_paid('b0000000-0000-0000-0000-00000000000b', 365, 'free year for me');
    raise exception 'FAIL: a non-admin gave themselves paid time';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_end_gift('b0000000-0000-0000-0000-00000000000b');
    raise exception 'FAIL: a non-admin could end paid time';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_end_invite_time('d0000000-0000-0000-0000-00000000000d');
    raise exception 'FAIL: a non-admin could end an invite week';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_reset_usage('b0000000-0000-0000-0000-00000000000b');
    raise exception 'FAIL: a non-admin could reset their limits';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_activity_log();
    raise exception 'FAIL: a non-admin could read the activity log';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.admin_activity;
    raise exception 'FAIL: a non-admin could read admin_activity';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.ai_requests_today();
    raise exception 'FAIL: a signed-in user could call ai_requests_today';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.paid_reason('b0000000-0000-0000-0000-00000000000b');
    raise exception 'FAIL: a signed-in user could call paid_reason';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_log('setting', null, '{}');
    raise exception 'FAIL: a signed-in user could write the log';
  exception when insufficient_privilege then null;
  end;
  -- Daily limits: the update matches nothing, the insert is refused.
  update public.plan_limits set daily_limit = 9999 where plan = 'free' and kind = 'ai';
  get diagnostics n = row_count;
  assert n = 0, 'FAIL: a non-admin changed a daily limit';
  begin
    insert into public.plan_limits (plan, kind, daily_limit) values ('free', 'something', 5);
    raise exception 'FAIL: a non-admin added a daily limit';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role anon;
select set_config('test.uid', '', false);
do $$ begin
  begin
    perform public.admin_find_users('');
    raise exception 'FAIL: signed out could search people';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ---------- The admin: daily limits and settings are logged ----------

set role authenticated;
select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$
declare
  n int;
  e record;
begin
  update public.plan_limits set daily_limit = 30 where plan = 'free' and kind = 'ai';
  get diagnostics n = row_count;
  assert n = 1, 'FAIL: the admin could not change a daily limit';
  -- The same number again changes nothing and logs nothing.
  update public.plan_limits set daily_limit = 30 where plan = 'free' and kind = 'ai';
  begin
    update public.plan_limits set daily_limit = 200000 where plan = 'free' and kind = 'ai';
    raise exception 'FAIL: a daily limit over 100000 was saved';
  exception when check_violation then null;
  end;

  update public.app_settings set value = '5' where key = 'ai_offer_min_good_matches';
  update public.app_settings set value = '5' where key = 'ai_offer_min_good_matches';
  insert into public.app_settings (key, value) values ('trial_days', '14');
end $$;
reset role;

do $$
declare e record;
begin
  assert (select count(*) from public.admin_activity) = 3, format('FAIL: expected 3 log entries, got %s', (select count(*) from public.admin_activity));
  select * into e from public.admin_activity where action = 'plan_limit';
  assert e.actor_id = 'a0000000-0000-0000-0000-00000000000a', 'FAIL: limit change not stamped with the admin';
  assert e.detail = '{"plan": "free", "kind": "ai", "old": 20, "new": 30}'::jsonb, format('FAIL: limit detail %s', e.detail);
  select * into e from public.admin_activity where action = 'setting' and detail ->> 'key' = 'ai_offer_min_good_matches';
  assert e.detail -> 'old' = '3'::jsonb and e.detail -> 'new' = '5'::jsonb, format('FAIL: setting detail %s', e.detail);
  select * into e from public.admin_activity where action = 'setting' and detail ->> 'key' = 'trial_days';
  assert e.detail -> 'old' = 'null'::jsonb and e.detail -> 'new' = '14'::jsonb, format('FAIL: new setting detail %s', e.detail);
end $$;

-- A change in the SQL Editor is logged with no name.
select set_config('test.uid', '', false);
update public.app_settings set value = '4' where key = 'ai_offer_min_good_matches';
do $$ begin
  assert (select actor_id from public.admin_activity order by id desc limit 1) is null, 'FAIL: SQL Editor change has an actor';
end $$;

-- ---------- Finding people ----------

set role authenticated;
select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$
declare r jsonb;
begin
  r := public.admin_find_users('');
  assert jsonb_array_length(r) = 4, format('FAIL: newest list %s', r);
  assert r -> 0 ->> 'email' = 'dee_100%@example.com', 'FAIL: newest first';
  assert r -> 0 ->> 'paid_reason' = 'invite', 'FAIL: invite week shows as paid';

  r := public.admin_find_users('  BEA@');
  assert jsonb_array_length(r) = 1 and r -> 0 ->> 'email' = 'bea@example.com', format('FAIL: search by email %s', r);
  assert r -> 0 -> 'paid_reason' = 'null'::jsonb, 'FAIL: bea is free';

  r := public.admin_find_users('example.com');
  assert jsonb_array_length(r) = 4, 'FAIL: partial match';

  -- % and _ are plain characters, not wildcards.
  r := public.admin_find_users('%');
  assert jsonb_array_length(r) = 1 and r -> 0 ->> 'email' = 'dee_100%@example.com', format('FAIL: %% search %s', r);
  r := public.admin_find_users('e_1');
  assert jsonb_array_length(r) = 1, format('FAIL: _ search %s', r);

  r := public.admin_find_users('c0000000-0000-0000-0000-00000000000c');
  assert jsonb_array_length(r) = 1 and r -> 0 ->> 'paid_reason' = 'plan', format('FAIL: search by id %s', r);

  r := public.admin_find_users('nobody-here');
  assert r = '[]'::jsonb, 'FAIL: no match is an empty list';
end $$;
reset role;

-- ---------- Paid time from the admin ----------

set role authenticated;
select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$
declare
  r jsonb;
  until1 timestamptz;
  until2 timestamptz;
begin
  begin
    perform public.admin_gift_paid('b0000000-0000-0000-0000-00000000000b', 0);
    raise exception 'FAIL: 0 days accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_gift_paid('b0000000-0000-0000-0000-00000000000b', 3651);
    raise exception 'FAIL: over 10 years accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_gift_paid('e0000000-0000-0000-0000-00000000000e', 7);
    raise exception 'FAIL: paid time for an account that does not exist';
  exception when invalid_parameter_value then null;
  end;

  r := public.admin_gift_paid('b0000000-0000-0000-0000-00000000000b', 30, '  sorry about the outage  ');
  until1 := (r ->> 'paid_until')::timestamptz;
  assert until1 between now() + interval '30 days' - interval '1 minute' and now() + interval '30 days' + interval '1 minute', format('FAIL: 30 days %s', r);
  -- More time is added after the end of the time already given.
  r := public.admin_gift_paid('b0000000-0000-0000-0000-00000000000b', 7);
  until2 := (r ->> 'paid_until')::timestamptz;
  assert until2 = until1 + interval '7 days', format('FAIL: stacking %s vs %s', until2, until1);
end $$;
reset role;

do $$
declare g record;
begin
  select * into g from public.plan_grants where user_id = 'b0000000-0000-0000-0000-00000000000b';
  assert g.note = 'sorry about the outage', format('FAIL: a blank note kept the old one (%s)', g.note);
  assert g.granted_by = 'a0000000-0000-0000-0000-00000000000a', 'FAIL: granted_by';
  assert public.paid_reason('b0000000-0000-0000-0000-00000000000b') = 'gift', 'FAIL: gift counts as paid';
  assert (public.use_quota('b0000000-0000-0000-0000-00000000000b', 'ai', 0) ->> 'plan') = 'paid', 'FAIL: use_quota sees the gift';
  assert (public.use_quota('b0000000-0000-0000-0000-00000000000b', 'ai', 0) ->> 'limit')::int = 200, 'FAIL: paid limit applies';
  assert (select count(*) from public.admin_activity where action = 'gift_paid' and target_user = 'b0000000-0000-0000-0000-00000000000b') = 2, 'FAIL: both gifts logged';
end $$;

-- The person sees when their paid time ends, but not the admin's note.
set role authenticated;
select set_config('test.uid', 'b0000000-0000-0000-0000-00000000000b', false);
do $$ begin
  assert (select count(*) from public.plan_grants where paid_until > now()) = 1, 'FAIL: bea reads her own paid time';
  begin
    perform note from public.plan_grants;
    raise exception 'FAIL: bea could read the admin note';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('test.uid', 'c0000000-0000-0000-0000-00000000000c', false);
do $$ begin
  assert (select count(*) from public.plan_grants) = 0, 'FAIL: cal sees bea''s paid time';
end $$;
reset role;

-- Ending it early.
set role authenticated;
select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$ begin
  assert public.admin_end_gift('b0000000-0000-0000-0000-00000000000b') = '{"ended": true}'::jsonb, 'FAIL: end gift';
  assert public.admin_end_gift('b0000000-0000-0000-0000-00000000000b') = '{"ended": false}'::jsonb, 'FAIL: ending twice';
  assert public.admin_end_invite_time('d0000000-0000-0000-0000-00000000000d') = '{"ended": true}'::jsonb, 'FAIL: end invite week';
  assert public.admin_end_invite_time('b0000000-0000-0000-0000-00000000000b') = '{"ended": false}'::jsonb, 'FAIL: no invite week to end';
end $$;
reset role;

do $$ begin
  assert public.paid_reason('b0000000-0000-0000-0000-00000000000b') is null, 'FAIL: bea is free again';
  assert public.paid_reason('d0000000-0000-0000-0000-00000000000d') is null, 'FAIL: dee is free again';
  assert public.paid_reason('c0000000-0000-0000-0000-00000000000c') = 'plan', 'FAIL: cal is paid through user_plans';
  assert (public.use_quota('b0000000-0000-0000-0000-00000000000b', 'ai', 0) ->> 'plan') = 'free', 'FAIL: use_quota back to free';
end $$;

-- ---------- Resetting today's limits ----------

do $$ begin
  perform public.use_quota('b0000000-0000-0000-0000-00000000000b', 'ai', 3);
  perform public.use_quota('b0000000-0000-0000-0000-00000000000b', 'youtube_search', 2);
  perform public.use_quota('c0000000-0000-0000-0000-00000000000c', 'ai', 5);
  assert public.ai_requests_today() = 8, format('FAIL: today''s AI total %s', public.ai_requests_today());
end $$;

set role authenticated;
select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$
declare r jsonb;
begin
  r := public.admin_reset_usage('b0000000-0000-0000-0000-00000000000b', 'ai');
  assert r = '{"cleared": [{"kind": "ai", "used": 3}]}'::jsonb, format('FAIL: reset AI %s', r);
end $$;
reset role;

do $$
declare q jsonb;
begin
  q := public.use_quota('b0000000-0000-0000-0000-00000000000b', 'ai', 0);
  assert (q ->> 'used')::int = 0, format('FAIL: AI use after the reset %s', q);
  assert (public.use_quota('b0000000-0000-0000-0000-00000000000b', 'youtube_search', 0) ->> 'used')::int = 2, 'FAIL: YouTube untouched';
  -- The reset use still counts in the day's total.
  perform public.use_quota('b0000000-0000-0000-0000-00000000000b', 'ai', 1);
  assert public.ai_requests_today() = 9, format('FAIL: total after reset %s', public.ai_requests_today());
end $$;

set role authenticated;
select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$
declare r jsonb;
begin
  -- Everything, a second time: the reset row adds up.
  r := public.admin_reset_usage('b0000000-0000-0000-0000-00000000000b');
  assert jsonb_array_length(r -> 'cleared') = 2, format('FAIL: reset all %s', r);
end $$;
reset role;

do $$ begin
  assert (select used from public.usage_daily where user_id = 'b0000000-0000-0000-0000-00000000000b' and kind = 'ai_reset') = 4, 'FAIL: ai_reset adds up';
  assert (select used from public.usage_daily where user_id = 'b0000000-0000-0000-0000-00000000000b' and kind = 'youtube_search_reset') = 2, 'FAIL: youtube reset';
  assert public.ai_requests_today() = 9, 'FAIL: total unchanged by a reset';
end $$;

-- ---------- Reading an account and the log ----------

set role authenticated;
select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$
declare
  d jsonb;
  log jsonb;
  older jsonb;
begin
  d := public.admin_user_detail('b0000000-0000-0000-0000-00000000000b');
  assert d ->> 'email' = 'bea@example.com', 'FAIL: detail email';
  assert d -> 'paid_reason' = 'null'::jsonb, 'FAIL: detail paid_reason';
  assert d -> 'gift' ->> 'note' = 'sorry about the outage', format('FAIL: detail gift %s', d -> 'gift');
  assert d -> 'gift' ->> 'granted_by_email' = 'owner@example.com', 'FAIL: detail gift by';
  assert (d ->> 'ai_last_30_days')::int = 4, format('FAIL: ai_last_30_days %s', d ->> 'ai_last_30_days');
  assert jsonb_array_length(d -> 'usage_today') = 2, format('FAIL: usage_today %s', d -> 'usage_today');
  assert jsonb_array_length(d -> 'activity') = 5, format('FAIL: activity about bea %s', jsonb_array_length(d -> 'activity'));
  assert d -> 'activity' -> 0 ->> 'action' = 'reset_usage', 'FAIL: newest first';
  assert d -> 'activity' -> 0 ->> 'actor_email' = 'owner@example.com', 'FAIL: actor email';
  assert d -> 'household' = 'null'::jsonb, 'FAIL: no household';
  assert (d -> 'is_admin')::boolean = false, 'FAIL: bea is not an admin';
  assert public.admin_user_detail('e0000000-0000-0000-0000-00000000000e') is null, 'FAIL: unknown account';

  log := public.admin_activity_log(3);
  assert jsonb_array_length(log) = 3, 'FAIL: page size';
  assert log -> 0 ->> 'action' = 'reset_usage' and log -> 0 ->> 'target_email' = 'bea@example.com', format('FAIL: newest entry %s', log -> 0);
  older := public.admin_activity_log(50, (log -> 2 ->> 'id')::bigint);
  -- (Even the admin reads the log only through admin_activity_log.)
  assert jsonb_array_length(older) = jsonb_array_length(public.admin_activity_log(200)) - 3, 'FAIL: next page';
  assert (older -> 0 ->> 'id')::bigint < (log -> 2 ->> 'id')::bigint, 'FAIL: next page is older';
end $$;
reset role;

-- Put the limit back for the other test files.
update public.plan_limits set daily_limit = 20 where plan = 'free' and kind = 'ai';

select 'admin_controls_test: all passed' as result;
