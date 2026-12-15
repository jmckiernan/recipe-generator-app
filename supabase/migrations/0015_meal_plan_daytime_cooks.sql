-- FridgeChef: who's cooking each planned breakfast and lunch.
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
-- Safe to re-run: it only creates or adds things that don't exist yet.
--
-- Depends on 0001_household.sql (households, is_member, touch_updated_at).
-- Run it after 0011_meal_plan_cooks.sql, which holds the dinner cooks. Dinners stay
-- in that table, unchanged, so app versions from before breakfast and lunch keep working.
--
-- One row per household per day per meal: the meal planned and who cooks it. "Anyone"
-- (no cook) is a row with deleted = true, so un-assigning reaches every phone.
--
-- Until this runs, the app keeps breakfast and lunch cooks on each phone and uploads them
-- afterwards. Dinner cooks sync either way.

create table if not exists public.meal_plan_daytime_cooks (
  household_id uuid not null references public.households (id) on delete cascade,
  plan_date    date not null,
  meal         text not null check (meal in ('breakfast', 'lunch')),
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
  primary key (household_id, plan_date, meal)
);
create index if not exists meal_plan_daytime_cooks_household_updated
  on public.meal_plan_daytime_cooks (household_id, updated_at);

drop trigger if exists meal_plan_daytime_cooks_touch on public.meal_plan_daytime_cooks;
create trigger meal_plan_daytime_cooks_touch before insert or update on public.meal_plan_daytime_cooks
  for each row execute function public.touch_updated_at();

alter table public.meal_plan_daytime_cooks enable row level security;

-- Only members of the household can see or change its cooks.
drop policy if exists meal_plan_daytime_cooks_read on public.meal_plan_daytime_cooks;
create policy meal_plan_daytime_cooks_read on public.meal_plan_daytime_cooks
  for select to authenticated using (public.is_member(household_id));
drop policy if exists meal_plan_daytime_cooks_insert on public.meal_plan_daytime_cooks;
create policy meal_plan_daytime_cooks_insert on public.meal_plan_daytime_cooks
  for insert to authenticated with check (public.is_member(household_id));
drop policy if exists meal_plan_daytime_cooks_update on public.meal_plan_daytime_cooks;
create policy meal_plan_daytime_cooks_update on public.meal_plan_daytime_cooks
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));

grant select, insert, update on public.meal_plan_daytime_cooks to authenticated;

-- Live updates: each phone listens for its household's changes.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'meal_plan_daytime_cooks'
  ) then
    alter publication supabase_realtime add table public.meal_plan_daytime_cooks;
  end if;
end $$;

notify pgrst, 'reload schema';
