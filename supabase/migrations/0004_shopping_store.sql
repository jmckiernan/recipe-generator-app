-- FridgeChef: which store a shopping list item is from (store meals, e.g. "Trader Joe's").
-- Run once in the Supabase SQL Editor (safe to run again).

alter table public.shopping add column if not exists store text;

-- Let the API see the new column right away.
notify pgrst, 'reload schema';
