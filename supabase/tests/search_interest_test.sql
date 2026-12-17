-- "What people look for" (0025_search_interest.sql): terms are never linked to an account,
-- show only once 3+ people asked, are cleaned, capped per person per day, expire, and only
-- the server's secret key reads the counts. Run after auth_stub.sql and the migration:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0025_search_interest.sql \
--     -f ../migrations/0025_search_interest.sql -f search_interest_test.sql
-- (0025 twice: it's safe to run again.)
\set A '''aaaaaaaa-0000-0000-0000-000000000001'''
\set B '''bbbbbbbb-0000-0000-0000-000000000002'''
\set C '''cccccccc-0000-0000-0000-000000000003'''
\set D '''dddddddd-0000-0000-0000-000000000004'''

-- The secret was made once, and running the migration again kept it.
create temp table secret_before as select secret from private.interest_secret;
\ir ../migrations/0025_search_interest.sql
do $$ begin
  if (select count(*) from private.interest_secret) <> 1 then raise exception 'FAIL: one secret expected'; end if;
  if (select secret from private.interest_secret) is distinct from (select secret from secret_before) then
    raise exception 'FAIL: running the migration again replaced the secret';
  end if;
  if (select octet_length(secret) from private.interest_secret) <> 32 then raise exception 'FAIL: secret should be 32 bytes'; end if;
end $$;

set role authenticated;

-- Two people search for the same thing: not shown yet.
select set_config('test.uid', :A, false);
select public.count_interest('search', 'gluten free brownies');
select public.count_interest('restaurant', 'olive garden');
select public.count_interest('import_site', 'allrecipes.com');
select set_config('test.uid', :B, false);
select public.count_interest('search', 'gluten free brownies');
select public.count_interest('restaurant', 'olive garden');
select public.count_interest('import_site', 'allrecipes.com');

-- A signed-in person can't read anyone's terms, their own included, nor the counts or the secret.
do $$ begin
  begin
    perform * from public.interest_terms;
    raise exception 'FAIL: a signed-in person read interest_terms';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.interest_counts(30);
    raise exception 'FAIL: a signed-in person read interest_counts';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from private.interest_secret;
    raise exception 'FAIL: a signed-in person read the secret';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from private.interest_quota;
    raise exception 'FAIL: a signed-in person read the daily caps';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.interest_terms (kind, term, asker, first_day, last_day) values ('search', 'fake', repeat('a', 64), current_date, current_date);
    raise exception 'FAIL: a signed-in person wrote interest_terms directly';
  exception when insufficient_privilege then null;
  end;
end $$;

reset role;
set role service_role;
do $$ begin
  if (select count(*) from public.interest_counts(30)) <> 0 then raise exception 'FAIL: a term 2 people asked for was shown'; end if;
  -- The server's key reads the counts only through interest_counts(): not the table or the secret.
  begin
    perform * from public.interest_terms;
    raise exception 'FAIL: service_role read interest_terms directly';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from private.interest_secret;
    raise exception 'FAIL: service_role read the secret';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- A third person: now it shows. A asking again counts A once more as a time, not as a person.
set role authenticated;
select set_config('test.uid', :C, false);
select public.count_interest('search', 'gluten free brownies');
select public.count_interest('restaurant', 'olive garden');
select set_config('test.uid', :A, false);
select public.count_interest('search', 'gluten free brownies');
reset role;

set role service_role;
do $$
declare r record;
begin
  select * into r from public.interest_counts(30) where kind = 'search' and term = 'gluten free brownies';
  if r.people is distinct from 3 then raise exception 'FAIL: expected 3 people for the search, got %', r.people; end if;
  if r.asks is distinct from 4 then raise exception 'FAIL: expected 4 asks for the search, got %', r.asks; end if;
  if not exists (select 1 from public.interest_counts(30) where kind = 'restaurant' and term = 'olive garden' and people = 3) then
    raise exception 'FAIL: the restaurant 3 people asked about is missing';
  end if;
  if exists (select 1 from public.interest_counts(30) where kind = 'import_site') then
    raise exception 'FAIL: a site 2 people pasted was shown';
  end if;
end $$;
reset role;

-- Nothing that could say who someone is: no account id anywhere in a row.
do $$ begin
  if exists (
    select 1 from public.interest_terms t
    where row_to_json(t)::text ~* 'aaaaaaaa|bbbbbbbb|cccccccc'
  ) then
    raise exception 'FAIL: an account id is stored with a term';
  end if;
  -- One person's different terms share nothing.
  if (select count(distinct asker) from public.interest_terms) <> (select count(*) from public.interest_terms) then
    raise exception 'FAIL: two rows share an asker hash';
  end if;
  if exists (select 1 from private.interest_quota q where q.who ~* 'aaaaaaaa|bbbbbbbb|cccccccc') then
    raise exception 'FAIL: an account id is stored with the daily cap';
  end if;
end $$;

-- Terms that break the rules are ignored, not stored and not errors.
create temp table before_bad as select count(*) as n from public.interest_terms;
grant select on before_bad to authenticated;
set role authenticated;
select set_config('test.uid', :D, false);
select public.count_interest('search', 'call 555 1234');
select public.count_interest('search', 'jane@example.com');
select public.count_interest('search', 'Gluten Free');
select public.count_interest('search', '  two  spaces ');
select public.count_interest('search', 'allrecipes.com recipes');
select public.count_interest('search', 'www.food');
select public.count_interest('search', 'https://x.test/a');
select public.count_interest('search', 'x');
select public.count_interest('search', repeat('a', 41));
select public.count_interest('search', null);
select public.count_interest('restaurant', 'joe''s #2');
select public.count_interest('import_site', 'https://allrecipes.com/recipe/1');
select public.count_interest('import_site', 'food52.com');
select public.count_interest('import_site', '127.0.0.1');
select public.count_interest('video_site', 'youtube');
do $$ begin
  -- …but these are fine.
  perform public.count_interest('search', 'crème brûlée');
  perform public.count_interest('restaurant', 'p.f. chang''s');
  perform public.count_interest('video_site', 'youtube.com');
  begin
    perform public.count_interest('passwords', 'x');
    raise exception 'FAIL: an unknown kind was accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.interest_terms) <> (select n from before_bad) + 3 then
    raise exception 'FAIL: expected only the 3 clean terms to be stored, got % new rows', (select count(*) from public.interest_terms) - (select n from before_bad);
  end if;
  if not exists (select 1 from public.interest_terms where kind = 'search' and term = 'crème brûlée') then raise exception 'FAIL: accented term refused'; end if;
end $$;

-- Not signed in: nothing counted. The anonymous key can't call it at all.
set role authenticated;
select set_config('test.uid', '', false);
select public.count_interest('search', 'nobody');
reset role;
set role anon;
do $$ begin
  begin
    perform public.count_interest('search', 'anon');
    raise exception 'FAIL: the anonymous key counted a term';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;
do $$ begin
  if exists (select 1 from public.interest_terms where term in ('nobody', 'anon')) then raise exception 'FAIL: counted without an account'; end if;
end $$;

-- 30 a day per person: the rest are ignored.
set role authenticated;
select set_config('test.uid', :D, false);
do $$ begin
  for i in 1..40 loop
    perform public.count_interest('search', 'term ' || chr(96 + ((i - 1) % 26) + 1) || chr(96 + ((i - 1) / 26) + 1));
  end loop;
end $$;
reset role;
do $$ begin
  -- D already used 3 of today's 30 above.
  if (select count(*) from public.interest_terms where term like 'term %') <> 27 then
    raise exception 'FAIL: daily cap: expected 27 of the 40, got %', (select count(*) from public.interest_terms where term like 'term %');
  end if;
end $$;

-- Old rows: past the window they aren't shown; after 180 days they're deleted on the next count.
update public.interest_terms set last_day = current_date - 45, first_day = current_date - 45 where term = 'olive garden';
insert into private.interest_quota (who, day, used) values (repeat('b', 64), current_date - 3, 5);
insert into public.interest_terms (kind, term, asker, first_day, last_day) values ('search', 'ancient', repeat('c', 64), current_date - 200, current_date - 181);
set role service_role;
do $$ begin
  if exists (select 1 from public.interest_counts(30) where term = 'olive garden') then raise exception 'FAIL: a term last asked 45 days ago was shown for 30 days'; end if;
  if not exists (select 1 from public.interest_counts(60) where term = 'olive garden') then raise exception 'FAIL: interest_counts(60) should include it'; end if;
end $$;
reset role;
set role authenticated;
select set_config('test.uid', :B, false);
select public.count_interest('search', 'gluten free brownies');
reset role;
do $$ begin
  if exists (select 1 from public.interest_terms where term = 'ancient') then raise exception 'FAIL: a row older than 180 days was kept'; end if;
  if exists (select 1 from private.interest_quota where day < current_date) then raise exception 'FAIL: an old daily cap was kept'; end if;
  if not exists (select 1 from public.interest_terms where term = 'olive garden') then raise exception 'FAIL: a 45-day-old row was deleted'; end if;
end $$;

\echo ALL SEARCH INTEREST CHECKS PASSED
