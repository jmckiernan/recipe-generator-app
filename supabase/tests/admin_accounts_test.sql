-- Admin accounts (0019): testers and the AI block on one account, who may read and
-- change them, and the database half of deleting an account.
-- Run after auth_stub.sql and every migration up to 0019, in order (README, "Checks",
-- has the full command).

alter table auth.users add column if not exists created_at timestamptz not null default now();

delete from public.admin_activity;
delete from public.account_flags;
delete from public.app_admins;
delete from public.household_members;
delete from public.households;

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner@example.com'),  -- the admin
  ('b0000000-0000-0000-0000-00000000000b', 'bea@example.com'),    -- to be deleted, shares a household
  ('c0000000-0000-0000-0000-00000000000c', 'cal@example.com'),    -- stays in Bea's household
  ('d0000000-0000-0000-0000-00000000000d', 'dee@example.com')     -- alone in her household
on conflict (id) do update set email = excluded.email;
insert into public.app_admins (user_id) values ('a0000000-0000-0000-0000-00000000000a');

insert into public.households (id, name, invite_code, created_by) values
  ('11111111-1111-1111-1111-111111111111', 'Bea and Cal', 'BEACAL', 'b0000000-0000-0000-0000-00000000000b'),
  ('22222222-2222-2222-2222-222222222222', 'Dee', 'DEEDEE', 'd0000000-0000-0000-0000-00000000000d');
insert into public.household_members (household_id, user_id) values
  ('11111111-1111-1111-1111-111111111111', 'b0000000-0000-0000-0000-00000000000b'),
  ('11111111-1111-1111-1111-111111111111', 'c0000000-0000-0000-0000-00000000000c'),
  ('22222222-2222-2222-2222-222222222222', 'd0000000-0000-0000-0000-00000000000d');
insert into public.items (id, household_id, name, category, location, purchased_at, expires_at) values
  ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'milk', 'dairy', 'fridge', current_date, current_date + 7);
-- Bea cooks tonight and cooked last week; Cal cooks tomorrow.
insert into public.meal_plan_cooks (household_id, plan_date, recipe_title, cook_kind, cook_id, cook_name) values
  ('11111111-1111-1111-1111-111111111111', current_date, 'Tacos', 'member', 'b0000000-0000-0000-0000-00000000000b', 'Bea'),
  ('11111111-1111-1111-1111-111111111111', current_date - 7, 'Soup', 'member', 'b0000000-0000-0000-0000-00000000000b', 'Bea'),
  ('11111111-1111-1111-1111-111111111111', current_date + 1, 'Pasta', 'member', 'c0000000-0000-0000-0000-00000000000c', 'Cal');

-- ---------- Not an admin ----------

set role authenticated;
select set_config('test.uid', 'b0000000-0000-0000-0000-00000000000b', false);
do $$
declare f jsonb;
begin
  f := public.my_account_flags();
  assert f = '{"tester": false, "ai_blocked": false}'::jsonb, format('FAIL: own flags with no row %s', f);
  begin
    perform public.admin_set_account_flags('b0000000-0000-0000-0000-00000000000b', true, null, null);
    raise exception 'FAIL: a non-admin made themselves a tester';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_account_flags('c0000000-0000-0000-0000-00000000000c');
    raise exception 'FAIL: a non-admin read someone''s flags';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_testers();
    raise exception 'FAIL: a non-admin listed the testers';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.account_flags_of('c0000000-0000-0000-0000-00000000000c');
    raise exception 'FAIL: a signed-in person called the server''s function';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.delete_account_prepare('c0000000-0000-0000-0000-00000000000c');
    raise exception 'FAIL: a signed-in person could start deleting an account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.account_flags;
    raise exception 'FAIL: the table is readable through the API';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- The admin ----------

select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$
declare r jsonb;
begin
  assert (public.my_account_flags() ->> 'tester')::boolean, 'FAIL: the admin counts as a tester';
  r := public.admin_account_flags('b0000000-0000-0000-0000-00000000000b');
  assert r ->> 'tester' = 'false' and r ->> 'ai_blocked' = 'false' and r ->> 'note' = '', format('FAIL: no row yet %s', r);

  r := public.admin_set_account_flags('b0000000-0000-0000-0000-00000000000b', p_tester => true);
  assert r = '{"tester": true, "ai_blocked": false, "note": ""}'::jsonb, format('FAIL: tester on %s', r);
  r := public.admin_set_account_flags('b0000000-0000-0000-0000-00000000000b', p_ai_blocked => true, p_note => '  400 requests a day  ');
  assert r = '{"tester": true, "ai_blocked": true, "note": "400 requests a day"}'::jsonb, format('FAIL: block %s', r);
  -- Saving the same again changes nothing and logs nothing; a null note keeps it.
  r := public.admin_set_account_flags('b0000000-0000-0000-0000-00000000000b', true, true, null);
  assert r ->> 'note' = '400 requests a day', format('FAIL: note kept %s', r);

  r := public.admin_account_flags('b0000000-0000-0000-0000-00000000000b');
  assert r ->> 'updated_by_email' = 'owner@example.com', format('FAIL: who changed it %s', r);
  r := public.admin_testers();
  assert jsonb_array_length(r) = 1 and r -> 0 ->> 'email' = 'bea@example.com', format('FAIL: testers %s', r);

  begin
    perform public.admin_set_account_flags('a0000000-0000-0000-0000-00000000000a', p_ai_blocked => true);
    raise exception 'FAIL: blocked an admin from AI';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_set_account_flags('e0000000-0000-0000-0000-00000000000e', true);
    raise exception 'FAIL: flags for an account that isn''t there';
  exception when invalid_parameter_value then null;
  end;

