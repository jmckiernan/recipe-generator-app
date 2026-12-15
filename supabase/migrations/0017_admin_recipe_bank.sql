-- FridgeChef: the recipe bank from Admin → Recipe bank.
-- Run after 0001–0016 in the Supabase SQL Editor (safe to run again).
--
-- Until now the bank (0007_recipe_bank.sql) was only managed with the command-line
-- tool (scripts/recipe-bank). This lets the admin, from the app:
-- - read every recipe, drafts included (phones still see only published and retired);
-- - publish drafts, retire recipes and bring retired ones back;
-- - fix a recipe (its whole JSON; 0007's trigger checks it and refills the search columns);
-- - delete drafts, which never reached phones.
-- Every change goes through an admin-only function that checks app_admins first
-- (admin_guard() from 0016) and writes the activity log in the same step. 0007's rules
-- still hold: a published recipe never goes back to draft and is never deleted, and
-- retiring a recipe retires its versions.

do $$
begin
  if to_regclass('public.recipe_bank') is null then
    raise exception 'Run 0007_recipe_bank.sql first, then this file.';
  end if;
  if to_regprocedure('public.admin_guard()') is null or to_regprocedure('public.admin_log(text, uuid, jsonb)') is null then
    raise exception 'Run 0016_admin_controls.sql first, then this file.';
  end if;
end $$;

-- The admin can read every row, drafts included. (Phones keep 0007's policy:
-- published and retired only. Policies add up, so this changes nothing for them.)
drop policy if exists recipe_bank_admin_read on public.recipe_bank;
create policy recipe_bank_admin_read on public.recipe_bank
  for select to authenticated using (public.is_admin());

-- Searching by title from Admin.
create index if not exists recipe_bank_title_lower on public.recipe_bank (lower(title));

-- How many recipes are in each state.
create or replace function public.admin_bank_summary() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  out jsonb;
begin
  perform public.admin_guard();
  select jsonb_build_object(
      'published', count(*) filter (where b.status = 'published'),
      'published_versions', count(*) filter (where b.status = 'published' and b.variant_of is not null),
      'draft', count(*) filter (where b.status = 'draft'),
      'draft_ai_request', count(*) filter (where b.status = 'draft' and b.origin = 'ai-request'),
      'retired', count(*) filter (where b.status = 'retired'),
      'last_change_at', max(b.updated_at),
      'newest_draft_at', max(b.created_at) filter (where b.status = 'draft'))
    into out
    from public.recipe_bank b;
  return out;
end $$;

-- Publish a draft, retire a recipe, or bring a retired one back.
-- - Publishing a main recipe publishes its draft versions with it (as the tool's
--   `publish` does). A version can only be published once its main recipe is.
-- - Retiring retires its versions too (0007's trigger).
-- - Bringing a main recipe back leaves its versions retired: one may have been
--   retired on purpose. Bring each back on its own page.
-- Returns {status, changed: [ids]}.
create or replace function public.admin_bank_set_status(p_id text, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r         record;
  v_main    text;
  v_changed jsonb;
begin
  perform public.admin_guard();
  if p_status is null or p_status not in ('published', 'retired') then
    raise exception 'Pick published or retired.' using errcode = '22023';
  end if;
  select b.id, b.status, b.variant_of, b.title into r from public.recipe_bank b where b.id = p_id for update;
  if not found then
    raise exception 'There''s no recipe "%" in the bank.', p_id using errcode = 'P0002';
  end if;
  if r.status = p_status then
    return jsonb_build_object('status', p_status, 'changed', '[]'::jsonb);
  end if;
  if p_status = 'published' and r.variant_of is not null then
    select b.status into v_main from public.recipe_bank b where b.id = r.variant_of;
    if v_main is distinct from 'published' then
      raise exception 'Publish its main recipe (%) first.', r.variant_of using errcode = '22023';
    end if;
  end if;

  -- What else changes with it, read before the change.
  if p_status = 'retired' then
    select coalesce(jsonb_agg(b.id order by b.id), '[]'::jsonb) into v_changed
      from public.recipe_bank b where b.variant_of = p_id and b.status <> 'retired';
  elsif r.status = 'draft' and r.variant_of is null then
    select coalesce(jsonb_agg(b.id order by b.id), '[]'::jsonb) into v_changed
      from public.recipe_bank b where b.variant_of = p_id and b.status = 'draft';
  else
    v_changed := '[]'::jsonb;
  end if;

  update public.recipe_bank b set status = p_status where b.id = p_id;
  if p_status = 'published' and r.status = 'draft' and r.variant_of is null then
    update public.recipe_bank b set status = 'published' where b.variant_of = p_id and b.status = 'draft';
  end if;

  perform public.admin_log('bank_status', null, jsonb_build_object(
    'id', p_id, 'title', r.title, 'old', r.status, 'new', p_status, 'versions', v_changed));
  return jsonb_build_object('status', p_status, 'changed', jsonb_build_array(p_id) || v_changed);
end $$;

-- Replace a recipe's JSON (fix a typo, an amount, a step, the tags…). 0007's trigger
-- checks it, keeps the row's id and version, and refills the search columns; phones
-- download a published recipe again on their next check. If the ingredients or steps
-- change, the baby review (scripts/recipe-bank/baby.ts) no longer fits, so it's
-- dropped: the app's own rules decide until the tool reviews the recipe again.
-- Returns {changed: [top-level keys], baby_review_dropped, recipe}.
create or replace function public.admin_bank_update(p_id text, p_recipe jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r         record;
  v_new     jsonb := p_recipe;
  v_after   jsonb;
  v_dropped boolean := false;
  v_keys    jsonb;
begin
  perform public.admin_guard();
  if jsonb_typeof(p_recipe) is distinct from 'object' then
    raise exception 'The recipe must be a JSON object.' using errcode = '22023';
  end if;
  select b.recipe, b.status, b.title into r from public.recipe_bank b where b.id = p_id for update;
  if not found then
    raise exception 'There''s no recipe "%" in the bank.', p_id using errcode = 'P0002';
  end if;
  if v_new ? 'baby' and (v_new -> 'ingredients' is distinct from r.recipe -> 'ingredients'
                         or v_new -> 'steps' is distinct from r.recipe -> 'steps') then
    v_new := v_new - 'baby';
    v_dropped := true;
  end if;
  if v_new = r.recipe then
    return jsonb_build_object('changed', '[]'::jsonb, 'baby_review_dropped', false, 'recipe', r.recipe);
  end if;

  update public.recipe_bank b set recipe = v_new where b.id = p_id returning b.recipe into v_after;

  select coalesce(jsonb_agg(k order by k), '[]'::jsonb) into v_keys
    from (select jsonb_object_keys(v_after) as k union select jsonb_object_keys(r.recipe)) keys
   where v_after -> k is distinct from r.recipe -> k;
  -- What the database tidies itself (tag case, spaces around the title) isn't a change.
  if v_keys <> '[]'::jsonb then
    perform public.admin_log('bank_edit', null, jsonb_build_object(
      'id', p_id, 'title', v_after ->> 'title', 'status', r.status, 'changed', v_keys,
      'baby_review_dropped', v_dropped));
  end if;
  return jsonb_build_object('changed', v_keys, 'baby_review_dropped', v_dropped, 'recipe', v_after);
end $$;

-- Delete a draft (and its draft versions). Drafts never reached phones, so nothing
-- is left behind; anything else must be retired instead. Returns {deleted: [ids]}.
create or replace function public.admin_bank_delete_draft(p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r         record;
  v_deleted jsonb;
begin
  perform public.admin_guard();
  select b.status, b.title into r from public.recipe_bank b where b.id = p_id for update;
  if not found then
    raise exception 'There''s no recipe "%" in the bank.', p_id using errcode = 'P0002';
  end if;
  if r.status <> 'draft' then
    raise exception 'Only drafts can be deleted: phones may already have this recipe. Retire it instead.' using errcode = '22023';
  end if;
  if exists (select 1 from public.recipe_bank b where b.variant_of = p_id and b.status <> 'draft') then
    raise exception 'A version of this recipe is published or retired, so it has to stay. Retire it instead.' using errcode = '22023';
  end if;
  with gone as (delete from public.recipe_bank b where b.variant_of = p_id returning b.id)
  select coalesce(jsonb_agg(gone.id order by gone.id), '[]'::jsonb) into v_deleted from gone;
  delete from public.recipe_bank b where b.id = p_id;
  v_deleted := jsonb_build_array(p_id) || v_deleted;
  perform public.admin_log('bank_delete', null, jsonb_build_object('id', p_id, 'title', r.title, 'deleted', v_deleted));
  return jsonb_build_object('deleted', v_deleted);
end $$;

revoke all on function public.admin_bank_summary() from public, anon;
revoke all on function public.admin_bank_set_status(text, text) from public, anon;
revoke all on function public.admin_bank_update(text, jsonb) from public, anon;
revoke all on function public.admin_bank_delete_draft(text) from public, anon;
grant execute on function public.admin_bank_summary() to authenticated;
grant execute on function public.admin_bank_set_status(text, text) to authenticated;
grant execute on function public.admin_bank_update(text, jsonb) to authenticated;
grant execute on function public.admin_bank_delete_draft(text) to authenticated;

notify pgrst, 'reload schema';
