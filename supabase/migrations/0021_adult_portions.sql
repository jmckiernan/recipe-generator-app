-- FridgeChef: portion sizes for adults of different sizes.
-- Needs 0010_household_people.sql. Safe to run again.
-- Paste this whole file into the Supabase dashboard → SQL Editor → Run.
--
-- A 6'5", 250 lb adult eats a lot more than a 110 lb one, so besides adult, teen, child
-- and small child, members and people without an account can now be:
--   small_adult  smaller adult, about 1,500 calories a day (0.75 of a serving)
--   large_adult  larger adult, about 2,500 (1.25 servings)
--   xl_adult     very large adult, about 3,000 or more (1.5 servings)
-- ("adult" is an average adult, about 2,000 calories a day: one serving.)
--
-- Run it before or with the app update that ships with it. Older app versions show the
-- new sizes as "Adult". Until it runs, the new app stores adult sizes as "adult" in the
-- household, so other phones see "Adult".

-- Members (update_my_member_prefs below sets theirs).
alter table public.household_members
  drop constraint if exists household_members_portion_check,
  add constraint household_members_portion_check
    check (portion in ('small_adult', 'adult', 'large_adult', 'xl_adult', 'teen', 'child', 'small'));

-- People without an account.
alter table public.household_people
  drop constraint if exists household_people_portion_check,
  add constraint household_people_portion_check
    check (portion in ('small_adult', 'adult', 'large_adult', 'xl_adult', 'teen', 'child', 'small'));

-- Same as in 0010, with the adult sizes: anything else is still stored as "adult".
create or replace function public.update_my_member_prefs(p_dislikes text[], p_portion text, p_mild boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  update household_members
     set dislikes = coalesce(p_dislikes, '{}'),
         portion  = case when p_portion in ('small_adult', 'adult', 'large_adult', 'xl_adult', 'teen', 'child', 'small')
                         then p_portion else 'adult' end,
         mild     = coalesce(p_mild, false)
   where user_id = auth.uid();
end $$;

revoke all on function public.update_my_member_prefs(text[], text, boolean) from public, anon;
grant execute on function public.update_my_member_prefs(text[], text, boolean) to authenticated;

notify pgrst, 'reload schema';
