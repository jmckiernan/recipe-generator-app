-- FridgeChef: food groups and list details on shared items.
-- Run once in the Supabase SQL Editor (safe to run again).

alter table public.items add column if not exists grp       text;
alter table public.items add column if not exists brand     text;
alter table public.items add column if not exists size      text;
alter table public.items add column if not exists opened    boolean;
alter table public.items add column if not exists date_kind text;
alter table public.items add column if not exists notes     text;
alter table public.items add column if not exists use_soon  boolean not null default false;

-- Let the API see the new columns right away.
notify pgrst, 'reload schema';
