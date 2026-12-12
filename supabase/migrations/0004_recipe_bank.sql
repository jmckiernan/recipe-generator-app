-- FridgeChef: the shared recipe bank.
-- Ready-made recipes every phone downloads, so most suggestions need no AI call.
-- Run once in the Supabase SQL Editor (safe to run again).
--
-- Who can do what:
-- - Our own tools (bank generator, review scripts) write with the service_role key.
--   That key bypasses row-level security. It never goes in the app.
-- - The app reads published recipes, signed in or not. It also sees retired ones,
--   so it knows to drop them.
--
-- Rules for writers:
-- - `recipe` is the whole recipe in the app's Recipe shape (src/domain/types.ts).
--   The other descriptive columns are filled from it by a trigger, so they can't drift.
-- - Never delete a published recipe: set status = 'retired'. Phones only hear about
--   rows that still exist. Retiring a recipe retires its versions too.
-- - A recipe can't go back to draft once published (phones would keep the old copy).
-- - Load in batches of a few hundred rows per transaction. Phones download by
--   updated_at, and one very long transaction can stamp rows earlier than a phone's
--   last download.

create table if not exists public.recipe_bank (
  -- A readable slug: "chicken-stir-fry", "chicken-stir-fry-quick".
  id             text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,79}$'),
  recipe         jsonb not null,
  status         text not null default 'draft' check (status in ('draft', 'published', 'retired')),
  -- A ready-made version of another recipe (a 15-minute or high-protein take on it).
  variant_of     text references public.recipe_bank (id) on delete restrict,
  variant        text check (variant in ('quick', 'high-protein')),
  -- Where it came from: the bulk generator, a user's AI request we kept, the app's
  -- built-in list, or written by hand.
  origin         text not null default 'generated' check (origin in ('generated', 'ai-request', 'builtin', 'editor')),

  -- Filled from `recipe` by the trigger below, for searching and review.
  title          text not null default '',
  kind           text not null default 'recipe',
  cuisine        text,
  minutes        integer not null default 0,
  active_minutes integer,
  servings       integer not null default 2,
  kcal           integer,
  protein_g      integer,
  main_protein   text,
  tags           text[] not null default '{}',
  ingredients    text[] not null default '{}',

  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),

  constraint recipe_bank_variant_pair check ((variant_of is null) = (variant is null)),
  constraint recipe_bank_not_own_variant check (variant_of is null or variant_of <> id)
);

-- At most one quick and one high-protein version per recipe.
create unique index if not exists recipe_bank_one_variant
  on public.recipe_bank (variant_of, variant) where variant_of is not null;
-- Phones download "everything changed since my last download".
create index if not exists recipe_bank_updated on public.recipe_bank (updated_at);
-- "What can I make with chicken and rice?" and "high-protein dinners under 20 minutes".
create index if not exists recipe_bank_ingredients on public.recipe_bank using gin (ingredients);
create index if not exists recipe_bank_tags on public.recipe_bank using gin (tags);
create index if not exists recipe_bank_published_minutes
  on public.recipe_bank (minutes) where status = 'published';

-- ---------------------------------------------------------------------------
-- Check each recipe, stamp it, and fill the search columns from it.
-- ---------------------------------------------------------------------------

create or replace function public.recipe_bank_prepare() returns trigger
language plpgsql set search_path = public as $$
declare
  r jsonb := new.recipe;
  base_variant text;
