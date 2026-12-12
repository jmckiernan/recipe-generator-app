-- App settings checks. Run after auth_stub.sql and 0005_app_settings.sql:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0005_app_settings.sql -f app_settings_test.sql

insert into auth.users (id) values
  ('aaaaaaaa-0000-0000-0000-00000000000a'),  -- admin
  ('bbbbbbbb-0000-0000-0000-00000000000b')   -- someone else
on conflict do nothing;
insert into public.app_admins (user_id) values ('aaaaaaaa-0000-0000-0000-00000000000a') on conflict do nothing;

do $$ begin
  assert (select value from public.app_settings where key = 'ai_offer_min_good_matches') = '3'::jsonb, 'default is 3';
end $$;

-- Signed out: can read, can't write, isn't an admin.
set role anon;
select set_config('test.uid', '', false);
do $$
declare n int;
begin
  assert (select count(*) from public.app_settings) = 1, 'anon reads settings';
  assert not public.is_admin(), 'anon is not admin';
  begin
    update public.app_settings set value = '5' where key = 'ai_offer_min_good_matches';
    raise exception 'anon update should fail';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.app_admins;
    raise exception 'anon should not read app_admins';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Signed in, not an admin: the update matches no rows, the insert is refused.
set role authenticated;
select set_config('test.uid', 'bbbbbbbb-0000-0000-0000-00000000000b', false);
do $$
declare n int;
begin
  assert not public.is_admin(), 'user b is not admin';
  update public.app_settings set value = '9' where key = 'ai_offer_min_good_matches';
  get diagnostics n = row_count;
  assert n = 0, 'non-admin update changes nothing';
  begin
    insert into public.app_settings (key, value) values ('something_else', '1');
    raise exception 'non-admin insert should fail';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.app_admins (user_id) values ('bbbbbbbb-0000-0000-0000-00000000000b');
    raise exception 'non-admin should not make themselves admin';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- The admin can change it, within range, and is stamped as the editor.
set role authenticated;
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-00000000000a', false);
do $$
declare n int;
begin
  assert public.is_admin(), 'user a is admin';
  update public.app_settings set value = '5' where key = 'ai_offer_min_good_matches';
  get diagnostics n = row_count;
  assert n = 1, 'admin update changes the row';
  begin
    update public.app_settings set value = '21' where key = 'ai_offer_min_good_matches';
    raise exception 'out of range should fail';
  exception when check_violation then null;
  end;
  begin
    update public.app_settings set value = '2.5' where key = 'ai_offer_min_good_matches';
    raise exception 'fraction should fail';
  exception when check_violation then null;
  end;
  begin
    update public.app_settings set value = '"3"' where key = 'ai_offer_min_good_matches';
    raise exception 'text should fail';
  exception when check_violation then null;
  end;
  begin
    delete from public.app_settings where key = 'ai_offer_min_good_matches';
    raise exception 'delete should fail';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$ begin
  assert (select value from public.app_settings where key = 'ai_offer_min_good_matches') = '5'::jsonb, 'value is 5';
  assert (select updated_by from public.app_settings where key = 'ai_offer_min_good_matches') = 'aaaaaaaa-0000-0000-0000-00000000000a', 'stamped';
end $$;

select 'ALL APP SETTINGS CHECKS PASSED';
