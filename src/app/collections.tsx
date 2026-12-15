// Collections: the recipe bank, built-in recipes, and your saved recipes grouped
// into curated sets ("Weeknight in 20", "High-protein", each cuisine…). Each set
// shows how many you can make now from My Food. ?c=<id> opens one set in full.
// Recipes with an allergen for whoever you're cooking for are left out, as on Tonight.
// Search at the top finds collections and recipes by name, ingredient, cuisine, tag
// and gear ("vitamix", "creami", "no cook", "chicken"); "Made with" and the no-cook /
// no-bake / microwave chips narrow it further. All local (domain/search), works offline.
// ?q=, ?gear=air-fryer,ninja-creami and ?type=no-cook open with those set.

import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAppData } from '../state';
import { WhenReady } from '../components/WhenReady';
import { entryFor, sortEntries, entryStatus, sortOptions, type Collection, type CollectionEntry, type CollectionSort } from '../domain/collections';
import { expiringItems } from '../domain/matcher';
import { cleanGear, gearLabel } from '../domain/equipment';
import { gearCounts, hasQuery, searchCollections } from '../domain/search';
import { recipeTypeLabel, type RecipeTypeId } from '../domain/recipeTypes';
import { SearchBox } from '../components/SearchBox';
import { MadeWithPicker } from '../components/MadeWithPicker';
import { useRecipeSearch, useSafeRecipes, type RecipeSearch as RecipeSearchResult } from '../components/useRecipeSearch';
import { minutesLabel } from '../domain/userRecipe';
import { Button, Card, Chip, Muted, Row } from '../components/ui';
import { seasonalCollections } from '../domain/seasonal';
import { Grid, LinkCard, Page, Segmented, SectionTitle, useMainColumns, useWide, type PressState } from '../components/layout';
import { CookingFor } from '../components/CookingFor';
import { useCollections } from '../components/useCollections';
import { useSimpleMeals } from '../components/useSimpleMeals';
import { t as tr } from '../i18n';
import { useT } from '../i18n/LanguageProvider';
import { makeStyles } from '../components/useTheme';

/** Recipes shown in each row on the overview. */
const ROW = 12;
/** Recipes shown at a time on a full list. */
const PAGE_SIZE = 60;

const isSort = (s: string | undefined): s is CollectionSort => sortOptions().some((o) => o.value === s);

function canMakeLabel(c: Collection): string {
  return c.canMakeNow ? tr('library.collectionsScreen.canMakeNow', { count: c.canMakeNow }) : tr('library.collectionsScreen.noneNow');
}

function RecipeTile({ e, bookmarked, width }: { e: CollectionEntry; bookmarked?: boolean; width?: number }) {
  const { t } = useT();
  const st = useCollectionStyles();
  const r = e.recipe;
  const status = entryStatus(e);
  const origin = r.source === 'user' ? t('library.collectionsScreen.yourRecipe') : r.source === 'ai' ? t('library.collectionsScreen.savedIdea') : '';
  const meta = [minutesLabel(r), origin].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: r.id } })}
      style={({ hovered }: PressState) => [st.tile, width ? { width } : null, hovered && st.tileHover]}
    >
      <Text style={st.tileTitle} numberOfLines={2}>
        {bookmarked ? '🔖 ' : ''}
        {r.title}
      </Text>
      {meta ? <Text style={st.meta}>{meta}</Text> : null}
      {status ? (
        <Text style={[st.status, e.canMake && st.ready]} numberOfLines={1}>
          {e.canMake ? '✓ ' : ''}
          {status}
        </Text>
      ) : null}
    </Pressable>
  );
}

