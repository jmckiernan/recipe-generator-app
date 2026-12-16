-- Prices you paid (0023_prices.sql): shared within the household only, with the limits the
-- app keeps to, and items and history keep the receipt line they came off. Run after
-- auth_stub.sql and the migrations:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0002_item_details.sql \
--     -f ../migrations/0003_food_history.sql -f ../migrations/0022_food_report_details.sql -f ../migrations/0023_prices.sql \
--     -f ../migrations/0023_prices.sql -f prices_test.sql
-- (0023 twice: it's safe to run again.)
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set C '''cccccccc-0000-0000-0000-000000000003'''

set role authenticated;

-- A creates a household and scans a receipt: a price line, and the item that came off it.
select set_config('test.uid', :A, false);
create temp table h on commit preserve rows as select * from public.create_household('Casa', 'Alex');
grant select on h to authenticated;
insert into public.prices (id, household_id, name, brand, size, store, paid, count, bought_at, receipt)
  select 'dddddddd-0000-4000-8000-000000000001', id, 'egg', 'Kirkland Signature', '24 ct', 'Costco', 7.99, 24, current_date, 'r1' from h;
insert into public.prices (id, household_id, name, store, paid, weight_lb, bought_at, receipt)
  select 'dddddddd-0000-4000-8000-000000000002', id, 'banana', 'Costco', 1.62, 2.7, current_date, 'r1' from h;
insert into public.items (id, household_id, name, category, location, purchased_at, expires_at, price_id)
  select gen_random_uuid(), id, 'egg', 'dairy', 'fridge', current_date, current_date + 21, 'dddddddd-0000-4000-8000-000000000001' from h;
insert into public.waste_log (id, household_id, name, outcome, count, qty_level, price_id)
  select gen_random_uuid(), id, 'banana', 'tossed', 2, 'full', 'dddddddd-0000-4000-8000-000000000002' from h;

-- B joins and sees them, stamped by the server
select set_config('test.uid', :B, false);
select public.join_household(invite_code, 'Bea') from h;
do $$ begin
  if (select count(*) from public.prices) <> 2 then raise exception 'FAIL: B cannot see the household''s prices'; end if;
  if (select paid from public.prices where name = 'egg') <> 7.99 then raise exception 'FAIL: price not kept to the cent'; end if;
  if (select weight_lb from public.prices where name = 'banana') <> 2.7 then raise exception 'FAIL: weight not kept'; end if;
  if (select currency from public.prices where name = 'egg') <> 'USD' then raise exception 'FAIL: currency should default to USD'; end if;
  if (select source from public.prices where name = 'egg') <> 'receipt' then raise exception 'FAIL: source should default to receipt'; end if;
  if (select price_id from public.items where name = 'egg') <> 'dddddddd-0000-4000-8000-000000000001' then raise exception 'FAIL: item lost its price line'; end if;
  if (select price_id from public.waste_log where name = 'banana') <> 'dddddddd-0000-4000-8000-000000000002' then raise exception 'FAIL: history lost its price line'; end if;
end $$;
-- B fixes a misread price
update public.prices set paid = 6.99 where name = 'egg';

select set_config('test.uid', :A, false);
do $$ begin
  if (select paid from public.prices where name = 'egg') <> 6.99 then raise exception 'FAIL: A does not see B''s fix'; end if;
  if (select updated_by from public.prices where name = 'egg') <> 'bbbbbbbb-0000-0000-0000-000000000002' then raise exception 'FAIL: updated_by not stamped'; end if;
end $$;

-- The limits: nothing free or negative, no huge amounts, known sources only, a real currency code, short text
do $$
declare
  bad text[] := array[
    $q$insert into public.prices (id, household_id, name, paid, bought_at) select gen_random_uuid(), id, 'milk', 0, current_date from h$q$,
    $q$insert into public.prices (id, household_id, name, paid, bought_at) select gen_random_uuid(), id, 'milk', -1, current_date from h$q$,
    $q$insert into public.prices (id, household_id, name, paid, bought_at) select gen_random_uuid(), id, 'milk', 10000, current_date from h$q$,
    $q$insert into public.prices (id, household_id, name, paid, bought_at) select gen_random_uuid(), id, '', 1, current_date from h$q$,
    $q$insert into public.prices (id, household_id, name, paid, count, bought_at) select gen_random_uuid(), id, 'milk', 1, 0, current_date from h$q$,
    $q$insert into public.prices (id, household_id, name, paid, weight_lb, bought_at) select gen_random_uuid(), id, 'milk', 1, 0, current_date from h$q$,
    $q$insert into public.prices (id, household_id, name, paid, source, bought_at) select gen_random_uuid(), id, 'milk', 1, 'guess', current_date from h$q$,
    $q$insert into public.prices (id, household_id, name, paid, currency, bought_at) select gen_random_uuid(), id, 'milk', 1, 'usd', current_date from h$q$,
    $q$insert into public.prices (id, household_id, name, paid, brand, bought_at) select gen_random_uuid(), id, 'milk', 1, repeat('x', 61), current_date from h$q$,
    $q$update public.items set price_id = repeat('x', 41)$q$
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
-- Another currency is kept (the app leaves it out of its figures).
insert into public.prices (id, household_id, name, paid, currency, bought_at) select gen_random_uuid(), id, 'pan', 2.5, 'EUR', current_date from h;

-- C is an outsider: sees nothing, cannot add or change a price
select set_config('test.uid', :C, false);
do $$ begin
  if (select count(*) from public.prices) <> 0 then raise exception 'FAIL: outsider sees prices'; end if;
  begin
    insert into public.prices (id, household_id, name, paid, bought_at) select gen_random_uuid(), id, 'evil', 1, current_date from h;
    raise exception 'FAIL: outsider inserted a price';
  exception when insufficient_privilege then null;
  end;
end $$;
update public.prices set paid = 1;  -- silently matches no rows under RLS

select set_config('test.uid', :A, false);
do $$ begin
  if (select paid from public.prices where name = 'egg') <> 6.99 then raise exception 'FAIL: outsider changed a price'; end if;
end $$;

-- Everyone leaves: the household's prices go with it
select set_config('test.uid', :B, false);
select public.leave_household();
select set_config('test.uid', :A, false);
select public.leave_household();
reset role;
do $$ begin
  if (select count(*) from public.prices) <> 0 then raise exception 'FAIL: prices not cleaned up'; end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'prices') then
    raise exception 'FAIL: prices not on Realtime';
  end if;
end $$;

\echo ALL PRICES CHECKS PASSED
