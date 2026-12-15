-- Admin → Recipe bank (0017): only the admin reads drafts and changes the bank, every
-- change is logged, and 0007's rules still hold (no going back to draft, no deleting
-- what phones may have, retiring takes the versions along).
-- Run after auth_stub.sql and every migration, in order:
--   psql -v ON_ERROR_STOP=1 -d fc_test -f auth_stub.sql $(for f in ../migrations/00*.sql; do printf -- '-f %s ' "$f"; done) -f admin_recipe_bank_test.sql
-- (README, "Checks", has the full command.)

delete from public.admin_activity;
delete from public.app_admins;
delete from public.recipe_bank where variant_of is not null;
delete from public.recipe_bank;

insert into auth.users (id, email) values
  ('a0000000-0000-0000-0000-00000000000a', 'owner@example.com'),
  ('b0000000-0000-0000-0000-00000000000b', 'bea@example.com')
on conflict (id) do update set email = excluded.email;
insert into public.app_admins (user_id) values ('a0000000-0000-0000-0000-00000000000a');

-- A published recipe with a published quick version and a retired high-protein one,
-- a draft with a draft version, a rough draft from someone's AI request, and a
-- retired recipe. Written as the database owner, like the command-line tool.
insert into public.recipe_bank (id, status, origin, recipe) values
  ('chili', 'published', 'generated', '{"title": "Chili", "minutes": 40, "tags": ["dinner"],
     "ingredients": [{"name": "beans", "use": "all", "amount": "2 cans"}, {"name": "onion", "use": "half"}],
     "steps": ["Chop the onion.", "Simmer it all."], "baby": {"ok": true, "tips": ["Mash the beans."]}}'),
  ('tacos', 'draft', 'generated', '{"title": "Tacos", "minutes": 20,
     "ingredients": [{"name": "tortilla", "use": "all"}], "steps": ["Fill them."]}'),
  ('ai-soup', 'draft', 'ai-request', '{"title": "Someone''s soup", "minutes": 30,
     "ingredients": [{"name": "carrot", "use": "all"}], "steps": ["Boil."]}'),
  ('old-dish', 'retired', 'generated', '{"title": "Old dish", "minutes": 10,
     "ingredients": [{"name": "egg", "use": "all"}], "steps": ["Fry."]}');
insert into public.recipe_bank (id, status, origin, variant_of, variant, recipe) values
  ('chili-quick', 'published', 'generated', 'chili', 'quick', '{"title": "20-minute chili", "minutes": 20,
     "ingredients": [{"name": "beans", "use": "all"}], "steps": ["Heat."]}'),
  ('chili-high-protein', 'retired', 'generated', 'chili', 'high-protein', '{"title": "High-protein chili", "minutes": 40,
     "ingredients": [{"name": "beef", "use": "all"}], "steps": ["Brown it."]}'),
  ('tacos-quick', 'draft', 'generated', 'tacos', 'quick', '{"title": "Quick tacos", "minutes": 10,
     "ingredients": [{"name": "tortilla", "use": "all"}], "steps": ["Fill."]}');

-- ---------- Not an admin ----------

set role authenticated;
select set_config('test.uid', 'b0000000-0000-0000-0000-00000000000b', false);
do $$
begin
  assert (select count(*) from public.recipe_bank where status = 'draft') = 0, 'FAIL: a non-admin can read drafts';
  assert (select count(*) from public.recipe_bank) = 4, 'FAIL: published and retired stay readable';
  begin
    perform public.admin_bank_summary();
    raise exception 'FAIL: a non-admin read the summary';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_bank_set_status('tacos', 'published');
    raise exception 'FAIL: a non-admin published a recipe';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_bank_update('chili', '{"title": "Mine now"}');
    raise exception 'FAIL: a non-admin edited a recipe';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.admin_bank_delete_draft('tacos');
    raise exception 'FAIL: a non-admin deleted a draft';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.recipe_bank set status = 'retired' where id = 'chili';
    raise exception 'FAIL: a non-admin wrote to the table';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ---------- The admin ----------

select set_config('test.uid', 'a0000000-0000-0000-0000-00000000000a', false);
do $$
declare
  s jsonb;
  r jsonb;
