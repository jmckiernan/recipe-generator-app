-- Adult portion sizes (0021_adult_portions.sql) on a database that ran the earlier 0010,
-- before it knew them. Run from supabase/tests, with the 0010 from before the adult sizes
-- saved as old_0010.sql (git show <commit before 0021>:supabase/migrations/0010_household_people.sql):
--   createdb fc_portions_test && psql -v ON_ERROR_STOP=1 -d fc_portions_test -f auth_stub.sql \
--     -f ../migrations/0001_household.sql -f old_0010.sql -f ../migrations/0021_adult_portions.sql -f adult_portions_test.sql
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''

set role authenticated;
select set_config('test.uid', :A, false);
create temp table h on commit preserve rows as select * from public.create_household('Casa', 'Alex');
grant select on h to authenticated;

-- Every size is stored as sent: for members through update_my_member_prefs, and for
-- people without an account.
do $$
declare
  sizes text[] := array['small_adult', 'adult', 'large_adult', 'xl_adult', 'teen', 'child', 'small'];
  s text;
begin
  foreach s in array sizes loop
    perform public.update_my_member_prefs('{}', s, false);
    if (select portion from public.household_members where user_id = auth.uid()) <> s then
      raise exception 'FAIL: member portion % not stored', s;
    end if;
    insert into public.household_people (id, household_id, name, portion)
      select gen_random_uuid(), id, 'P ' || s, s from h;
  end loop;
  if (select count(*) from public.household_people) <> 7 then raise exception 'FAIL: not every person was added'; end if;
end $$;

-- Anything else: members get "adult", and people are refused.
do $$ begin
  perform public.update_my_member_prefs('{}', 'giant', false);
  if (select portion from public.household_members where user_id = auth.uid()) <> 'adult' then
    raise exception 'FAIL: an unknown member portion was not stored as adult';
  end if;
  begin
    insert into public.household_people (id, household_id, name, portion) select gen_random_uuid(), id, 'Bad', 'giant' from h;
    raise exception 'FAIL: an unknown portion was accepted for a person';
  exception when check_violation then null;
  end;
end $$;

-- Running 0010 and 0021 again keeps the adult sizes.
reset role;
\ir ../migrations/0010_household_people.sql
\ir ../migrations/0021_adult_portions.sql
set role authenticated;
do $$ begin
  perform public.update_my_member_prefs('{}', 'xl_adult', false);
  if (select portion from public.household_members where user_id = auth.uid()) <> 'xl_adult' then
    raise exception 'FAIL: running 0010 again took away the adult sizes for members';
  end if;
  insert into public.household_people (id, household_id, name, portion) select gen_random_uuid(), id, 'Big', 'xl_adult' from h;
end $$;

select 'adult_portions_test: all passed';
