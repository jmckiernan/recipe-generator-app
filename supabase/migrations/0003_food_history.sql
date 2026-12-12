-- FridgeChef: share the used/tossed history with the household (powers the Food report).
-- Run once in the Supabase SQL Editor (safe to run again).

create table if not exists public.waste_log (
  id           uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  name         text not null,
  outcome      text not null check (outcome in ('used', 'tossed')),
  logged_at    timestamptz not null default now(),
  deleted      boolean not null default false,
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid()
);
create index if not exists waste_log_household_updated on public.waste_log (household_id, updated_at);

drop trigger if exists waste_log_touch on public.waste_log;
create trigger waste_log_touch before insert or update on public.waste_log
  for each row execute function public.touch_updated_at();

alter table public.waste_log enable row level security;

drop policy if exists waste_log_read on public.waste_log;
create policy waste_log_read on public.waste_log
  for select to authenticated using (public.is_member(household_id));
drop policy if exists waste_log_insert on public.waste_log;
create policy waste_log_insert on public.waste_log
  for insert to authenticated with check (public.is_member(household_id));
drop policy if exists waste_log_update on public.waste_log;
create policy waste_log_update on public.waste_log
  for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));

grant select, insert, update on public.waste_log to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'waste_log'
  ) then
    alter publication supabase_realtime add table public.waste_log;
  end if;
end $$;

notify pgrst, 'reload schema';
