// Store meals: dinners from 2-3 products at one store plus a protein.
// Pick a store, see what you can make, and add a meal's missing items to the list under that store.
// Your own meals from the store come first ("Mandarin Orange Chicken + Vegetable Fried Rice"),
// added with the new-recipe form; then the built-in ideas.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { STORE_MEALS, STORES, isStoreId, storeInfo } from '../data/storeMeals';
import { rankStoreMeals, shoppingFor, type MealLine, type StoreMealView } from '../domain/storeMeals';
import type { StoreId } from '../domain/types';
import { addToShopping, getProfile, saveProfile } from '../db/repo';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../components/ui';
import { Grid, Page, useMainColumns } from '../components/layout';
import { WhenReady } from '../components/WhenReady';
import { useT } from '../i18n/LanguageProvider';

// Waits for the saved data: the allergies and the stores you shop at come from it.
export default function StoreMeals() {
  return (
    <WhenReady>
      <StoreMealsScreen />
    </WhenReady>
  );
}

function StoreMealsScreen() {
  const { t } = useT();
  const db = useSQLiteContext();
  const { items, profile, planningProfile, savedRecipes, refresh } = useAppData();
  const params = useLocalSearchParams<{ store?: string }>();
  const [store, setStore] = useState<StoreId>(() =>
    isStoreId(params.store) ? params.store : (profile.myStores[0] ?? STORES[0].id),
  );
  const [note, setNote] = useState<{ id: string; text: string }>();
  const cols = useMainColumns(0, 320, 3);
  const info = storeInfo(store);
  const shopsHere = profile.myStores.includes(store);

  // Store meals you (or your household) added yourself.
  const own = useMemo(() => savedRecipes.filter((r) => r.source === 'user' && r.store), [savedRecipes]);
  // planningProfile has the allergies of everyone you're cooking for.
  const { shown, hiddenForAllergies } = useMemo(
    () => rankStoreMeals([...own, ...STORE_MEALS], store, items, planningProfile),
    [own, store, items, planningProfile],
  );
  const yours = shown.filter((v) => v.recipe.source === 'user');
  const ideas = shown.filter((v) => v.recipe.source !== 'user');

  async function toggleStore() {
    const current = await getProfile(db);
    const myStores = shopsHere ? current.myStores.filter((s) => s !== store) : [...current.myStores, store];
    await saveProfile(db, { ...current, myStores });
    await refresh();
  }

  async function addMissing(v: StoreMealView) {
    const missing = [...v.fromStore, ...v.plus].filter((l) => !l.have).map((l) => l.ing);
    const n = await addToShopping(db, shoppingFor(v.recipe, missing));
    setNote({ id: v.recipe.id, text: n ? t('library.storeMealsScreen.added', { count: n, store: info.name }) : t('library.storeMealsScreen.alreadyOnList') });
    await refresh();
  }

  return (
    <Page title={t('library.storeMealsScreen.title')} subtitle={t('library.storeMealsScreen.subtitle')}>
      <Row>
        {STORES.map((s) => (
          <Chip key={s.id} label={profile.myStores.includes(s.id) ? `${s.name} ✓` : s.name} active={store === s.id} onPress={() => setStore(s.id)} />
        ))}
      </Row>
      <Card>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexShrink: 1, gap: 2 }}>
            <H2>{info.name}</H2>
            <Muted>{info.blurb}</Muted>
          </View>
          <Chip label={shopsHere ? t('library.storeMealsScreen.shopHereOn') : t('library.storeMealsScreen.shopHereOff')} active={shopsHere} onPress={toggleStore} />
        </Row>
        <Muted>
          {shopsHere
            ? t('library.storeMealsScreen.onTonight', { store: info.name })
            : t('library.storeMealsScreen.tapShopHere', { store: info.name })}{' '}
          {t('library.storeMealsScreen.disclaimer')}
        </Muted>
      </Card>

      {hiddenForAllergies > 0 && (
        <Muted>{t('library.storeMealsScreen.hidden', { count: hiddenForAllergies })}</Muted>
      )}

      <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
        <H2>{t('library.storeMealsScreen.yoursTitle', { store: info.name })}</H2>
        <Button
          label={t('library.storeMealsScreen.addYours')}
          kind="secondary"
          onPress={() => router.push({ pathname: '/new-recipe', params: { store } })}
        />
      </Row>
      {yours.length === 0 ? (
        <Muted>{t('library.storeMealsScreen.yoursEmpty', { store: info.name })}</Muted>
      ) : (
        <Grid columns={cols}>
          {yours.map((v) => (
            <MealCard key={v.recipe.id} v={v} storeLabel={info.name} note={note?.id === v.recipe.id ? note.text : undefined} onAdd={() => addMissing(v)} />
          ))}
        </Grid>
      )}

      {ideas.length > 0 && <H2>{t('library.storeMealsScreen.ideasTitle', { store: info.name })}</H2>}
      <Grid columns={cols}>
        {ideas.map((v) => (
          <MealCard key={v.recipe.id} v={v} storeLabel={info.name} note={note?.id === v.recipe.id ? note.text : undefined} onAdd={() => addMissing(v)} />
        ))}
      </Grid>
    </Page>
  );
}

