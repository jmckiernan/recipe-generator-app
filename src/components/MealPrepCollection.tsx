// The Meal prep collection on the Meal prep page (domain/mealPrepCollection): where the
// plan's dishes come from. Search any recipe to add it; what you added and what you took
// out are listed, each a tap from changing back; the rest are the app's picks, all of
// them a link away on Collections.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Link } from 'expo-router';
import { useAppData } from '../state';
import type { Collection } from '../domain/collections';
import { MEAL_PREP_ICON, MEAL_PREP_ID } from '../domain/mealPrepCollection';
import { violatesAllergies } from '../domain/taste';
import type { Recipe } from '../domain/types';
import { PickRow, useCollectionEditing, useInMealPrep } from './MyCollections';
import { SearchBox } from './SearchBox';
import { useRecipeSearch } from './useRecipeSearch';
import { Card, H2, Muted, Row, useColors } from './ui';
import { useT } from '../i18n/LanguageProvider';

const PAGE = 20;

export function MealPrepCollectionCard({ collection }: { collection: Collection }) {
  const { t } = useT();
  const C = useColors();
  const { mealPrepChoices, findRecipe, planningProfile } = useAppData();
  const edit = useCollectionEditing();
  const inIt = useInMealPrep();
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const search = useRecipeSearch(query);
  const allergies = planningProfile.allergies;

  // Your changes, newest first: the recipes you added, and the app's picks you took out.
  const { added, takenOut } = useMemo(() => {
    const find = (ids: string[]) => ids.flatMap((id) => findRecipe(id) ?? []);
    return {
      added: find(mealPrepChoices.filter((c) => c.in).map((c) => c.recipeId)),
      takenOut: find(mealPrepChoices.filter((c) => !c.in).map((c) => c.recipeId)),
    };
  }, [mealPrepChoices, findRecipe]);
  const appPicks = useMemo(() => {
    const yours = new Set(added.map((r) => r.id));
    return collection.entries.filter((e) => !yours.has(e.recipe.id)).length;
  }, [collection, added]);

  const row = (r: Recipe) => (
    <PickRow
      key={r.id}
      r={r}
      added={inIt(r)}
      unsafe={violatesAllergies(r, allergies)}
      onToggle={() => edit.setIn(MEAL_PREP_ID, r, !inIt(r))}
    />
  );
  const label = (text: string) => (
    <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 6 }}>{text}</Text>
  );
  const results = search.hits.map((h) => h.recipe);

  return (
    <View testID="meal-prep-collection">
      <Card style={{ gap: 8 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>{`${MEAL_PREP_ICON} ${collection.title}`}</H2>
          <Link href={{ pathname: '/collections', params: { c: MEAL_PREP_ID } }} asChild>
            <Pressable accessibilityRole="link" hitSlop={8}>
              <Text style={{ color: C.primary, fontWeight: '600' }}>{t('library.collectionsScreen.seeAll', { count: collection.entries.length })}</Text>
            </Pressable>
          </Link>
        </Row>
        <Muted>{t('plan.mealPrep.collectionBody')}</Muted>
        <SearchBox value={query} onChange={setQuery} placeholder={t('plan.mealPrep.searchToAdd')} testID="meal-prep-search" />
        {search.active ? (
          results.length === 0 ? (
            <Muted>{search.pending ? t('common.loading') : t('library.myCollections.pickerNone')}</Muted>
          ) : (
            <View>
              {results.slice(0, limit).map(row)}
              {results.length > limit && (
                <Pressable onPress={() => setLimit(limit + PAGE)} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: 10 }}>
                  <Text style={{ color: C.primary, fontWeight: '600' }}>{t('library.collectionsScreen.showMore', { count: results.length - limit })}</Text>
                </Pressable>
              )}
            </View>
          )
        ) : (
          <>
            {label(t('plan.mealPrep.addedByYou', { count: added.length }))}
            {added.length ? <View>{added.map(row)}</View> : <Muted>{t('plan.mealPrep.nothingAdded')}</Muted>}
            {takenOut.length > 0 && (
              <>
                {label(t('plan.mealPrep.takenOut', { count: takenOut.length }))}
                <View>{takenOut.map(row)}</View>
              </>
            )}
            <Muted>{t('plan.mealPrep.appPicks', { count: appPicks })}</Muted>
          </>
        )}
      </Card>
    </View>
  );
}
