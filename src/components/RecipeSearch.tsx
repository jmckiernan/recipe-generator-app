// "Search recipes" on Tonight and Week plan: a small search box over every recipe
// (the same search as Collections, components/useRecipeSearch), with the top few
// matches and a link to see them all on Collections. Works offline.
// "Made with…" under the box picks recipes by appliance from every recipe too, so it
// isn't narrowed by tonight's filters (meal, time, shopping…) the way the filter one is.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { minutesLabel } from '../domain/userRecipe';
import { gearCounts, hasQuery } from '../domain/search';
import { gearLabel } from '../domain/equipment';
import type { RecipeTypeId } from '../domain/recipeTypes';
import { useT } from '../i18n/LanguageProvider';
import { useRecipeSearch, useSafeRecipes } from './useRecipeSearch';
import { SearchBox } from './SearchBox';
import { MadeWithPicker } from './MadeWithPicker';
import { Muted, useColors } from './ui';
import type { PressState } from './layout';

const SHOWN = 5;

export function RecipeSearch({ types, testID }: { types?: RecipeTypeId[]; testID?: string }) {
  const { t } = useT();
  const C = useColors();
  const [query, setQuery] = useState('');
  const [gear, setGear] = useState<string[]>([]);
  const pool = useSafeRecipes();
  const counts = useMemo(() => gearCounts(pool), [pool]);
  const { hits, searched, pending } = useRecipeSearch(query, { gear, types });
  const asked = hasQuery(searched) || gear.length > 0;
  const what = [hasQuery(searched) && `“${searched}”`, ...gear.map(gearLabel)].filter(Boolean).join(' + ');
  const seeAll = () =>
    router.push({
      pathname: '/collections',
      params: { ...(query.trim() ? { q: query.trim() } : {}), ...(gear.length ? { gear: gear.join(',') } : {}) },
    });

  return (
    <View style={{ gap: 8 }}>
      <SearchBox
        value={query}
        onChange={setQuery}
        placeholder={t('library.search.placeholderShort')}
        onSubmit={() => (query.trim() || gear.length) && seeAll()}
        testID={testID}
      />
      <MadeWithPicker
        value={gear}
        onChange={setGear}
        counts={counts}
        label={t('library.search.madeWithLabel')}
        sheetIntro={t('library.search.madeWithIntro')}
      />
      {asked && !pending && hits.length === 0 && <Muted>{t('library.search.emptyTitle', { what })}</Muted>}
      {asked &&
        hits.slice(0, SHOWN).map(({ recipe: r }) => (
          <Pressable
            key={r.id}
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: r.id } })}
            style={({ hovered }: PressState) => ({
              paddingVertical: 8,
              paddingHorizontal: 10,
              borderRadius: 10,
              backgroundColor: hovered ? C.primarySoft : 'transparent',
            })}
          >
            <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }} numberOfLines={1}>
              {r.title}
            </Text>
            <Text style={{ fontSize: 13, color: C.muted }} numberOfLines={1}>
              {minutesLabel(r)}
            </Text>
          </Pressable>
        ))}
      {asked && hits.length > 0 && (
        <Pressable onPress={seeAll} accessibilityRole="link" hitSlop={6}>
          <Text style={{ color: C.primary, fontWeight: '600' }}>{t('library.search.seeAllResults', { count: hits.length })}</Text>
        </Pressable>
      )}
    </View>
  );
}
