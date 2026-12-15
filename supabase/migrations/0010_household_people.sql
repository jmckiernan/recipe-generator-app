-- FridgeChef: per-person profiles (picky eaters and kids).
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
-- Safe to re-run: it only creates or adds things that don't exist yet.
--
-- 1. Members share their dislikes, portion size and "prefers mild" with the household.
-- 2. People without an account (usually kids): name, allergies, dislikes, portion,
--    "prefers mild". Any member of the household can add, change or remove them.
--
-- Until this runs, the app keeps people on each phone and uploads them afterwards,
-- and members' dislikes/portions simply aren't shared yet.
--
-- The adult sizes (small_adult, large_adult, xl_adult) came later: 0021_adult_portions.sql
-- adds them to a database that ran an earlier copy of this file. They're here too so
-- running this again doesn't take them away.

-- ---------------------------------------------------------------------------
-- 1. Members: dislikes, portion, prefers mild
-- ---------------------------------------------------------------------------

alter table public.household_members
  add column if not exists dislikes text[] not null default '{}',
  add column if not exists portion  text   not null default 'adult',
  add column if not exists mild     boolean not null default false;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'household_members_portion_check') then
    alter table public.household_members
      add constraint household_members_portion_check check (portion in ('small_adult', 'adult', 'large_adult', 'xl_adult', 'teen', 'child', 'small'));
  end if;
end $$;

create or replace function public.update_my_member_prefs(p_dislikes text[], p_portion text, p_mild boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update household_members
     set dislikes = coalesce(p_dislikes, '{}'),
         portion  = case when p_portion in ('small_adult', 'adult', 'large_adult', 'xl_adult', 'teen', 'child', 'small') then p_portion else 'adult' end,
         mild     = coalesce(p_mild, false)
   where user_id = auth.uid();
end $$;

revoke all on function public.update_my_member_prefs(text[], text, boolean) from public, anon;
grant execute on function public.update_my_member_prefs(text[], text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. People without an account
-- ---------------------------------------------------------------------------

-- `id` is the UUID the app generates, so people added offline keep their identity.
create table if not exists public.household_people (
  id           uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 40),
  allergies    text[] not null default '{}',
  dislikes     text[] not null default '{}',
  portion      text not null default 'child' check (portion in ('small_adult', 'adult', 'large_adult', 'xl_adult', 'teen', 'child', 'small')),
  mild         boolean not null default false,
  deleted      boolean not null default false,
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid()
);
create index if not exists household_people_household_updated on public.household_people (household_id, updated_at);

drop trigger if exists household_people_touch on public.household_people;
create trigger household_people_touch before insert or update on public.household_people
  for each row execute function public.touch_updated_at();

alter table public.household_people enable row level security;

-- Any member can see and manage the household's people. Removing someone is a soft delete
-- (deleted = true) so it reaches every phone, like food and the shopping list.
drop policy if exists household_people_read on public.household_people;
create policy household_people_read on public.household_people
  for select to authenticated using (public.is_member(household_id));
drop policy if exists household_people_insert on public.household_people;
create policy household_people_insert on public.household_people
  for insert to authenticated with check (public.is_member(household_id));
drop policy if exists household_people_update on public.household_people;
create policy household_people_update on public.household_people
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));

grant select, insert, update on public.household_people to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'household_people'
  ) then
    alter publication supabase_realtime add table public.household_people;
  end if;
end $$;

notify pgrst, 'reload schema';