end $$;

-- The log (read here as the database owner: nobody reads it through the API).
reset role;
do $$
begin
  assert (select array_agg(action order by id) from public.admin_activity) = array['tester_on', 'ai_block'],
    format('FAIL: log %s', (select array_agg(action order by id) from public.admin_activity));
  assert (select detail ->> 'note' from public.admin_activity where action = 'ai_block') = '400 requests a day', 'FAIL: block note logged';
  assert (select bool_and(actor_id = 'a0000000-0000-0000-0000-00000000000a' and target_user = 'b0000000-0000-0000-0000-00000000000b')
            from public.admin_activity), 'FAIL: who and whom';
end $$;

set role authenticated;
do $$
begin
  perform public.admin_set_account_flags('b0000000-0000-0000-0000-00000000000b', p_ai_blocked => false);
  perform public.admin_set_account_flags('b0000000-0000-0000-0000-00000000000b', p_ai_blocked => true);
end $$;

reset role;
do $$
begin
  assert (select array_agg(action order by id) from public.admin_activity) = array['tester_on', 'ai_block', 'ai_unblock', 'ai_block'],
    'FAIL: unblock and block again logged';
end $$;
set role authenticated;

-- What Bea sees of her own switches: not the note.
select set_config('test.uid', 'b0000000-0000-0000-0000-00000000000b', false);
do $$
begin
  assert public.my_account_flags() = '{"tester": true, "ai_blocked": true}'::jsonb, format('FAIL: own flags %s', public.my_account_flags());
end $$;

-- ---------- The server (secret key) ----------

reset role;
-- On Supabase the secret key reads every table; the stub's service_role needs telling.
grant select on all tables in schema public to service_role;
set role service_role;
select set_config('test.uid', '', false);
do $$
declare r jsonb;
begin
  assert public.account_flags_of('b0000000-0000-0000-0000-00000000000b') = '{"tester": true, "ai_blocked": true}'::jsonb, 'FAIL: server reads flags';
  assert public.account_flags_of('c0000000-0000-0000-0000-00000000000c') = '{"tester": false, "ai_blocked": false}'::jsonb, 'FAIL: no row';

  begin
    perform public.delete_account_prepare('a0000000-0000-0000-0000-00000000000a');
    raise exception 'FAIL: started deleting an admin';
  exception when insufficient_privilege then null;
  end;

  -- Bea leaves a household Cal stays in: it stays, and tonight goes back to "anyone".
  r := public.delete_account_prepare('b0000000-0000-0000-0000-00000000000b');
  assert r = '{"found": true, "household_left": true, "household_removed": false, "members_left": 1}'::jsonb, format('FAIL: Bea %s', r);
  assert not exists (select 1 from public.household_members where user_id = 'b0000000-0000-0000-0000-00000000000b'), 'FAIL: still a member';
  assert exists (select 1 from public.households where id = '11111111-1111-1111-1111-111111111111'), 'FAIL: Cal''s household went';
  assert (select deleted from public.meal_plan_cooks where plan_date = current_date), 'FAIL: tonight still Bea''s';
  assert not (select deleted from public.meal_plan_cooks where plan_date = current_date - 7), 'FAIL: changed a past night';
  assert not (select deleted from public.meal_plan_cooks where plan_date = current_date + 1), 'FAIL: changed Cal''s night';

  -- Dee is alone: her household and its food go.
  r := public.delete_account_prepare('d0000000-0000-0000-0000-00000000000d');
  assert r ->> 'household_removed' = 'true', format('FAIL: Dee %s', r);
  assert not exists (select 1 from public.households where id = '22222222-2222-2222-2222-222222222222'), 'FAIL: empty household kept';
  assert not exists (select 1 from public.items where id = '33333333-3333-3333-3333-333333333333'), 'FAIL: her food kept';

  -- Running it again (the sign-in delete failed and the admin tries again) is fine.
  r := public.delete_account_prepare('d0000000-0000-0000-0000-00000000000d');
  assert r = '{"found": true, "household_left": false, "household_removed": false, "members_left": 0}'::jsonb, format('FAIL: again %s', r);
  r := public.delete_account_prepare('e0000000-0000-0000-0000-00000000000e');
  assert r = '{"found": false}'::jsonb, format('FAIL: no such account %s', r);
end $$;

-- Then the server deletes the sign-in, and the switches go with it.
reset role;
delete from auth.users where id = 'b0000000-0000-0000-0000-00000000000b';
do $$
begin
  assert not exists (select 1 from public.account_flags where user_id = 'b0000000-0000-0000-0000-00000000000b'), 'FAIL: flags kept';
  assert exists (
    select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'app_settings'
  ), 'FAIL: app_settings not in Realtime';
end $$;

select 'admin_accounts_test passed' as result;
