-- Recipe bank checks. Run after auth_stub.sql and 0004_recipe_bank.sql:
--   psql -v ON_ERROR_STOP=1 -f auth_stub.sql -f ../migrations/0004_recipe_bank.sql -f recipe_bank_test.sql
-- Writes run as the database owner, like our tools with the service_role key.

-- A main recipe, a draft, and a quick version.
insert into public.recipe_bank (id, status, recipe) values
  ('chicken-stir-fry', 'published', '{
     "id": "something-else", "source": "ai", "title": "  Chicken stir-fry ", "minutes": 25, "activeMinutes": 15,
     "kind": "recipe", "cuisine": "Asian", "servings": 4, "mainProtein": "Chicken",
     "tags": ["Dinner", "quick", "dinner"],
     "nutrition": {"kcal": 480, "protein": 41.6, "carbs": 30, "fat": 18},
     "ingredients": [{"name": "Chicken", "use": "all"}, {"name": "bell pepper", "use": "all"},
                     {"name": "rice", "use": "some", "optional": true}],
     "steps": ["Slice the chicken.", "Stir-fry everything."]
   }'),
  ('secret-draft', 'draft', '{"title": "Not ready", "minutes": 10,
     "ingredients": [{"name": "egg", "use": "all"}], "steps": ["Wait."]}');
insert into public.recipe_bank (id, status, variant_of, variant, recipe) values
  ('chicken-stir-fry-quick', 'published', 'chicken-stir-fry', 'quick', '{"title": "15-minute chicken stir-fry", "minutes": 15,
     "ingredients": [{"name": "chicken", "use": "all"}], "steps": ["Stir-fry it."]}');

-- The trigger fills the search columns and stamps the JSON copy.
do $$
declare b public.recipe_bank;
begin
  select * into b from public.recipe_bank where id = 'chicken-stir-fry';
  if b.title <> 'Chicken stir-fry' then raise exception 'FAIL: title not trimmed: %', b.title; end if;
  if b.minutes <> 25 or b.active_minutes <> 15 or b.servings <> 4 then raise exception 'FAIL: times/servings'; end if;
  if b.kcal <> 480 or b.protein_g <> 42 then raise exception 'FAIL: nutrition columns % %', b.kcal, b.protein_g; end if;
  if b.cuisine <> 'asian' or b.main_protein <> 'chicken' then raise exception 'FAIL: cuisine/main protein'; end if;
  if b.tags <> array['dinner', 'quick'] then raise exception 'FAIL: tags %', b.tags; end if;
  if not (b.ingredients @> array['chicken', 'bell pepper', 'rice']) then raise exception 'FAIL: ingredients %', b.ingredients; end if;
  if b.recipe->>'id' <> 'chicken-stir-fry' or b.recipe->>'source' <> 'bank' then raise exception 'FAIL: JSON not stamped'; end if;
  if b.recipe ? 'variantOf' then raise exception 'FAIL: main recipe has variantOf'; end if;
  if b.recipe->>'title' <> 'Chicken stir-fry' or b.recipe->'tags' <> '["dinner", "quick"]'::jsonb then
    raise exception 'FAIL: JSON title/tags not cleaned: % %', b.recipe->>'title', b.recipe->'tags';
  end if;

  select * into b from public.recipe_bank where id = 'chicken-stir-fry-quick';
  if b.recipe->>'variantOf' <> 'chicken-stir-fry' or b.recipe->>'variant' <> 'quick' then
    raise exception 'FAIL: version JSON not stamped';
  end if;
  if b.servings <> 2 then raise exception 'FAIL: servings default'; end if;
end $$;

-- Bad recipes are refused with a reason.
do $$
declare
  bad text[] := array[
    '{"minutes": 10, "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 0, "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": "ten", "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "activeMinutes": 20, "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "ingredients": [], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "ingredients": [{"name": "egg", "use": "lots"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "ingredients": [{"name": " ", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "ingredients": [{"name": "egg", "use": "all"}], "steps": []}',
    '{"title": "t", "minutes": 10, "ingredients": [{"name": "egg", "use": "all"}], "steps": [""]}',
    '{"title": "t", "minutes": 10, "kind": "snack", "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "nutrition": {"kcal": 100}, "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "servings": 0, "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "tags": ["ok", 3], "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "cuisine": 5, "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "ingredients": [{"name": "egg", "use": "all", "optional": "yes"}], "steps": ["x"]}',
    '{"title": "t", "minutes": 10, "ingredients": [{"name": "egg", "use": "all", "amount": 2}], "steps": ["x"]}',
    '["not", "an", "object"]'
  ];
  j text;