begin
  if tg_op = 'UPDATE' and old.status <> 'draft' and new.status = 'draft' then
    raise exception 'recipe_bank %: a published recipe can''t go back to draft; retire it instead', new.id;
  end if;

  if jsonb_typeof(r) is distinct from 'object' then
    raise exception 'recipe_bank %: recipe must be a JSON object', new.id;
  end if;
  if coalesce(trim(r->>'title'), '') = '' then
    raise exception 'recipe_bank %: recipe needs a title', new.id;
  end if;
  if coalesce(r->>'kind', 'recipe') not in ('recipe', 'assembly') then
    raise exception 'recipe_bank %: kind must be recipe or assembly', new.id;
  end if;
  if jsonb_typeof(r->'minutes') is distinct from 'number' or (r->>'minutes')::numeric <= 0 then
    raise exception 'recipe_bank %: minutes must be a positive number', new.id;
  end if;
  if r ? 'activeMinutes' and (jsonb_typeof(r->'activeMinutes') is distinct from 'number'
      or (r->>'activeMinutes')::numeric < 0 or (r->>'activeMinutes')::numeric > (r->>'minutes')::numeric) then
    raise exception 'recipe_bank %: activeMinutes must be a number no bigger than minutes', new.id;
  end if;
  if jsonb_typeof(r->'ingredients') is distinct from 'array' or jsonb_array_length(r->'ingredients') = 0 then
    raise exception 'recipe_bank %: recipe needs ingredients', new.id;
  end if;
  if exists (
    select 1 from jsonb_array_elements(r->'ingredients') e
    where jsonb_typeof(e) is distinct from 'object'
       or coalesce(trim(e->>'name'), '') = ''
       or coalesce(e->>'use', '') not in ('all', 'half', 'some')
  ) then
    raise exception 'recipe_bank %: every ingredient needs a name and a use of all, half or some', new.id;
  end if;
  if exists (
    select 1 from jsonb_array_elements(r->'ingredients') e
    where (e ? 'optional' and jsonb_typeof(e->'optional') is distinct from 'boolean')
       or (e ? 'amount' and jsonb_typeof(e->'amount') is distinct from 'string')
  ) then
    raise exception 'recipe_bank %: ingredient optional must be true/false and amount must be text', new.id;
  end if;
  if r ? 'servings' and (jsonb_typeof(r->'servings') is distinct from 'number' or (r->>'servings')::numeric <= 0) then
    raise exception 'recipe_bank %: servings must be a positive number', new.id;
  end if;
  if exists (
    select 1 from unnest(array['cuisine', 'mainProtein', 'why']) k
    where r ? k and jsonb_typeof(r->k) is distinct from 'string'
  ) then
    raise exception 'recipe_bank %: cuisine, mainProtein and why must be text', new.id;
  end if;
  if jsonb_typeof(r->'steps') is distinct from 'array' or jsonb_array_length(r->'steps') = 0 then
    raise exception 'recipe_bank %: recipe needs steps', new.id;
  end if;
  if exists (
    select 1 from jsonb_array_elements(r->'steps') s
    where jsonb_typeof(s) is distinct from 'string' or trim(s #>> '{}') = ''
  ) then
    raise exception 'recipe_bank %: every step must be non-empty text', new.id;
  end if;
  if r ? 'tags' and (jsonb_typeof(r->'tags') is distinct from 'array' or exists (
    select 1 from jsonb_array_elements(r->'tags') t where jsonb_typeof(t) is distinct from 'string'
  )) then
    raise exception 'recipe_bank %: tags must be a list of text', new.id;
  end if;
  if r ? 'nutrition' and (
    jsonb_typeof(r->'nutrition') is distinct from 'object'
    or jsonb_typeof(r->'nutrition'->'kcal') is distinct from 'number'
    or jsonb_typeof(r->'nutrition'->'protein') is distinct from 'number'
    or jsonb_typeof(r->'nutrition'->'carbs') is distinct from 'number'
    or jsonb_typeof(r->'nutrition'->'fat') is distinct from 'number'
  ) then
    raise exception 'recipe_bank %: nutrition needs kcal, protein, carbs and fat as numbers', new.id;
  end if;

  -- Versions hang off a main recipe, never off another version.
  if new.variant_of is not null then
    select variant into base_variant from recipe_bank where id = new.variant_of;
    if base_variant is not null then
      raise exception 'recipe_bank %: % is itself a version; point at its main recipe', new.id, new.variant_of;
    end if;
  end if;

  -- The row's columns decide id, source and version; the JSON copy follows them.
  r := (r - 'id' - 'source' - 'variantOf' - 'variant')
       || jsonb_build_object('id', new.id, 'source', 'bank');
  if new.variant_of is not null then
    r := r || jsonb_build_object('variantOf', new.variant_of, 'variant', new.variant);
  end if;

  new.title          := trim(r->>'title');
  new.kind           := coalesce(r->>'kind', 'recipe');
  new.cuisine        := nullif(lower(trim(r->>'cuisine')), '');
  new.minutes        := round((r->>'minutes')::numeric);
  new.active_minutes := round((r->>'activeMinutes')::numeric);
  new.servings       := coalesce(round((r->>'servings')::numeric), 2);
  new.kcal           := round((r->'nutrition'->>'kcal')::numeric);
  new.protein_g      := round((r->'nutrition'->>'protein')::numeric);
  new.main_protein   := nullif(lower(trim(r->>'mainProtein')), '');
  new.tags := coalesce(
    (select array_agg(distinct lower(trim(t))) from jsonb_array_elements_text(coalesce(r->'tags', '[]')) t
      where trim(t) <> ''),
    '{}');
  new.ingredients := (
    select array_agg(distinct lower(trim(e->>'name'))) from jsonb_array_elements(r->'ingredients') e);
  -- Phones get the cleaned-up title and tags too.
  new.recipe := r || jsonb_build_object('title', new.title, 'tags', to_jsonb(new.tags));

  new.updated_at := clock_timestamp();
  if tg_op = 'UPDATE' then new.created_at := old.created_at; end if;
  return new;
end $$;

drop trigger if exists recipe_bank_prepare on public.recipe_bank;
create trigger recipe_bank_prepare before insert or update on public.recipe_bank
  for each row execute function public.recipe_bank_prepare();

-- Retiring a recipe retires its versions, so phones drop them together.
create or replace function public.recipe_bank_retire_versions() returns trigger
language plpgsql set search_path = public as $$
begin
  update recipe_bank set status = 'retired'
   where variant_of = new.id and status <> 'retired';
  return null;
end $$;

drop trigger if exists recipe_bank_retire_versions on public.recipe_bank;
create trigger recipe_bank_retire_versions after update of status on public.recipe_bank
  for each row when (new.status = 'retired' and old.status <> 'retired')
  execute function public.recipe_bank_retire_versions();

-- ---------------------------------------------------------------------------
-- Row level security: anyone can read published and retired recipes; nobody
-- writes from the app.
-- ---------------------------------------------------------------------------

alter table public.recipe_bank enable row level security;

drop policy if exists recipe_bank_read on public.recipe_bank;
create policy recipe_bank_read on public.recipe_bank
  for select to anon, authenticated using (status in ('published', 'retired'));

revoke all on public.recipe_bank from anon, authenticated;
grant select on public.recipe_bank to anon, authenticated;

notify pgrst, 'reload schema';
