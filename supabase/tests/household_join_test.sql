-- Household joining (0018_household_join_guard.sql). Run from supabase/tests:
--   createdb fc_join_test && psql -v ON_ERROR_STOP=1 -d fc_join_test -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0018_household_join_guard.sql -f household_join_test.sql
\set A '''aaaaaaaa-0000-0000-0000-00000000000a'''
\set B '''bbbbbbbb-0000-0000-0000-00000000000b'''
\set C '''cccccccc-0000-0000-0000-00000000000c'''
\set D '''dddddddd-0000-0000-0000-00000000000d'''

-- Every new code is 6 characters from the look-alike-free alphabet.
do $$
declare c text;
begin
  for i in 1..2000 loop
    c := public.new_invite_code();
    if c !~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$' then raise exception 'FAIL: bad invite code %', c; end if;
  end loop;
end $$;

set role authenticated;

-- A and B each make a household.
select set_config('test.uid', :A, false);
create temp table ha on commit preserve rows as select * from public.create_household('Casa A', 'Alex');
grant select on ha to authenticated;
select set_config('test.uid', :B, false);
create temp table hb on commit preserve rows as select * from public.create_household('Casa B', 'Bea');
grant select on hb to authenticated;

-- C is in no household: a wrong code gets an empty answer (not an error), then the right code works.
select set_config('test.uid', :C, false);
do $$ begin
  if (select (public.join_household('ZZZZZZ', 'Cy')).id) is not null then raise exception 'FAIL: wrong code joined something'; end if;
end $$;
select public.join_household(lower(substr(invite_code, 1, 3) || '-' || substr(invite_code, 4)), 'Cy') from ha;
do $$ begin
  if (select count(*) from public.household_members) <> 2 then raise exception 'FAIL: C did not join A''s household'; end if;
end $$;

-- B is already in a household: the same answer for a real code and a made-up one.
select set_config('test.uid', :B, false);
do $$
declare real_code text := (select invite_code from ha);
  m1 text; m2 text;
begin
  begin perform public.join_household(real_code, 'Bea'); exception when others then m1 := sqlerrm; end;
  begin perform public.join_household('ZZZZZZ', 'Bea'); exception when others then m2 := sqlerrm; end;
  if m1 is null or m1 is distinct from m2 then raise exception 'FAIL: answers differ (% / %)', m1, m2; end if;
end $$;
-- Entering your own household's code again is fine.
do $$ begin
  if (select (public.join_household((select invite_code from hb), 'Bea')).id) is distinct from (select id from hb) then
    raise exception 'FAIL: re-entering your own code failed';
  end if;
end $$;

-- D tries 10 wrong codes, then even the right code is refused for the rest of the hour.
select set_config('test.uid', :D, false);
do $$ begin
  for i in 1..10 loop
    perform public.join_household('WRONG' || i, 'Dee');
  end loop;
  begin
    perform public.join_household((select invite_code from ha), 'Dee');
    raise exception 'FAIL: joined after 10 wrong codes';
  exception when others then
    if sqlerrm not like 'Too many wrong codes%' then raise; end if;
  end;
end $$;

-- Nobody can read the failure count or call the code generator directly.
do $$ begin
  begin
    perform count(*) from public.household_join_failures;
    raise exception 'FAIL: household_join_failures is readable';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.new_invite_code();
    raise exception 'FAIL: new_invite_code is callable';
  exception when insufficient_privilege then null;
  end;
end $$;

-- An hour later D can join.
reset role;
update public.household_join_failures set failed_at = now() - interval '61 minutes';
set role authenticated;
select set_config('test.uid', :D, false);
select public.join_household((select invite_code from ha), 'Dee');
do $$ begin
  if (select count(*) from public.household_members) <> 3 then raise exception 'FAIL: D could not join after the hour'; end if;
end $$;

-- Members can rename their household but not change its code or who made it.
select set_config('test.uid', :C, false);
update public.households set name = 'Casa Grande';
do $$ begin
  if (select name from public.households) <> 'Casa Grande' then raise exception 'FAIL: rename did not work'; end if;
  begin
    update public.households set invite_code = 'AAAAAA';
    raise exception 'FAIL: member changed the invite code';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.households set created_by = 'cccccccc-0000-0000-0000-00000000000c';
    raise exception 'FAIL: member changed created_by';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
select 'household_join_test: all passed' as result;
