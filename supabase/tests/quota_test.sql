-- Daily limit checks. Run after auth_stub.sql and 0004_usage_limits.sql:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0004_usage_limits.sql -f quota_test.sql
insert into auth.users (id) values
  ('aaaaaaaa-0000-0000-0000-000000000001'), ('bbbbbbbb-0000-0000-0000-000000000002')
on conflict do nothing;
delete from public.usage_daily;
delete from public.user_plans;

-- People can't call the function or read the cache themselves.
set role authenticated;
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-000000000001', false);
do $$ begin
  begin
    perform public.use_quota('aaaaaaaa-0000-0000-0000-000000000001', 'ai', -100);
    raise exception 'FAIL: a signed-in user could call use_quota';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.api_cache;
    raise exception 'FAIL: a signed-in user could read api_cache';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role service_role;
do $$
declare r jsonb; a uuid := 'aaaaaaaa-0000-0000-0000-000000000001'; b uuid := 'bbbbbbbb-0000-0000-0000-000000000002';
begin
  -- Free: 5 searches. Take 3, then 2, then the 6th is refused.
  r := public.use_quota(a, 'youtube_search', 3);
  if not (r->>'allowed')::boolean or (r->>'used')::int <> 3 or (r->>'limit')::int <> 5 or r->>'plan' <> 'free' then raise exception 'FAIL take 3: %', r; end if;
  r := public.use_quota(a, 'youtube_search', 3);
  if (r->>'allowed')::boolean or (r->>'used')::int <> 3 then raise exception 'FAIL all-or-nothing: %', r; end if;
  r := public.use_quota(a, 'youtube_search', 2);
  if not (r->>'allowed')::boolean or (r->>'used')::int <> 5 then raise exception 'FAIL take 2: %', r; end if;
  r := public.use_quota(a, 'youtube_search', 1);
  if (r->>'allowed')::boolean then raise exception 'FAIL 6th allowed: %', r; end if;
  -- Refund one after a failed call, then it can be used again.
  r := public.use_quota(a, 'youtube_search', -1);
  if (r->>'used')::int <> 4 then raise exception 'FAIL refund: %', r; end if;
  r := public.use_quota(a, 'youtube_search', 0);
  if (r->>'used')::int <> 4 or not (r->>'allowed')::boolean then raise exception 'FAIL peek: %', r; end if;
  -- A request bigger than the whole limit is refused, not inserted.
  r := public.use_quota(b, 'youtube_search', 6);
  if (r->>'allowed')::boolean or (r->>'used')::int <> 0 then raise exception 'FAIL oversize: %', r; end if;
  -- Kinds are separate.
  r := public.use_quota(a, 'ai', 1);
  if (r->>'used')::int <> 1 or (r->>'limit')::int <> 20 then raise exception 'FAIL ai kind: %', r; end if;
  -- Paid plan: higher limit; a lapsed one is free again.
  insert into public.user_plans (user_id, plan) values (b, 'paid');
  r := public.use_quota(b, 'youtube_search', 6);
  if not (r->>'allowed')::boolean or r->>'plan' <> 'paid' or (r->>'limit')::int <> 50 then raise exception 'FAIL paid: %', r; end if;
  update public.user_plans set paid_until = now() - interval '1 day' where user_id = b;
  r := public.use_quota(b, 'youtube_search', 1);
  if (r->>'allowed')::boolean or r->>'plan' <> 'free' then raise exception 'FAIL lapsed: %', r; end if;
  -- Unknown kinds are an error, not unlimited.
  begin
    perform public.use_quota(a, 'nope', 1);
    raise exception 'FAIL unknown kind accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;

-- Each person sees only their own usage.
set role authenticated;
select set_config('test.uid', 'bbbbbbbb-0000-0000-0000-000000000002', false);
do $$ begin
  if exists (select 1 from public.usage_daily where user_id <> 'bbbbbbbb-0000-0000-0000-000000000002') then
    raise exception 'FAIL: B sees A''s usage';
  end if;
  if (select count(*) from public.plan_limits) <> 4 then raise exception 'FAIL: cannot read plan limits'; end if;
end $$;
reset role;
select 'quota tests passed' as result;
