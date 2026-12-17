-- FridgeChef: share your meals out with the household (the Spending page's groceries vs
-- eating out). Needs 0001_household.sql. Safe to run again.
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
--
-- One row per restaurant meal: read off a receipt, an email or text receipt, a delivery
-- order, or typed on the Spending page. Kept apart from public.prices (grocery lines) on
-- purpose. Until this runs, the app shares everything else and keeps meals out on each phone.
--
-- The limits keep junk out: the app sends only values inside them.

create table if not exists public.meals_out (
  id           uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  place        text not null check (char_length(place) between 1 and 60),
  eaten_at     date not null,
  total        numeric(8, 2) not null check (total > 0 and total < 10000),
  subtotal     numeric(8, 2) check (subtotal is null or (subtotal > 0 and subtotal < 10000)),
  tax          numeric(8, 2) check (tax is null or (tax > 0 and tax < 10000)),
  tip          numeric(8, 2) check (tip is null or (tip > 0 and tip < 10000)),
  category     text not null default 'restaurant' check (category in ('fast_food', 'restaurant', 'cafe', 'bar', 'other')),
  how          text check (how is null or how in ('dine_in', 'takeout', 'delivery')),
  people       integer not null default 1 check (people between 1 and 50),
  dishes       text[] not null default '{}' check (cardinality(dishes) <= 30),
  source       text not null default 'typed' check (source in ('receipt', 'screenshot', 'order', 'typed')),
  currency     text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  receipt      text check (receipt is null or char_length(receipt) <= 40),
  deleted      boolean not null default false,
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid()
);
create index if not exists meals_out_household_updated on public.meals_out (household_id, updated_at);

drop trigger if exists meals_out_touch on public.meals_out;
create trigger meals_out_touch before insert or update on public.meals_out
  for each row execute function public.touch_updated_at();

alter table public.meals_out enable row level security;

drop policy if exists meals_out_read on public.meals_out;
create policy meals_out_read on public.meals_out
  for select to authenticated using (public.is_member(household_id));
drop policy if exists meals_out_insert on public.meals_out;
create policy meals_out_insert on public.meals_out
  for insert to authenticated with check (public.is_member(household_id));
drop policy if exists meals_out_update on public.meals_out;
create policy meals_out_update on public.meals_out
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));

grant select, insert, update on public.meals_out to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'meals_out'
  ) then
    alter publication supabase_realtime add table public.meals_out;
  end if;
end $$;

notify pgrst, 'reload schema';