function Overview({ collections }: { collections: Collection[] }) {
  const { t } = useT();
  const st = useCollectionStyles();
  const { markOf } = useAppData();
  const [sort, setSort] = useState<CollectionSort>('default');
  const byCanMake = sort === 'can-make';
  // "Can make now": collections with the most you can make first, and those recipes first in each row.
  const shown = byCanMake ? [...collections].sort((a, b) => b.canMakeNow - a.canMakeNow) : collections;
  const { seasonal } = useLocalSearchParams<{ seasonal?: string }>();
  const open = (c: Collection) =>
    router.push({
      pathname: '/collections',
      params: { c: c.id, ...(byCanMake ? { sort: 'can-make' } : {}), ...(seasonal === '1' ? { seasonal: '1' } : {}) },
    });

  return (
    <>
      <Segmented
        label={t('library.collectionsScreen.order')}
        options={[
          { label: t('library.collections.sort.default'), value: 'default' as CollectionSort },
          { label: t('library.collections.sort.canMake'), value: 'can-make' as CollectionSort },
        ]}
        value={sort}
        onChange={setSort}
      />
      {shown.map((c) => (
        <View key={c.id} style={{ gap: 8 }}>
          <SectionTitle
            right={
              <Pressable onPress={() => open(c)} accessibilityRole="link" accessibilityLabel={t('library.collectionsScreen.seeAllLabel', { title: c.title })} hitSlop={8}>
                <Text style={st.link}>{t('library.collectionsScreen.seeAll', { count: c.entries.length })}</Text>
              </Pressable>
            }
          >
            {c.icon} {c.title}
          </SectionTitle>
          <Muted>
            {c.blurb} · <Text style={c.canMakeNow ? st.ready : undefined}>{canMakeLabel(c)}</Text>
          </Muted>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 4 }}>
            {sortEntries(c.entries, sort)
              .slice(0, ROW)
              .map((e) => (
                <RecipeTile key={e.recipe.id} e={e} width={200} bookmarked={markOf(e.recipe.id)?.bookmarked} />
              ))}
            <Pressable onPress={() => open(c)} accessibilityRole="link" style={[st.tile, st.more]}>
              <Text style={st.link}>{t('library.collectionsScreen.seeAll', { count: c.entries.length })}</Text>
            </Pressable>
          </ScrollView>
        </View>
      ))}
    </>
  );
}

function FullList({ c, initialSort }: { c: Collection; initialSort: CollectionSort }) {
  const { t } = useT();
  const st = useCollectionStyles();
  const { markOf } = useAppData();
  const [sort, setSort] = useState<CollectionSort>(initialSort);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const cols = useMainColumns(0, 240, 4);
  const sorted = sortEntries(c.entries, sort);
  return (
    <>
      <Muted>
        {c.blurb} · {t('common.recipes', { count: c.entries.length })} · <Text style={c.canMakeNow ? st.ready : undefined}>{canMakeLabel(c)}</Text>
      </Muted>
      <Segmented label={t('library.collectionsScreen.sort')} options={sortOptions()} value={sort} onChange={setSort} />
      <Grid columns={cols} gap={12}>
        {sorted.slice(0, limit).map((e) => (
          <RecipeTile key={e.recipe.id} e={e} bookmarked={markOf(e.recipe.id)?.bookmarked} />
        ))}
      </Grid>
      {sorted.length > limit && (
        <Pressable onPress={() => setLimit(limit + PAGE_SIZE)} accessibilityRole="button" style={st.showMore}>
          <Text style={st.link}>{t('library.collectionsScreen.showMore', { count: sorted.length - limit })}</Text>
        </Pressable>
      )}
    </>
  );
}

/** Simple meals have their own screen: 2, 3 or 4 ingredients, and what you can make now. */
function SimpleMealsLink() {
  const { t } = useT();
  const now = useSimpleMeals().canMake.length;
  return (
    <LinkCard
      href="/simple-meals"
      title={`🥄 ${t('library.simpleMealsScreen.title')}`}
      body={now ? t('library.simpleMealsScreen.linkBodyNow', { count: now }) : t('library.simpleMealsScreen.linkBody')}
    />
  );
}

/** The kind-of-recipe chips on Collections: who it's for, then the cooking methods. */
const CHIP_TYPES: RecipeTypeId[] = ['baby-friendly', 'no-cook', 'no-bake', 'microwave'];

const listParam = (v: string | undefined) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);