begin
  foreach j in array bad loop
    begin
      insert into public.recipe_bank (id, recipe) values ('bad-recipe', j::jsonb);
      raise exception 'FAIL: accepted bad recipe %', j;
    exception when raise_exception then
      if sqlerrm like 'FAIL%' then raise; end if;
    end;
  end loop;

  begin
    insert into public.recipe_bank (id, recipe) values ('Bad Id!', '{"title": "t", "minutes": 1,
      "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}');
    raise exception 'FAIL: accepted a bad id';
  exception when check_violation then null;
  end;
  begin
    insert into public.recipe_bank (id, variant_of, variant, recipe) values ('stir-fry-quick-quick',
      'chicken-stir-fry-quick', 'high-protein', '{"title": "t", "minutes": 1,
      "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}');
    raise exception 'FAIL: accepted a version of a version';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    insert into public.recipe_bank (id, variant_of, variant, recipe) values ('another-quick',
      'chicken-stir-fry', 'quick', '{"title": "t", "minutes": 1,
      "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}');
    raise exception 'FAIL: accepted a second quick version';
  exception when unique_violation then null;
  end;
  begin
    insert into public.recipe_bank (id, variant_of, recipe) values ('half-version',
      'chicken-stir-fry', '{"title": "t", "minutes": 1, "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}');
    raise exception 'FAIL: accepted variant_of without variant';
  exception when check_violation then null;
  end;
  begin
    update public.recipe_bank set status = 'draft' where id = 'chicken-stir-fry';
    raise exception 'FAIL: un-published a recipe';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  begin
    delete from public.recipe_bank where id = 'chicken-stir-fry';
    raise exception 'FAIL: deleted a recipe that has versions';
  exception when foreign_key_violation then null;
  end;
end $$;

-- Editing bumps updated_at, so phones download the change.
create temp table before_edit as select updated_at from public.recipe_bank where id = 'chicken-stir-fry';
update public.recipe_bank set recipe = recipe || '{"minutes": 30}' where id = 'chicken-stir-fry';
do $$ begin
  if (select updated_at from public.recipe_bank where id = 'chicken-stir-fry') <= (select updated_at from before_edit) then
    raise exception 'FAIL: updated_at not bumped';
  end if;
end $$;

-- The app (signed out or in) sees published recipes and nothing else, and can't write.
grant select on before_edit to anon, authenticated;
set role anon;
do $$ begin
  if (select count(*) from public.recipe_bank) <> 2 then raise exception 'FAIL: anon should see 2 published recipes'; end if;
  if exists (select 1 from public.recipe_bank where id = 'secret-draft') then raise exception 'FAIL: anon sees a draft'; end if;
  begin
    insert into public.recipe_bank (id, status, recipe) values ('evil', 'published', '{"title": "t", "minutes": 1,
      "ingredients": [{"name": "egg", "use": "all"}], "steps": ["x"]}');
    raise exception 'FAIL: anon inserted a recipe';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.recipe_bank set status = 'retired';
    raise exception 'FAIL: anon updated recipes';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.recipe_bank;
    raise exception 'FAIL: anon deleted recipes';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

set role authenticated;
select set_config('test.uid', 'aaaaaaaa-0000-0000-0000-000000000001', false);
do $$ begin
  if (select count(*) from public.recipe_bank) <> 2 then raise exception 'FAIL: signed-in user should see 2 recipes'; end if;
  begin
    update public.recipe_bank set recipe = '{}';
    raise exception 'FAIL: signed-in user updated recipes';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- Retiring the main recipe retires its version; phones still see both, marked retired.
update public.recipe_bank set status = 'retired' where id = 'chicken-stir-fry';
set role anon;
do $$ begin
  if (select count(*) from public.recipe_bank where status = 'retired') <> 2 then
    raise exception 'FAIL: version not retired with its main recipe';
  end if;
end $$;
reset role;

\echo ALL RECIPE BANK CHECKS PASSED
