-- Meals out (0024_meals_out.sql): shared within the household only, with the limits the
-- app keeps to. Run after auth_stub.sql and the migrations:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0001_household.sql \
--     -f ../migrations/0024_meals_out.sql -f ../migrations/0024_meals_out.sql -f meals_out_test.sql
-- (0024 twice: it's safe to run again.)
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set C '''cccccccc-0000-0000-0000-000000000003'''

set role authenticated;

-- A creates a household and adds a meal out
select set_config('test.uid', :A, false);
create temp table h on commit preserve rows as select * from public.create_household('Casa', 'Alex');
grant select on h to authenticated;
insert into public.meals_out (id, household_id, place, eaten_at, total, tax, tip, category, how, people, dishes, source)
  select 'eeeeeeee-0000-4000-8000-000000000001', id, 'Chipotle', current_date, 24.85, 1.95, 3.00, 'fast_food', 'takeout', 2,
         array['burrito bowl', 'chips & guac'], 'receipt' from h;

-- B joins and sees it, stamped by the server
select set_config('test.uid', :B, false);
select public.join_household(invite_code, 'Bea') from h;
do $$ begin
  if (select count(*) from public.meals_out) <> 1 then raise exception 'FAIL: B cannot see the household''s meals out'; end if;
  if (select total from public.meals_out) <> 24.85 then raise exception 'FAIL: total not kept to the cent'; end if;
  if (select dishes from public.meals_out) <> array['burrito bowl', 'chips & guac'] then raise exception 'FAIL: dishes not kept'; end if;
  if (select currency from public.meals_out) <> 'USD' then raise exception 'FAIL: currency should default to USD'; end if;
end $$;
update public.meals_out set total = 26.85;

select set_config('test.uid', :A, false);
do $$ begin
  if (select total from public.meals_out) <> 26.85 then raise exception 'FAIL: A does not see B''s fix'; end if;
  if (select updated_by from public.meals_out) <> 'bbbbbbbb-0000-0000-0000-000000000002' then raise exception 'FAIL: updated_by not stamped'; end if;
end $$;

-- Defaults for a typed meal
insert into public.meals_out (id, household_id, place, eaten_at, total) select gen_random_uuid(), id, 'Corner Cafe', current_date, 6.5 from h;
do $$ begin
  if (select source from public.meals_out where place = 'Corner Cafe') <> 'typed' then raise exception 'FAIL: source should default to typed'; end if;
  if (select category from public.meals_out where place = 'Corner Cafe') <> 'restaurant' then raise exception 'FAIL: category should default to restaurant'; end if;
  if (select people from public.meals_out where place = 'Corner Cafe') <> 1 then raise exception 'FAIL: people should default to 1'; end if;
end $$;

-- The limits
do $$
declare
  bad text[] := array[
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total) select gen_random_uuid(), id, 'X', current_date, 0 from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total) select gen_random_uuid(), id, 'X', current_date, 10000 from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total) select gen_random_uuid(), id, '', current_date, 5 from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total) select gen_random_uuid(), id, repeat('x', 61), current_date, 5 from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total, tip) select gen_random_uuid(), id, 'X', current_date, 5, 0 from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total, category) select gen_random_uuid(), id, 'X', current_date, 5, 'groceries' from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total, how) select gen_random_uuid(), id, 'X', current_date, 5, 'drive' from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total, people) select gen_random_uuid(), id, 'X', current_date, 5, 0 from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total, source) select gen_random_uuid(), id, 'X', current_date, 5, 'guess' from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total, currency) select gen_random_uuid(), id, 'X', current_date, 5, 'usd' from h$q$,
    $q$insert into public.meals_out (id, household_id, place, eaten_at, total, dishes) select gen_random_uuid(), id, 'X', current_date, 5, array_fill('d'::text, array[31]) from h$q$
  ];
  q text;
begin
  foreach q in array bad loop
    begin
      execute q;
      raise exception 'FAIL: accepted %', q;
    exception when check_violation then null;
    end;
  end loop;
end $$;

-- C is an outsider: sees nothing, cannot add or change a meal
select set_config('test.uid', :C, false);
do $$ begin
  if (select count(*) from public.meals_out) <> 0 then raise exception 'FAIL: outsider sees meals out'; end if;
  begin
    insert into public.meals_out (id, household_id, place, eaten_at, total) select gen_random_uuid(), id, 'evil', current_date, 1 from h;
    raise exception 'FAIL: outsider inserted a meal';
  exception when insufficient_privilege then null;
  end;
end $$;
update public.meals_out set total = 1;  -- silently matches no rows under RLS

select set_config('test.uid', :A, false);
do $$ begin
  if (select total from public.meals_out where place = 'Chipotle') <> 26.85 then raise exception 'FAIL: outsider changed a meal'; end if;
end $$;

-- Everyone leaves: the household's meals out go with it
select set_config('test.uid', :B, false);
select public.leave_household();
select set_config('test.uid', :A, false);
select public.leave_household();
reset role;
do $$ begin
  if (select count(*) from public.meals_out) <> 0 then raise exception 'FAIL: meals out not cleaned up'; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'meals_out') then
    raise exception 'FAIL: meals out not on Realtime';
  end if;
end $$;

\echo ALL MEALS OUT CHECKS PASSED