/** Search results: matching collections, then the recipes, best first. */
function SearchResults({
  collections,
  search,
  gear,
  types,
  onClear,
}: {
  collections: Collection[];
  search: RecipeSearchResult;
  gear: string[];
  types: RecipeTypeId[];
  onClear: () => void;
}) {
  const { t } = useT();
  const st = useCollectionStyles();
  const { markOf, items, planningProfile } = useAppData();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const cols = useMainColumns(0, 240, 4);
  const { hits, pending, searched } = search;
  const matched = useMemo(() => {
    const byName = hasQuery(searched) ? searchCollections(collections, searched) : [];
    // A picked "Made with" tool also brings up its collection.
    const byGear = collections.filter((c) => gear.some((g) => c.id === `gear-${g}`) && !byName.includes(c));
    return [...byName, ...byGear];
  }, [collections, searched, gear]);
  const expiring = useMemo(() => expiringItems(items, planningProfile.expiryWarnDays), [items, planningProfile.expiryWarnDays]);
  const shown = hits.slice(0, limit).map((h) => entryFor(h.recipe, items, planningProfile.staples, expiring));
  const what = [searched && `“${searched}”`, ...gear.map(gearLabel), ...types.map(recipeTypeLabel)].filter(Boolean).join(' + ');

  return (
    <View style={{ gap: 12 }} testID="search-results">
      {matched.length > 0 && (
        <View style={{ gap: 6 }}>
          <SectionTitle>{t('library.search.collectionsTitle')}</SectionTitle>
          <Row style={{ gap: 6 }}>
            {matched.map((c) => (
              <Chip
                key={c.id}
                label={`${c.icon} ${c.title} · ${c.entries.length}`}
                onPress={() => router.push({ pathname: '/collections', params: { c: c.id } })}
              />
            ))}
          </Row>
        </View>
      )}
      <SectionTitle right={hits.length ? <Muted>{t('common.recipes', { count: hits.length })}</Muted> : undefined}>
        {t('library.search.recipesTitle')}
      </SectionTitle>
      {hits.length === 0 ? (
        pending ? (
          <Muted>{t('common.loading')}</Muted>
        ) : (
          <Card>
            <Text style={st.tileTitle}>{t('library.search.emptyTitle', { what })}</Text>
            <Muted>{t('library.search.emptyBody')}</Muted>
            <Row>
              <Button label={t('library.search.clearAll')} kind="secondary" onPress={onClear} />
            </Row>
          </Card>
        )
      ) : (
        <>
          <Grid columns={cols} gap={12}>
            {shown.map((e) => (
              <RecipeTile key={e.recipe.id} e={e} bookmarked={markOf(e.recipe.id)?.bookmarked} />
            ))}
          </Grid>
          {hits.length > limit && (
            <Pressable onPress={() => setLimit(limit + PAGE_SIZE)} accessibilityRole="button" style={st.showMore}>
              <Text style={st.link}>{t('library.collectionsScreen.showMore', { count: hits.length - limit })}</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}

// Waits for the saved data: the allergies of whoever you're cooking for come from it.
export default function Collections() {
  return (
    <WhenReady>
      <CollectionsScreen />
    </WhenReady>
  );
}

function CollectionsScreen() {
  const { t } = useT();
  const st = useCollectionStyles();
  const params = useLocalSearchParams<{ c?: string; sort?: string; seasonal?: string; q?: string; gear?: string; type?: string }>();
  const wide = useWide();
  const { ready, collections: everything } = useCollections();
  const { planningProfile } = useAppData();
  // Seasonal filter: only recipes with produce in season now, or seasonal comfort food.
  const seasonal = params.seasonal === '1';
  const collections = useMemo(
    () => (seasonal ? seasonalCollections(everything, new Date(), planningProfile.staples) : everything),
    [seasonal, everything, planningProfile.staples],
  );
  // Search and filters. Kept in the address so Back from a recipe keeps them.
  const [query, setQuery] = useState(params.q ?? '');
  const [gear, setGear] = useState<string[]>(() => cleanGear(listParam(params.gear)) ?? []);
  const [types, setTypes] = useState<RecipeTypeId[]>(() => listParam(params.type).filter((x): x is RecipeTypeId => CHIP_TYPES.includes(x as RecipeTypeId)));
  const search = useRecipeSearch(query, { gear, types });
  const { searched } = search;
  const searching = search.active;
  useEffect(() => {
    if (params.c) return;
    const next = { q: searched || undefined, gear: gear.join(',') || undefined, type: types.join(',') || undefined };
    if (next.q !== params.q || next.gear !== params.gear || next.type !== params.type) router.setParams(next);
  }, [searched, gear, types, params.c, params.q, params.gear, params.type]);
  const pool = useSafeRecipes();
  const counts = useMemo(() => gearCounts(pool), [pool]);
  const clearAll = () => {
    setQuery('');
    setGear([]);
    setTypes([]);
  };
  const toggleType = (id: RecipeTypeId) => setTypes(types.includes(id) ? types.filter((x) => x !== id) : [...types, id]);

  const seasonalChip = (
    <Row>
      <Chip label={t('library.collectionsScreen.seasonal')} active={seasonal} onPress={() => router.setParams({ seasonal: seasonal ? undefined : '1' })} />
    </Row>
  );
  const current = params.c ? collections.find((c) => c.id === params.c) : undefined;
  const back = (
    <Pressable
      onPress={() => router.navigate(seasonal ? { pathname: '/collections', params: { seasonal: '1' } } : '/collections')}
      accessibilityRole="link"
    >
      <Text style={st.link}>{t('library.collectionsScreen.allCollections')}</Text>
    </Pressable>
  );

  if (params.c) {
    return (
      <Page title={current ? `${current.icon} ${current.title}` : t('library.collectionsScreen.title')} maxWidth={1180}>
        {back}
        {!wide && current && <Text style={st.heading}>{`${current.icon} ${current.title}`}</Text>}
        {seasonalChip}
        {current ? (
          <FullList key={current.id} c={current} initialSort={isSort(params.sort) ? params.sort : 'default'} />
        ) : (
          <Card>
            <Muted>{ready ? t('library.collectionsScreen.emptyOne') : t('common.loading')}</Muted>
          </Card>
        )}
      </Page>
    );
  }

  const searchBar = (
    <View style={{ gap: 10 }}>
      <SearchBox value={query} onChange={setQuery} placeholder={t('library.search.placeholder')} testID="collections-search" />
      <MadeWithPicker value={gear} onChange={setGear} counts={counts} inline={wide ? 8 : 4} />
      <View style={{ gap: 6 }}>
        <Text style={st.filterLabel}>{t('tonight.recipeTypes.label')}</Text>
        <Row style={{ gap: 6 }}>
          {CHIP_TYPES.map((id) => (
            <Chip key={id} label={recipeTypeLabel(id)} active={types.includes(id)} onPress={() => toggleType(id)} />
          ))}
        </Row>
      </View>
    </View>
  );

  return (
    <Page title={t('library.collectionsScreen.title')} subtitle={t('library.collectionsScreen.subtitle')} maxWidth={1180}>
      {!wide && <Muted>{t('library.collectionsScreen.introNarrow')}</Muted>}
      {wide && <Muted>{t('library.collectionsScreen.allergenNote')}</Muted>}
      {searchBar}
      {searching ? (
        <SearchResults
          // A new search starts from the first page.
          key={`${searched}|${gear.join(',')}|${types.join(',')}`}
          collections={collections}
          search={search}
          gear={gear}
          types={types}
          onClear={clearAll}
        />
      ) : (
        <>
          <CookingFor />
          <SimpleMealsLink />
          {seasonalChip}
          {collections.length === 0 ? (
            <Card>
              <Muted>
                {!ready
                  ? t('common.loading')
                  : seasonal
                    ? t('library.collectionsScreen.noSeasonal')
                    : t('library.collectionsScreen.noBank')}
              </Muted>
            </Card>
          ) : (
            <Overview collections={collections} />
          )}
        </>
      )}
    </Page>
  );
}

const useCollectionStyles = makeStyles((C) => ({
  tile: {
    backgroundColor: C.card,
    borderRadius: 12,
    padding: 12,
    gap: 4,
    minHeight: 92,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  tileHover: { borderColor: C.primary },
  tileTitle: { fontSize: 15, fontWeight: '600', color: C.text },
  meta: { fontSize: 13, color: C.muted },
  status: { fontSize: 13, color: C.muted },
  ready: { color: C.primary, fontWeight: '600' },
  link: { color: C.primary, fontWeight: '600' },
  more: { width: 120, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 22, fontWeight: '700', color: C.text },
  showMore: { alignSelf: 'center', paddingVertical: 10 },
  filterLabel: { fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
}));
