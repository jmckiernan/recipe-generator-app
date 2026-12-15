-- Running 0004_usage_limits.sql or 0012_referrals.sql again, after the later files,
-- keeps the later use_quota (Family plans, monthly allowances) and admins' right to
-- change limits. Run from supabase/tests after auth_stub.sql and every migration;
-- the Admin controls test then runs on the result:
--   createdb fc_rerun_test && psql -v ON_ERROR_STOP=1 -d fc_rerun_test -f auth_stub.sql $(for f in ../migrations/00*.sql; do printf -- '-f %s ' "$f"; done) -f rerun_test.sql -f admin_controls_test.sql

create temp table before_rerun as
  select pg_get_functiondef('public.use_quota(uuid,text,integer)'::regprocedure) as use_quota,
         (select array_agg(row(plan, kind, daily_limit, period)::text order by plan, kind) from public.plan_limits) as limits;

\ir ../migrations/0004_usage_limits.sql
\ir ../migrations/0012_referrals.sql

do $$
begin
  if (select use_quota from before_rerun) <> pg_get_functiondef('public.use_quota(uuid,text,integer)'::regprocedure) then
    raise exception 'running 0004 or 0012 again replaced use_quota';
  end if;
  if position('plan_status' in pg_get_functiondef('public.use_quota(uuid,text,integer)'::regprocedure)) = 0 then
    raise exception 'use_quota is not the Family-plan version';
  end if;
  if (select limits from before_rerun) <> (select array_agg(row(plan, kind, daily_limit, period)::text order by plan, kind) from public.plan_limits) then
    raise exception 'running 0004 or 0012 again changed the limits';
  end if;
  if not has_table_privilege('authenticated', 'public.plan_limits', 'INSERT')
     or not has_table_privilege('authenticated', 'public.plan_limits', 'UPDATE') then
    raise exception 'running 0004 again took away admins'' right to change limits';
  end if;
end
$$;

select 'rerun_test: all passed';
