-- FridgeChef: Food report details on the shared used/tossed history.
-- Needs 0003_food_history.sql. Safe to run again.
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
--
-- Each entry keeps the item as it was when it was finished or tossed (where it was kept,
-- open or sealed, its date, how much was left) and why it was tossed, if someone said.
-- The Food report uses them for "Why food gets tossed" and to price tossed food by how
-- much was left. Until this runs, the app shares the history without them; each phone
-- still shows its own.

alter table public.waste_log add column if not exists location   text;
alter table public.waste_log add column if not exists opened     boolean;
alter table public.waste_log add column if not exists expires_at date;
alter table public.waste_log add column if not exists count      integer;
alter table public.waste_log add column if not exists qty_level  text;
alter table public.waste_log add column if not exists reason     text;

notify pgrst, 'reload schema';
