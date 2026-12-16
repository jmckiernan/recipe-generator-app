-- FridgeChef: share what you paid for food with the household (the Spending page, and
-- your own prices in recipe costs, tossed food and the shopping list).
-- Needs 0001_household.sql, 0002_item_details.sql and 0003_food_history.sql. Safe to run again.
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
--
-- One row per line of a scanned receipt, or a price someone typed. An item on My food and
-- its entry in the used/tossed history keep the line they came off (price_id), so tossed
-- food counts what was paid. Until this runs, the app shares food and history without
-- price_id and keeps prices on each phone.
--
-- The limits keep junk out: the app sends only values inside them.

create table if not exists public.prices (
  id           uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 80),
  brand        text check (brand is null or char_length(brand) <= 60),
  size         text check (size is null or char_length(size) <= 30),
  store        text check (store is null or char_length(store) <= 60),
  paid         numeric(8, 2) not null check (paid > 0 and paid < 10000),
  count        integer not null default 1 check (count between 1 and 10000),
  weight_lb    numeric(8, 3) check (weight_lb is null or (weight_lb > 0 and weight_lb < 1000)),
  bought_at    date not null,
  source       text not null default 'receipt' check (source in ('receipt', 'typed')),
  currency     text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  receipt      text check (receipt is null or char_length(receipt) <= 40),
  deleted      boolean not null default false,
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid()
);
create index if not exists prices_household_updated on public.prices (household_id, updated_at);

drop trigger if exists prices_touch on public.prices;
create trigger prices_touch before insert or update on public.prices
  for each row execute function public.touch_updated_at();

alter table public.prices enable row level security;

drop policy if exists prices_read on public.prices;
create policy prices_read on public.prices
  for select to authenticated using (public.is_member(household_id));
drop policy if exists prices_insert on public.prices;
create policy prices_insert on public.prices
  for insert to authenticated with check (public.is_member(household_id));
drop policy if exists prices_update on public.prices;
create policy prices_update on public.prices
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));

grant select, insert, update on public.prices to authenticated;

-- The receipt line an item (and its used/tossed entry) came off.
alter table public.items     add column if not exists price_id text check (price_id is null or char_length(price_id) <= 40);
alter table public.waste_log add column if not exists price_id text check (price_id is null or char_length(price_id) <= 40);

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'prices'
  ) then
    alter publication supabase_realtime add table public.prices;
  end if;
end $$;

notify pgrst, 'reload schema';