function MealCard({ v, storeLabel, note, onAdd }: { v: StoreMealView; storeLabel: string; note?: string; onAdd: () => void }) {
  const { t } = useT();
  const C = useColors();
  const r = v.recipe;
  const need = v.total - v.have;
  const open = () => router.push({ pathname: '/recipe/[id]', params: { id: r.id } });
  return (
    <Card style={{ flex: 1 }}>
      <Pressable accessibilityRole="link" onPress={open}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', alignItems: 'flex-start' }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, flexShrink: 1 }}>{r.title}</Text>
          {r.minutes > 0 && <Text style={{ fontSize: 13, color: C.muted }}>{t('common.minutes', { count: r.minutes })}</Text>}
        </Row>
      </Pressable>
      {v.fromStore.length > 0 && <Lines label={t('library.storeMealsScreen.fromStore', { store: storeLabel })} lines={v.fromStore} product />}
      {v.plus.length > 0 && <Lines label={t('library.storeMealsScreen.plus')} lines={v.plus} />}
      {r.addOns?.map((a) => (
        <Text key={a.name} style={{ fontSize: 13, color: C.muted }}>
          + {a.product ?? a.name}: {a.note.charAt(0).toLowerCase() + a.note.slice(1)}
        </Text>
      ))}
      {v.total > 0 && (
        <Text style={{ fontSize: 13, color: need === 0 ? C.primary : C.muted }}>
          {need === 0
            ? t('library.storeMealsScreen.haveAll')
            : v.have > 0
              ? t('library.storeMealsScreen.haveSome', { have: v.have, total: v.total })
              : t('library.storeMealsScreen.toBuy', { count: v.total })}
        </Text>
      )}
      <Row>
        <Chip label={t('library.storeMealsScreen.seeRecipe')} onPress={open} />
        {need > 0 && <Chip label={t('library.storeMealsScreen.addToList', { count: need })} onPress={onAdd} />}
      </Row>
      {note && <Text style={{ color: C.primary, fontSize: 13 }}>{note}</Text>}
    </Card>
  );
}

function Lines({ label, lines, product }: { label: string; lines: MealLine[]; product?: boolean }) {
  const C = useColors();
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Text>
      {lines.map(({ ing, have }) => (
        <Text key={ing.name} style={{ fontSize: 14, color: C.text }}>
          <Text style={{ color: have ? C.primary : C.border }}>{have ? '✓' : '○'}</Text> {product ? ing.product : ing.name}
          {product && ing.aisle ? <Text style={{ color: C.muted, fontSize: 12 }}> · {ing.aisle}</Text> : null}
        </Text>
      ))}
    </View>
  );
}
