-- FridgeChef: who's cooking each planned dinner.
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
-- Safe to re-run: it only creates or adds things that don't exist yet.
--
-- Depends on 0001_household.sql (households, is_member, touch_updated_at).
-- Run it after 0010_household_people.sql: a cook can be one of the household's
-- people without an account, and cook_id then holds their household_people id.
-- (There's no foreign key to household_people, so this file itself only needs 0001.)
--
-- One row per household per night: the dinner planned and who cooks it. "Anyone"
-- (no cook) is a row with deleted = true, so un-assigning reaches every phone.
-- Each phone keeps its own week plan; the cook (and the dinner's name) is what's shared.
--
-- Until this runs, the app keeps cook assignments on each phone and uploads them afterwards.

create table if not exists public.meal_plan_cooks (
  household_id uuid not null references public.households (id) on delete cascade,
  plan_date    date not null,
  recipe_id    text,
  recipe_title text check (recipe_title is null or char_length(recipe_title) <= 200),
  -- 'member' = a household member (cook_id is their user id);
  -- 'person' = someone without an account (cook_id is their household_people id).
  cook_kind    text check (cook_kind is null or cook_kind in ('member', 'person')),
  cook_id      text,
  cook_name    text check (cook_name is null or char_length(cook_name) <= 80),
  deleted      boolean not null default false,
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid(),
  primary key (household_id, plan_date)
);
create index if not exists meal_plan_cooks_household_updated on public.meal_plan_cooks (household_id, updated_at);

drop trigger if exists meal_plan_cooks_touch on public.meal_plan_cooks;
create trigger meal_plan_cooks_touch before insert or update on public.meal_plan_cooks
  for each row execute function public.touch_updated_at();

alter table public.meal_plan_cooks enable row level security;

-- Only members of the household can see or change its cooks.
drop policy if exists meal_plan_cooks_read on public.meal_plan_cooks;
create policy meal_plan_cooks_read on public.meal_plan_cooks
  for select to authenticated using (public.is_member(household_id));
drop policy if exists meal_plan_cooks_insert on public.meal_plan_cooks;
create policy meal_plan_cooks_insert on public.meal_plan_cooks
  for insert to authenticated with check (public.is_member(household_id));
drop policy if exists meal_plan_cooks_update on public.meal_plan_cooks;
create policy meal_plan_cooks_update on public.meal_plan_cooks
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));

grant select, insert, update on public.meal_plan_cooks to authenticated;

-- Live updates: each phone listens for its household's changes.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'meal_plan_cooks'
  ) then
    alter publication supabase_realtime add table public.meal_plan_cooks;
  end if;
end $$;

notify pgrst, 'reload schema';
