-- Cook assignment checks: dinners (0011) and breakfasts and lunches (0013). Run after auth_stub.sql and the migrations:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0001_household.sql \
--     -f ../migrations/0011_meal_plan_cooks.sql -f ../migrations/0013_meal_plan_daytime_cooks.sql -f meal_plan_cooks_test.sql
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set C '''cccccccc-0000-0000-0000-000000000003'''

set role authenticated;

-- A creates a household; B joins
select set_config('test.uid', :A, false);
create temp table h on commit preserve rows as select * from public.create_household('Casa', 'Alex');
grant select on h to authenticated;
select set_config('test.uid', :B, false);
select public.join_household(invite_code, 'Bea') from h;

-- A assigns breakfast, lunch and dinner on the same day: three rows, two tables
select set_config('test.uid', :A, false);
insert into public.meal_plan_cooks (household_id, plan_date, recipe_title, cook_kind, cook_id, cook_name)
  select id, date '2026-12-16', 'Chili', 'member', 'bbbbbbbb-0000-0000-0000-000000000002', 'Bea' from h;
insert into public.meal_plan_daytime_cooks (household_id, plan_date, meal, recipe_title, cook_kind, cook_id, cook_name)
  select id, date '2026-12-16', 'breakfast', 'Pancakes', 'member', 'aaaaaaaa-0000-0000-0000-000000000001', 'Alex' from h;
insert into public.meal_plan_daytime_cooks (household_id, plan_date, meal, recipe_title, cook_kind, cook_id, cook_name)
  select id, date '2026-12-16', 'lunch', 'Soup', 'member', 'bbbbbbbb-0000-0000-0000-000000000002', 'Bea' from h;

-- The app's upsert (on conflict household_id, plan_date, meal) replaces only that meal
insert into public.meal_plan_daytime_cooks as c (household_id, plan_date, meal, recipe_title, cook_kind, cook_id, cook_name)
  select id, date '2026-12-16', 'lunch', 'Soup', null, null, null from h
  on conflict (household_id, plan_date, meal) do update
    set cook_kind = excluded.cook_kind, cook_id = excluded.cook_id, cook_name = excluded.cook_name, deleted = true;

-- B sees all of it, stamped by the server
select set_config('test.uid', :B, false);
do $$ begin
  if (select count(*) from public.meal_plan_cooks) <> 1 then raise exception 'FAIL: B cannot see the dinner cook'; end if;
  if (select count(*) from public.meal_plan_daytime_cooks) <> 2 then raise exception 'FAIL: B cannot see breakfast and lunch cooks'; end if;
  if (select cook_name from public.meal_plan_daytime_cooks where meal = 'breakfast') <> 'Alex' then
    raise exception 'FAIL: breakfast cook changed by the lunch upsert';
  end if;
  if not (select deleted from public.meal_plan_daytime_cooks where meal = 'lunch') then
    raise exception 'FAIL: lunch cook not cleared';
  end if;
  if (select updated_by from public.meal_plan_daytime_cooks where meal = 'lunch') <> 'aaaaaaaa-0000-0000-0000-000000000001' then
    raise exception 'FAIL: updated_by not stamped';
  end if;
end $$;
update public.meal_plan_daytime_cooks set cook_name = 'Bea', cook_kind = 'member',
  cook_id = 'bbbbbbbb-0000-0000-0000-000000000002', deleted = false where meal = 'lunch';

-- Dinner is not a daytime meal, and neither is anything else
do $$ begin
  begin
    insert into public.meal_plan_daytime_cooks (household_id, plan_date, meal) select id, date '2026-12-17', 'dinner' from h;
    raise exception 'FAIL: a dinner went into the daytime table';
  exception when check_violation then null;
  end;
  begin
    insert into public.meal_plan_daytime_cooks (household_id, plan_date, meal) select id, date '2026-12-17', 'brunch' from h;
    raise exception 'FAIL: an unknown meal was accepted';
  exception when check_violation then null;
  end;
end $$;

-- C is an outsider: sees nothing, cannot write in
select set_config('test.uid', :C, false);
do $$ begin
  if (select count(*) from public.meal_plan_cooks) <> 0 then raise exception 'FAIL: outsider sees dinner cooks'; end if;
  if (select count(*) from public.meal_plan_daytime_cooks) <> 0 then raise exception 'FAIL: outsider sees daytime cooks'; end if;
  begin
    insert into public.meal_plan_daytime_cooks (household_id, plan_date, meal) select id, date '2026-12-18', 'lunch' from h;
    raise exception 'FAIL: outsider inserted a daytime cook';
  exception when insufficient_privilege then null;
  end;
end $$;
update public.meal_plan_daytime_cooks set cook_name = 'hacked';  -- silently matches no rows under RLS

select set_config('test.uid', :A, false);
do $$ begin
  if exists (select 1 from public.meal_plan_daytime_cooks where cook_name = 'hacked') then
    raise exception 'FAIL: outsider changed a daytime cook';
  end if;
  if (select cook_name from public.meal_plan_daytime_cooks where meal = 'lunch') <> 'Bea' then
    raise exception 'FAIL: B''s lunch change is missing';
  end if;
end $$;

-- Live updates are on for both tables
reset role;
do $$ begin
  if (select count(*) from pg_publication_tables where pubname = 'supabase_realtime'
      and tablename in ('meal_plan_cooks', 'meal_plan_daytime_cooks')) <> 2 then
    raise exception 'FAIL: cook tables are not in the realtime publication';
  end if;
end $$;

select 'meal plan cook checks passed' as result;
