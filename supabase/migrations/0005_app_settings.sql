-- App-wide settings that an admin can change from the app (Taste → Admin),
-- and the list of admins. Safe to run more than once.
--
-- After running this, make yourself an admin once, in the SQL Editor:
--   insert into public.app_admins (user_id)
--   select id from auth.users where email = '<the email you sign in with>'
--   on conflict do nothing;

-- ---------- Admins ----------

create table if not exists public.app_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Nobody reads or writes the list through the API; only the SQL Editor (or the
-- service_role key) can change it. is_admin() below reads it on the caller's behalf.
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid())
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------- Settings ----------

create table if not exists public.app_settings (
  key        text primary key check (key ~ '^[a-z0-9_]{1,60}$'),
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  -- Tonight offers AI ideas when fewer suggestions than this are good matches.
  constraint ai_offer_min_good_matches_range check (
    key <> 'ai_offer_min_good_matches'
    or (jsonb_typeof(value) = 'number' and (value #>> '{}')::numeric between 0 and 20
        and (value #>> '{}')::numeric = trunc((value #>> '{}')::numeric))
  )
);

create or replace function public.app_settings_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

drop trigger if exists app_settings_stamp on public.app_settings;
create trigger app_settings_stamp before insert or update on public.app_settings
  for each row execute function public.app_settings_stamp();

-- Everyone (signed in or not) reads the settings; only admins change them.
alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
grant select on public.app_settings to anon, authenticated;
grant insert, update on public.app_settings to authenticated;

drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select to anon, authenticated using (true);

drop policy if exists app_settings_admin_insert on public.app_settings;
create policy app_settings_admin_insert on public.app_settings for insert to authenticated
  with check (public.is_admin());

drop policy if exists app_settings_admin_update on public.app_settings;
create policy app_settings_admin_update on public.app_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

insert into public.app_settings (key, value) values ('ai_offer_min_good_matches', '3')
  on conflict (key) do nothing;

notify pgrst, 'reload schema';
