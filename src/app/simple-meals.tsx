// Simple meals: dishes made from only 2, 3 or 4 ingredients, counted honestly
// (salt, pepper, plain oil and water are free; butter, sugar and spices count).
// What you can make now, the one thing worth buying, what's one thing away, and
// the rest. The logic lives in src/domain/simpleMeals.ts.

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { WhenReady } from '../components/WhenReady';
import { addToShopping } from '../db/repo';
import { SIMPLE_COUNTS, SIMPLE_KINDS, type SimpleCount, type SimpleEntry, type SimpleKind, type SimpleUnlock } from '../domain/simpleMeals';
import type { Recipe } from '../domain/types';
import { minutesLabel } from '../domain/userRecipe';
import { Card, Chip, H2, Muted, Row, useColors } from '../components/ui';
import { Grid, LinkCard, Page, SectionTitle, useMainColumns, useWide } from '../components/layout';
import { CookingFor } from '../components/CookingFor';
import { brandOf, simpleCountLabel, useSimpleMeals } from '../components/useSimpleMeals';
import { makeStyles } from '../components/useTheme';
import { useT } from '../i18n/LanguageProvider';

/** Recipes shown per section before "Show more". */
const PAGE = 24;

const isCount = (v: string | undefined) => SIMPLE_COUNTS.some((c) => String(c) === v);
const isKind = (v: string | undefined): v is SimpleKind => SIMPLE_KINDS.includes(v as SimpleKind);

// Waits for the saved data: the allergies of whoever you're cooking for come from it.
export default function SimpleMeals() {
  return (
    <WhenReady>
      <SimpleMealsScreen />
    </WhenReady>
  );
}

function SimpleMealsScreen() {
  const { t } = useT();
  const s = useStyles();
  const wide = useWide();
  const { ready, items } = useAppData();
  // Filters live in the address, so Back from a recipe keeps them.
  const params = useLocalSearchParams<{ count?: string; kind?: string }>();
  const count = isCount(params.count) ? (Number(params.count) as SimpleCount) : undefined;
  const kind = isKind(params.kind) ? params.kind : undefined;
  const view = useSimpleMeals({ count, kind });
  const anyCount = SIMPLE_COUNTS.reduce((n, c) => n + view.counts[c], 0);
  const anyKind = SIMPLE_KINDS.reduce((n, k) => n + view.kinds[k], 0);
  const filtered = !!count || !!kind;
  // A new filter starts each section from its first page.
  const key = `${count ?? ''}|${kind ?? ''}`;

  return (
    <Page title={t('library.simpleMealsScreen.title')} subtitle={t('library.simpleMealsScreen.subtitle')}>
      {!wide && <Muted>{t('library.simpleMealsScreen.subtitle')}</Muted>}
      <View style={{ gap: 6 }}>
        <Text style={s.label}>{t('library.simpleMealsScreen.ingredientsLabel')}</Text>
        <Row style={{ gap: 6 }}>
          <Chip label={`${t('library.simpleMealsScreen.any')} · ${anyCount}`} active={!count} onPress={() => router.setParams({ count: undefined })} />
          {SIMPLE_COUNTS.map((c) => (
            <Chip key={c} label={`${c} · ${view.counts[c]}`} active={count === c} onPress={() => router.setParams({ count: String(c) })} />
          ))}
        </Row>
      </View>
      <View style={{ gap: 6 }}>
        <Text style={s.label}>{t('library.simpleMealsScreen.kindLabel')}</Text>
        <Row style={{ gap: 6 }}>
          <Chip label={`${t('library.simpleMealsScreen.kinds.all')} · ${anyKind}`} active={!kind} onPress={() => router.setParams({ kind: undefined })} />
          {SIMPLE_KINDS.map((k) => (
            <Chip key={k} label={`${t(`library.simpleMealsScreen.kinds.${k}`)} · ${view.kinds[k]}`} active={kind === k} onPress={() => router.setParams({ kind: k })} />
          ))}
        </Row>
      </View>
      <CookingFor />

      {view.total === 0 ? (
        <Card>
          <Muted>{!ready ? t('common.loading') : filtered ? t('library.simpleMealsScreen.empty') : t('library.simpleMealsScreen.noBank')}</Muted>
        </Card>
      ) : (
        <>
          {items.length === 0 && (
            <LinkCard href="/fridge" title={t('library.simpleMealsScreen.addFoodTitle')} body={t('library.simpleMealsScreen.addFoodBody')} />
          )}
          <Section key={`now${key}`} title={t('library.simpleMealsScreen.canMakeTitle')} entries={view.canMake} />
          {view.unlocks.length > 0 && <Unlocks unlocks={view.unlocks} />}
          <Section key={`one${key}`} title={t('library.simpleMealsScreen.oneAwayTitle')} entries={view.oneAway} />
          <Section key={`more${key}`} title={t('library.simpleMealsScreen.moreTitle')} entries={view.more} />
          <Muted>{t('library.collectionsScreen.allergenNote')}</Muted>
        </>
      )}
    </Page>
  );
}

