// Collections: the recipe bank, built-in recipes, and your saved recipes grouped
// into curated sets ("Weeknight in 20", "High-protein", each cuisine…). Each set
// shows how many you can make now from My Food. ?c=<id> opens one set in full.
// Recipes with an allergen for whoever you're cooking for are left out, as on Tonight.

import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAppData } from '../state';
import { sortEntries, entryStatus, sortOptions, type Collection, type CollectionEntry, type CollectionSort } from '../domain/collections';
import { minutesLabel } from '../domain/userRecipe';
import { Card, Chip, Muted, Row } from '../components/ui';
import { seasonalCollections } from '../domain/seasonal';
import { Grid, Page, Segmented, SectionTitle, useMainColumns, useWide, type PressState } from '../components/layout';
import { CookingFor } from '../components/CookingFor';
import { useCollections } from '../components/useCollections';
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

export default function Collections() {
  const { t } = useT();
  const st = useCollectionStyles();
  const params = useLocalSearchParams<{ c?: string; sort?: string; seasonal?: string }>();
  const wide = useWide();
  const { ready, collections: everything } = useCollections();
  const { planningProfile } = useAppData();
  // Seasonal filter: only recipes with produce in season now, or seasonal comfort food.
  const seasonal = params.seasonal === '1';
  const collections = useMemo(
    () => (seasonal ? seasonalCollections(everything, new Date(), planningProfile.staples) : everything),
    [seasonal, everything, planningProfile.staples],
  );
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

  return (
    <Page title={t('library.collectionsScreen.title')} subtitle={t('library.collectionsScreen.subtitle')} maxWidth={1180}>
      {!wide && <Muted>{t('library.collectionsScreen.introNarrow')}</Muted>}
      {wide && <Muted>{t('library.collectionsScreen.allergenNote')}</Muted>}
      <CookingFor />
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
}));