begin
  -- Reads everything, drafts included.
  assert (select count(*) from public.recipe_bank) = 7, 'FAIL: the admin sees every row';
  s := public.admin_bank_summary();
  assert (s ->> 'published')::int = 2 and (s ->> 'published_versions')::int = 1, format('FAIL: published %s', s);
  assert (s ->> 'draft')::int = 3 and (s ->> 'draft_ai_request')::int = 1, format('FAIL: drafts %s', s);
  assert (s ->> 'retired')::int = 2, format('FAIL: retired %s', s);

  -- A version can't be published before its main recipe; publishing the main
  -- publishes its draft version with it.
  begin
    perform public.admin_bank_set_status('tacos-quick', 'published');
    raise exception 'FAIL: published a version before its main recipe';
  exception when invalid_parameter_value then null;
  end;
  r := public.admin_bank_set_status('tacos', 'published');
  assert r -> 'changed' = '["tacos", "tacos-quick"]'::jsonb, format('FAIL: publish %s', r);
  assert (select status from public.recipe_bank where id = 'tacos-quick') = 'published', 'FAIL: version not published';
  -- Again: nothing to do, nothing logged.
  r := public.admin_bank_set_status('tacos', 'published');
  assert r -> 'changed' = '[]'::jsonb, format('FAIL: publishing twice %s', r);

  -- Retiring takes the live versions along (the retired one is already retired).
  r := public.admin_bank_set_status('chili', 'retired');
  assert r -> 'changed' = '["chili", "chili-quick"]'::jsonb, format('FAIL: retire %s', r);
  assert (select status from public.recipe_bank where id = 'chili-quick') = 'retired', 'FAIL: version not retired';
  -- Bringing it back leaves the versions retired; each comes back on its own.
  r := public.admin_bank_set_status('chili', 'published');
  assert r -> 'changed' = '["chili"]'::jsonb, format('FAIL: bring back %s', r);
  assert (select status from public.recipe_bank where id = 'chili-quick') = 'retired', 'FAIL: a version came back with it';
  r := public.admin_bank_set_status('chili-quick', 'published');
  assert r -> 'changed' = '["chili-quick"]'::jsonb, format('FAIL: bring back a version %s', r);

  -- Never back to draft, and only published or retired.
  begin
    perform public.admin_bank_set_status('chili', 'draft');
    raise exception 'FAIL: went back to draft';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_bank_set_status('nope', 'retired');
    raise exception 'FAIL: changed a recipe that isn''t there';
  exception when no_data_found then null;
  end;
end $$;

-- ---------- Editing ----------

do $$
declare
  r      jsonb;
  before timestamptz;
begin
  select updated_at into before from public.recipe_bank where id = 'chili';
  -- A new title and an amount: the baby review goes, since the ingredients changed.
  r := public.admin_bank_update('chili', (select recipe from public.recipe_bank where id = 'chili')
         || '{"title": "  Three-bean chili ", "ingredients": [{"name": "beans", "use": "all", "amount": "3 cans"}, {"name": "onion", "use": "half"}]}');
  assert r -> 'changed' = '["baby", "ingredients", "title"]'::jsonb, format('FAIL: changed keys %s', r -> 'changed');
  assert (r ->> 'baby_review_dropped')::boolean, 'FAIL: baby review kept after the ingredients changed';
  assert (select title from public.recipe_bank where id = 'chili') = 'Three-bean chili', 'FAIL: the trigger refills the title';
  assert (select updated_at from public.recipe_bank where id = 'chili') > before, 'FAIL: phones need a new updated_at';
  assert not ((select recipe from public.recipe_bank where id = 'chili') ? 'baby'), 'FAIL: review still in the recipe';

  -- The row decides id and version, whatever the JSON says.
  r := public.admin_bank_update('chili-quick', (select recipe from public.recipe_bank where id = 'chili-quick')
         || '{"id": "something-else", "variantOf": "tacos", "minutes": 18}');
  assert r -> 'recipe' ->> 'id' = 'chili-quick' and r -> 'recipe' ->> 'variantOf' = 'chili', format('FAIL: id or version moved %s', r -> 'recipe');
  assert (select minutes from public.recipe_bank where id = 'chili-quick') = 18, 'FAIL: minutes';

  -- Unchanged: nothing written.
  r := public.admin_bank_update('tacos', (select recipe from public.recipe_bank where id = 'tacos'));
  assert r -> 'changed' = '[]'::jsonb, format('FAIL: no-op edit %s', r);
  -- Only what the database tidies (tags are stored as []): no change, no log entry.
  r := public.admin_bank_update('tacos', (select recipe from public.recipe_bank where id = 'tacos')
         || '{"tags": ["  "], "title": " Tacos "}');
  assert r -> 'changed' = '[]'::jsonb, format('FAIL: tidy-only edit %s', r);

  -- 0007's checks still apply.
  begin
    perform public.admin_bank_update('tacos', '{"title": "Tacos", "minutes": 20, "ingredients": [], "steps": ["Fill them."]}');
    raise exception 'FAIL: saved a recipe with no ingredients';
  exception when raise_exception then
    null;
  end;
  begin
    perform public.admin_bank_update('tacos', '"just text"');
    raise exception 'FAIL: saved a non-object';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- ---------- Deleting drafts ----------

