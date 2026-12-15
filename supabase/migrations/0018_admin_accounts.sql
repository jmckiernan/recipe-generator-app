-- FridgeChef: more Admin control over single accounts, and Admin changes reaching
-- phones within seconds.
-- Run once in the Supabase SQL Editor (safe to run again), after 0016_admin_controls.sql
-- (it says so if that's missing).
--
-- What it adds:
-- - account_flags: switches the admin sets on one account (Admin → People → an account):
--   tester (may use features the admin set to "Testers only" under Admin → Free & paid)
--   and ai_blocked (the server refuses this account's AI features and YouTube search).
--   Admins count as testers without a row. Every change is logged.
-- - my_account_flags(): the signed-in person's own switches, so the app shows the right
--   lock. The admin's note stays private.
-- - account_flags_of(user): the same for the server (secret key only).
-- - admin_account_flags(user), admin_set_account_flags(…), admin_testers(): admin-only.
-- - delete_account_prepare(user): the database half of Admin → Delete account (secret
--   key only). The server checks you're the admin and cancels their Stripe subscription
--   first; this takes them out of their household (deleting it, with its shared food and
--   recipes, if they were the last one in it) and frees the nights they were cooking;
--   then the server deletes the sign-in, and everything else of theirs goes with it.
-- - app_settings joins Realtime, so an open app picks up an Admin change within seconds.

-- ---------- Needs the admin controls ----------

do $$
begin
  if to_regprocedure('public.admin_guard()') is null or to_regclass('public.admin_activity') is null then
    raise exception 'Run 0016_admin_controls.sql first, then this file.';
  end if;
end $$;

-- ---------- Switches on one account ----------

create table if not exists public.account_flags (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  tester     boolean not null default false,
  ai_blocked boolean not null default false,
  -- The admin's own note ("used 400 AI requests a day"); people can't read it.
  note       text not null default '' check (char_length(note) <= 200),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create index if not exists account_flags_testers on public.account_flags (user_id) where tester;

-- Nobody reads or writes it through the API: people read their own switches with
-- my_account_flags(), the admin with the admin_ functions below.
alter table public.account_flags enable row level security;
revoke all on public.account_flags from anon, authenticated;
grant select, insert, update, delete on public.account_flags to service_role;

-- One account's switches. Admins are testers. For the server (and my_account_flags()).
create or replace function public.account_flags_of(p_user uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'tester', coalesce((select f.tester from public.account_flags f where f.user_id = p_user), false)
              or exists (select 1 from public.app_admins a where a.user_id = p_user),
    'ai_blocked', coalesce((select f.ai_blocked from public.account_flags f where f.user_id = p_user), false))
$$;
revoke all on function public.account_flags_of(uuid) from public, anon, authenticated;
grant execute on function public.account_flags_of(uuid) to service_role;

-- Your own switches: {tester, ai_blocked}.
create or replace function public.my_account_flags() returns jsonb
language sql stable security definer set search_path = '' as $$
  select public.account_flags_of(auth.uid())
$$;
revoke all on function public.my_account_flags() from public, anon;
grant execute on function public.my_account_flags() to authenticated;

-- Admin: one account's switches, the note and who changed them last.
create or replace function public.admin_account_flags(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  out jsonb;
begin
  perform public.admin_guard();
  select jsonb_build_object(
           'tester', coalesce(f.tester, false),
           'ai_blocked', coalesce(f.ai_blocked, false),
           'note', coalesce(f.note, ''),
           'updated_at', f.updated_at,
           'updated_by_email', (select u.email from auth.users u where u.id = f.updated_by))
    into out
    from (select 1) one
    left join public.account_flags f on f.user_id = p_user;
  return out;
end $$;

-- Admin: change one account's switches. A null leaves that one as it is; a null note
-- keeps the old note. Returns {tester, ai_blocked, note}.
create or replace function public.admin_set_account_flags(
  p_user uuid, p_tester boolean default null, p_ai_blocked boolean default null, p_note text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_old_tester  boolean := false;
  v_old_blocked boolean := false;
  v_new         public.account_flags;
begin
  perform public.admin_guard();
  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'There''s no account with that id.' using errcode = '22023';
  end if;
  if p_ai_blocked and exists (select 1 from public.app_admins a where a.user_id = p_user) then
    raise exception 'That''s an admin account, so it can''t be blocked from AI.' using errcode = '22023';
  end if;

  select f.tester, f.ai_blocked into v_old_tester, v_old_blocked
    from public.account_flags f where f.user_id = p_user for update;

  insert into public.account_flags as f (user_id, tester, ai_blocked, note, updated_at, updated_by)
    values (p_user, coalesce(p_tester, false), coalesce(p_ai_blocked, false),
            left(trim(coalesce(p_note, '')), 200), now(), auth.uid())
  on conflict (user_id) do update
    set tester = coalesce(p_tester, f.tester),
        ai_blocked = coalesce(p_ai_blocked, f.ai_blocked),
        note = case when p_note is null then f.note else left(trim(p_note), 200) end,
        updated_at = now(),
        updated_by = auth.uid()
  returning * into v_new;

  if coalesce(v_old_tester, false) <> v_new.tester then
    perform public.admin_log(case when v_new.tester then 'tester_on' else 'tester_off' end, p_user, '{}'::jsonb);
  end if;
  if coalesce(v_old_blocked, false) <> v_new.ai_blocked then
    perform public.admin_log(case when v_new.ai_blocked then 'ai_block' else 'ai_unblock' end, p_user,
      case when v_new.ai_blocked and v_new.note <> '' then jsonb_build_object('note', v_new.note) else '{}'::jsonb end);
  end if;
  return jsonb_build_object('tester', v_new.tester, 'ai_blocked', v_new.ai_blocked, 'note', v_new.note);
end $$;

-- Admin: who is a tester (not counting admins), newest first, at most 200.
create or replace function public.admin_testers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  out jsonb;
begin
  perform public.admin_guard();
  select coalesce(jsonb_agg(jsonb_build_object('id', x.user_id, 'email', x.email, 'since', x.updated_at)
                            order by x.updated_at desc), '[]'::jsonb)
    into out
    from (
      select f.user_id, u.email, f.updated_at
        from public.account_flags f join auth.users u on u.id = f.user_id
       where f.tester
       order by f.updated_at desc
       limit 200
    ) x;
  return out;
end $$;

revoke all on function public.admin_account_flags(uuid) from public, anon;
revoke all on function public.admin_set_account_flags(uuid, boolean, boolean, text) from public, anon;
revoke all on function public.admin_testers() from public, anon;
grant execute on function public.admin_account_flags(uuid) to authenticated;
grant execute on function public.admin_set_account_flags(uuid, boolean, boolean, text) to authenticated;
grant execute on function public.admin_testers() to authenticated;

-- ---------- Deleting an account ----------

-- The database half of Admin → Delete account. Only the server calls it, with the
-- secret key, after checking the caller is the admin. Refuses admin accounts.
-- Returns {found, household_left, household_removed, members_left}.
create or replace function public.delete_account_prepare(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_hid     uuid;
  v_left    integer := 0;
  v_removed boolean := false;
  t         text;
begin
  if p_user is null then
    raise exception 'Which account?' using errcode = '22023';
  end if;
  if exists (select 1 from public.app_admins a where a.user_id = p_user) then
    raise exception 'That''s an admin account. Remove it from app_admins in the SQL Editor first.' using errcode = '42501';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then
    return jsonb_build_object('found', false);
  end if;

  delete from public.household_members m where m.user_id = p_user returning m.household_id into v_hid;
  if v_hid is not null then
    select count(*) into v_left from public.household_members m where m.household_id = v_hid;
    if v_left = 0 then
      -- The last one out: the household and its shared data go, as with leave_household().
      delete from public.households h where h.id = v_hid;
      v_removed := true;
    else
      -- The nights from today they were down to cook go back to "anyone" (0011, 0015).
      foreach t in array array['meal_plan_cooks', 'meal_plan_daytime_cooks'] loop
        if to_regclass('public.' || t) is not null then
          execute format(
            'update public.%I set deleted = true
              where household_id = $1 and cook_kind = ''member'' and cook_id = $2
                and plan_date >= (now() at time zone ''utc'')::date and not deleted', t)
            using v_hid, p_user::text;
        end if;
      end loop;
    end if;
  end if;

  return jsonb_build_object('found', true, 'household_left', v_hid is not null,
                            'household_removed', v_removed, 'members_left', v_left);
end $$;
revoke all on function public.delete_account_prepare(uuid) from public, anon, authenticated;
grant execute on function public.delete_account_prepare(uuid) to service_role;

-- ---------- Admin changes reach open apps within seconds ----------

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
        where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'app_settings') then
    alter publication supabase_realtime add table public.app_settings;
  end if;
end $$;

notify pgrst, 'reload schema';
