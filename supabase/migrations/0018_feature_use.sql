-- FridgeChef: how often features are used, for the owner dashboard (Admin → Overview).
-- Run after 0001–0017 in the Supabase SQL Editor (safe to run again).
--
-- Counts only: one row per person per day per feature, with how many times they used
-- it that day. No recipes, foods, text or devices. The first features counted are the
-- dessert ones (docs/desserts-and-baking.md, Phase 2 item 10) and the two they're
-- compared with: being active, and cooking anything.
--
--   active           opened the app (once a day)
--   meal_dessert     picked Dessert on Tonight
--   sweet_card_seen  saw "Sweet ways to use it up" on Tonight (once a day)
--   sweet_card_tap   opened a recipe from it
--   week_treat       turned on Week plan's weekly treat
--   prep_treat       turned on meal prep's make-ahead treat
--   cooked           "I made this", anything
--   cooked_dessert   "I made this" on a dessert or bake
--
-- Only signed-in people are counted (the app has no account to count otherwise). People
-- read their own rows; only the server's secret key reads everyone's, for the dashboard.
-- Rows go when the account does.

create table if not exists public.feature_use (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  feature text not null check (feature ~ '^[a-z][a-z_]{1,39}$'),
  used    integer not null default 0 check (used >= 0),
  primary key (user_id, day, feature)
);
create index if not exists feature_use_day on public.feature_use (day, feature);

alter table public.feature_use enable row level security;
drop policy if exists feature_use_read_own on public.feature_use;
create policy feature_use_read_own on public.feature_use for select to authenticated using (user_id = auth.uid());
revoke all on public.feature_use from anon, authenticated;
grant select on public.feature_use to authenticated;
grant select, insert, update, delete on public.feature_use to service_role;

-- Count one use of a feature for whoever is signed in, today (UTC). A name the app
-- doesn't know is refused; 500 a day per feature is plenty, so more is ignored rather
-- than counted (one stuck screen can't swamp the numbers).
create or replace function public.count_feature(p_feature text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    return;
  end if;
  if p_feature is null or p_feature not in (
    'active', 'meal_dessert', 'sweet_card_seen', 'sweet_card_tap', 'week_treat', 'prep_treat', 'cooked', 'cooked_dessert'
  ) then
    raise exception 'Unknown feature: %', p_feature using errcode = '22023';
  end if;
  insert into public.feature_use as f (user_id, day, feature, used)
    values (v_user, (now() at time zone 'utc')::date, p_feature, 1)
  on conflict (user_id, day, feature) do update
    set used = f.used + 1
    where f.used < 500;
end;
$$;
revoke execute on function public.count_feature(text) from public, anon;
grant execute on function public.count_feature(text) to authenticated;

notify pgrst, 'reload schema';
