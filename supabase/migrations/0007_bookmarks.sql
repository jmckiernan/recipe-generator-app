-- FridgeChef: a shared "Want to cook" list (bookmarks), for members who choose to share it.
-- Likes stay personal and are never sent.
-- Run once in the Supabase SQL Editor (safe to run again).

create table if not exists public.bookmarks (
  household_id uuid not null references public.households (id) on delete cascade,
  id           text not null,  -- the bookmarked recipe's id
  added_at     timestamptz not null default now(),
  deleted      boolean not null default false,
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid(),
  primary key (household_id, id)
);
create index if not exists bookmarks_household_updated on public.bookmarks (household_id, updated_at);

drop trigger if exists bookmarks_touch on public.bookmarks;
create trigger bookmarks_touch before insert or update on public.bookmarks
  for each row execute function public.touch_updated_at();

alter table public.bookmarks enable row level security;

drop policy if exists bookmarks_read on public.bookmarks;
create policy bookmarks_read on public.bookmarks
  for select to authenticated using (public.is_member(household_id));
drop policy if exists bookmarks_insert on public.bookmarks;
create policy bookmarks_insert on public.bookmarks
  for insert to authenticated with check (public.is_member(household_id));
drop policy if exists bookmarks_update on public.bookmarks;
create policy bookmarks_update on public.bookmarks
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));

grant select, insert, update on public.bookmarks to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bookmarks'
  ) then
    alter publication supabase_realtime add table public.bookmarks;
  end if;
end $$;

notify pgrst, 'reload schema';