function Section({ title, entries }: { title: string; entries: SimpleEntry[] }) {
  const { t } = useT();
  const s = useStyles();
  const cols = useMainColumns(0, 280, 3);
  const [limit, setLimit] = useState(PAGE);
  if (entries.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      <SectionTitle right={<Muted>{t('common.recipes', { count: entries.length })}</Muted>}>{title}</SectionTitle>
      <Grid columns={cols} gap={12}>
        {entries.slice(0, limit).map((e) => (
          <SimpleCard key={e.recipe.id} e={e} />
        ))}
      </Grid>
      {entries.length > limit && (
        <Pressable onPress={() => setLimit(limit + PAGE)} accessibilityRole="button" style={s.showMore}>
          <Text style={s.link}>{t('library.collectionsScreen.showMore', { count: entries.length - limit })}</Text>
        </Pressable>
      )}
    </View>
  );
}

function SimpleCard({ e }: { e: SimpleEntry }) {
  const { t } = useT();
  const s = useStyles();
  const C = useColors();
  const db = useSQLiteContext();
  const { markOf, refresh } = useAppData();
  const [note, setNote] = useState('');
  const r = e.recipe;
  const open = () => router.push({ pathname: '/recipe/[id]', params: { id: r.id } });

  async function addMissing() {
    const n = await addToShopping(db, e.missing.map((name) => ({ name, reason: t('plan.recipe.forDish', { title: r.title }) })));
    setNote(n ? t('library.simpleMealsScreen.added', { count: n }) : t('library.simpleMealsScreen.alreadyOnList'));
    await refresh();
  }

  return (
    <Card style={{ flex: 1 }}>
      <Pressable accessibilityRole="link" onPress={open} style={{ gap: 2 }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <Text style={s.title} numberOfLines={2}>
            {markOf(r.id)?.bookmarked ? '🔖 ' : ''}
            {r.title}
          </Text>
          <Text style={s.time}>{minutesLabel(r)}</Text>
        </Row>
        <Text style={s.meta}>{simpleCountLabel(r)}</Text>
      </Pressable>
      <View style={{ gap: 2 }}>
        {e.ingredients.map((i) => {
          const brand = i.have ? undefined : brandOf(r, i.name);
          return (
            <Text key={i.name} style={s.ingredient}>
              <Text style={{ color: i.have ? C.primary : C.muted }}>{i.have ? '✓' : '○'}</Text> {i.name}
              {brand ? <Text style={s.meta}> · {t('plan.recipe.brandTip', { brand })}</Text> : null}
            </Text>
          );
        })}
      </View>
      {e.usesExpiring.length > 0 && (
        <Text style={s.expiring}>{t('tonight.reasons.usesUp', { count: e.usesExpiring.length, items: e.usesExpiring.join(', ') })}</Text>
      )}
      <Row>
        <Chip label={t('library.storeMealsScreen.seeRecipe')} onPress={open} />
        {e.missing.length > 0 && <Chip label={t('library.storeMealsScreen.addToList', { count: e.missing.length })} onPress={addMissing} />}
      </Row>
      {note ? <Text style={s.note}>{note}</Text> : null}
    </Card>
  );
}

/** The one thing to buy that finishes the most meals ("Worth picking up", as on Tonight). */
function Unlocks({ unlocks }: { unlocks: SimpleUnlock[] }) {
  const { t } = useT();
  const s = useStyles();
  const C = useColors();
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [note, setNote] = useState('');

  async function add(u: SimpleUnlock) {
    const n = await addToShopping(db, [{ name: u.name, reason: t('tonight.unlocks.listReason', { count: u.recipes.length }) }]);
    setNote(n ? t('tonight.unlocks.added', { item: u.name }) : t('tonight.unlocks.alreadyOnList', { item: u.name }));
    await refresh();
  }

  return (
    <Card>
      <H2>{t('tonight.unlocks.title')}</H2>
      {unlocks.map((u) => {
        const brand = brandFromRecipes(u.recipes, u.name);
        return (
          <Row key={u.name} style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
            <Text style={[s.ingredient, { flex: 1 }]}>
              <Text style={{ fontWeight: '600' }}>{u.name}</Text>
              {brand ? <Text style={{ color: C.muted }}> ({t('plan.recipe.brandTip', { brand })})</Text> : null}
              {': '}
              {t('library.simpleMealsScreen.finishes', { count: u.recipes.length, titles: titles(u.recipes) })}
            </Text>
            <Chip label={t('tonight.unlocks.addToList')} onPress={() => add(u)} />
          </Row>
        );
      })}
      {note ? <Text style={s.note}>{note}</Text> : null}
    </Card>
  );
}

/** "Feta eggs, Whipped feta toast, …": the first three. */
function titles(recipes: Recipe[]): string {
  const first = recipes.slice(0, 3).map((r) => r.title);
  return recipes.length > 3 ? `${first.join(', ')}, …` : first.join(', ');
}

function brandFromRecipes(recipes: Recipe[], name: string): string | undefined {
  for (const r of recipes) {
    const b = brandOf(r, name);
    if (b) return b;
  }
  return undefined;
}

const useStyles = makeStyles((C) => ({
  label: { fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  title: { fontSize: 16, fontWeight: '600', color: C.text, flex: 1 },
  meta: { fontSize: 13, color: C.muted },
  // "15 min" stays on one line beside a long title; a long wait ("+ chill overnight") wraps in its own column.
  time: { fontSize: 13, color: C.muted, flexShrink: 0, maxWidth: '45%', textAlign: 'right' },
  ingredient: { fontSize: 14, color: C.text },
  expiring: { fontSize: 13, color: C.warn },
  note: { fontSize: 13, color: C.primary },
  link: { color: C.primary, fontWeight: '600' },
  showMore: { alignSelf: 'center', paddingVertical: 10 },
}));