do $$
declare r jsonb;
begin
  begin
    perform public.admin_bank_delete_draft('chili');
    raise exception 'FAIL: deleted a published recipe';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.admin_bank_delete_draft('old-dish');
    raise exception 'FAIL: deleted a retired recipe';
  exception when invalid_parameter_value then null;
  end;
  r := public.admin_bank_delete_draft('ai-soup');
  assert r -> 'deleted' = '["ai-soup"]'::jsonb, format('FAIL: delete %s', r);
  assert not exists (select 1 from public.recipe_bank where id = 'ai-soup'), 'FAIL: still there';
end $$;

-- A draft with a draft version goes with it.
reset role;
insert into public.recipe_bank (id, status, recipe) values
  ('wraps', 'draft', '{"title": "Wraps", "minutes": 10, "ingredients": [{"name": "tortilla", "use": "all"}], "steps": ["Roll."]}');
insert into public.recipe_bank (id, status, variant_of, variant, recipe) values
  ('wraps-high-protein', 'draft', 'wraps', 'high-protein', '{"title": "Protein wraps", "minutes": 10, "ingredients": [{"name": "chicken", "use": "all"}], "steps": ["Roll."]}');
set role authenticated;
do $$
declare r jsonb;
begin
  r := public.admin_bank_delete_draft('wraps');
  assert r -> 'deleted' = '["wraps", "wraps-high-protein"]'::jsonb, format('FAIL: delete with version %s', r);
end $$;

-- ---------- The log ----------

reset role;
do $$
declare e record;
begin
  -- publish tacos, retire chili, bring back chili, bring back chili-quick,
  -- 2 edits, 2 deletes. No entry for the change that changed nothing.
  assert (select count(*) from public.admin_activity) = 8, format('FAIL: %s log entries', (select count(*) from public.admin_activity));
  assert (select count(*) from public.admin_activity where actor_id = 'a0000000-0000-0000-0000-00000000000a') = 8, 'FAIL: entries not stamped with the admin';
  select * into e from public.admin_activity where action = 'bank_status' order by id limit 1;
  assert e.detail = '{"id": "tacos", "title": "Tacos", "old": "draft", "new": "published", "versions": ["tacos-quick"]}'::jsonb, format('FAIL: status detail %s', e.detail);
  select * into e from public.admin_activity where action = 'bank_edit' order by id limit 1;
  assert e.detail ->> 'title' = 'Three-bean chili' and (e.detail ->> 'baby_review_dropped')::boolean
     and e.detail -> 'changed' = '["baby", "ingredients", "title"]'::jsonb, format('FAIL: edit detail %s', e.detail);
  select * into e from public.admin_activity where action = 'bank_delete' order by id desc limit 1;
  assert e.detail -> 'deleted' = '["wraps", "wraps-high-protein"]'::jsonb, format('FAIL: delete detail %s', e.detail);
end $$;

delete from public.recipe_bank where variant_of is not null;
delete from public.recipe_bank;
delete from public.admin_activity;
delete from public.app_admins;

select 'admin recipe bank tests passed' as result;
