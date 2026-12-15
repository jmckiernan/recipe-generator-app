-- FridgeChef: safer household joining, and an activity log the server can only add to.
-- Needs 0001_household.sql. Safe to run again.
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
--
-- Run it after the app update that ships with it is live: a wrong invite code now gets an
-- empty answer instead of an error (an error would undo the count below), and older app
-- versions don't expect that.
--
-- 1. Wrong invite codes are counted per account. After 10 in an hour, joining waits for
--    the rest of that hour.
-- 2. Someone already in a household gets the same answer whatever code they type.
-- 3. New invite codes come from a cryptographic random source.
-- 4. Members can still rename their household, but not change its code or who made it.
-- 5. Admin → Activity log (0016_admin_controls.sql): the server's secret key can read it
--    and add entries, but no longer change or remove them. 0016 now says so too; this
--    applies it to a database that ran 0016 before that.

-- ---------------------------------------------------------------------------
-- Wrong codes, per account. Only join_household reads or writes this table.
-- ---------------------------------------------------------------------------

create table if not exists public.household_join_failures (
  user_id   uuid not null,
  failed_at timestamptz not null default now()
);
create index if not exists household_join_failures_user on public.household_join_failures (user_id, failed_at);
alter table public.household_join_failures enable row level security;
revoke all on public.household_join_failures from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Invite codes: still 6 characters without look-alikes (0/O, 1/I/L), now drawn from
-- gen_random_uuid(), which uses the server's cryptographic random source.
-- ---------------------------------------------------------------------------

create or replace function public.new_invite_code() returns text
language plpgsql volatile set search_path = public as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';  -- 31 characters
  code  text;
  bytes bytea;
  b     integer;
begin
  loop
    code := '';
    while length(code) < 6 loop
      bytes := uuid_send(gen_random_uuid());
      for i in 0..15 loop
        -- Bytes 6 and 8 hold the UUID's version and variant bits, so they aren't random.
        continue when i in (6, 8);
        b := get_byte(bytes, i);
        -- 248 = 8 × 31: skipping 248–255 keeps every character equally likely.
        if b < 248 and length(code) < 6 then
          code := code || substr(alphabet, 1 + b % 31, 1);
        end if;
      end loop;
    end loop;
    exit when not exists (select 1 from public.households where invite_code = code);
  end loop;
  return code;
end $$;

-- Only create_household (which runs as the table owner) needs it.
revoke all on function public.new_invite_code() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Joining
-- ---------------------------------------------------------------------------

create or replace function public.join_household(p_code text, p_display_name text)
returns public.households
language plpgsql security definer set search_path = public as $$
declare
  -- Wrong codes allowed per account in any hour.
  c_max_wrong constant integer := 10;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_mine uuid;
  h      public.households;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;

  -- One join at a time per account, so a burst of parallel tries can't all get in under the limit.
  perform pg_advisory_xact_lock(hashtextextended('fridgechef.join_household:' || auth.uid()::text, 0));

  if (select count(*) from household_join_failures
       where user_id = auth.uid() and failed_at > now() - interval '1 hour') >= c_max_wrong then
    raise exception 'Too many wrong codes. Wait an hour, then try again.';
  end if;

  -- Already in a household: the same answer whatever the code. Entering your own
  -- household's code again is fine.
  select m.household_id into v_mine from household_members m where m.user_id = auth.uid();
  if v_mine is not null then
    select * into h from households where id = v_mine;
    if h.invite_code = v_code then return h; end if;
    raise exception 'You are already in a household. Leave it first.';
  end if;

  select * into h from households where invite_code = v_code;
  if not found then
    insert into household_join_failures (user_id) values (auth.uid());
    delete from household_join_failures where user_id = auth.uid() and failed_at < now() - interval '1 day';
    -- Not an exception: that would undo the insert above. The app reads an empty answer
    -- as "No household with that code".
    return null;
  end if;

  insert into household_members (household_id, user_id, display_name)
  values (h.id, auth.uid(), coalesce(trim(p_display_name), ''))
  on conflict (household_id, user_id) do nothing;
  return h;
end $$;

revoke all on function public.join_household(text, text) from public, anon;
grant execute on function public.join_household(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Members may rename their household, and change nothing else about it.
-- ---------------------------------------------------------------------------

revoke update on public.households from anon, authenticated;
grant update (name) on public.households to authenticated;

-- ---------------------------------------------------------------------------
-- The Admin activity log (0016_admin_controls.sql). Supabase gives service_role every
-- privilege on a new table; take back all but reading and adding entries. Skipped if
-- 0016 hasn't been run.
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.admin_activity') is not null then
    revoke all on public.admin_activity from anon, authenticated, service_role;
    grant select, insert on public.admin_activity to service_role;
  end if;
end $$;
