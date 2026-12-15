-- FridgeChef: Food report details on the shared used/tossed history.
-- Needs 0003_food_history.sql. Safe to run again.
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
--
-- Each entry keeps the item as it was when it was finished or tossed (where it was kept,
-- open or sealed, its date, how much was left) and why it was tossed, if someone said.
-- The Food report uses them for "Why food gets tossed" and to price tossed food by how
-- much was left. Until this runs, the app shares the history without them; each phone
-- still shows its own.

-- The limits keep junk out: the app only sends these values, and drops anything else
-- before uploading. reason is checked by length only, so a new reason in a later app
-- version needs no database change.

alter table public.waste_log add column if not exists location   text
  check (location is null or location in ('fridge', 'freezer', 'pantry'));
alter table public.waste_log add column if not exists opened     boolean;
alter table public.waste_log add column if not exists expires_at date;
alter table public.waste_log add column if not exists count      integer
  check (count is null or count >= 0);
alter table public.waste_log add column if not exists qty_level  text
  check (qty_level is null or qty_level in ('full', 'half', 'little'));
alter table public.waste_log add column if not exists reason     text
  check (reason is null or char_length(reason) <= 20);

notify pgrst, 'reload schema';
