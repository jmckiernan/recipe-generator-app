// Add your own recipe or just an idea ("avocado toast with pickled onions" from a
// café), optionally have the AI write the full recipe, then save it to Want to
// cook and/or Liked, and into any of your own collections. With ?id=... it edits one
// of your recipes; &fill=1 starts the AI right away (from an idea's "Write the full
// recipe" button). ?collection=<id> comes from one of your collections (or Meal prep): it's picked.
// With ?store=trader-joes it adds a store meal of your own (from the Store meals
// page): what you buy at the store, as it reads on the shelf, then anything else.

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { aiConfigured, recipeFromIdea } from '../ai/client';
import { PaidLock } from '../components/PaidLock';
import { useFeatureLocked } from '../sync/usePlan';
import { buildUserRecipe, draftFrom, EMPTY_DRAFT, parseStoreProducts, parseUserIngredients, withAiRecipe, type RecipeDraft } from '../domain/userRecipe';
import type { Recipe, StoreId } from '../domain/types';
import { STORES, exampleProducts, isStoreId, storeInfo } from '../data/storeMeals';
import * as repo from '../db/repo';
import { setInCollection } from '../db/userCollections';
import { collectionsWith, DEFAULT_COLLECTION_ICON } from '../domain/userCollections';
import { setMealPrepChoice } from '../db/mealPrepCollection';
import { mealPrepChange, MEAL_PREP_ICON, MEAL_PREP_ID } from '../domain/mealPrepCollection';
import { useInMealPrep } from '../components/MyCollections';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Page, useWide } from '../components/layout';
import { useT } from '../i18n/LanguageProvider';

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  const C = useColors();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>{label}</Text>
      {hint ? <Muted>{hint}</Muted> : null}
      {children}
    </View>
  );
}

export default function NewRecipe() {
  const { t } = useT();
  const { id, fill, store, collection } = useLocalSearchParams<{ id?: string; fill?: string; store?: string; collection?: string }>();
  const data = useAppData();
  // Your own drinks are kept apart from food (state.tsx), so look there too.
  const editing = id ? [...data.savedRecipes, ...data.drinks].find((r) => r.id === id && r.source === 'user') : undefined;
  if (id && !editing) {
    return (
      <Page title={t('library.newRecipe.editTitle')}>
        <Muted>{data.ready ? t('library.newRecipe.onlyYours') : t('common.loading')}</Muted>
      </Page>
    );
  }
  // Keyed so the form starts fresh from whichever recipe it's given.
  const newStore = !editing && isStoreId(store) ? store : undefined;
  return (
    <RecipeForm
      key={editing?.id ?? `new-${newStore ?? ''}-${collection ?? ''}`}
      editing={editing}
      autoFill={!!fill}
      store={newStore}
      collection={collection}
    />
  );
}

function RecipeForm({ editing, autoFill, store, collection }: { editing?: Recipe; autoFill: boolean; store?: StoreId; collection?: string }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const data = useAppData();
  const wide = useWide();
  const mark = editing ? data.markOf(editing.id) : undefined;

  const [draft, setDraft] = useState<RecipeDraft>(() => (editing ? draftFrom(editing) : { ...EMPTY_DRAFT, store }));
  // Starts from the recipe being edited; the AI's version replaces it when you use one.
  const [base, setBase] = useState<Recipe | undefined>(editing);
  // Started from one of your collections: it goes there, and Want to cook only if you choose.
  const [bookmarked, setBookmarked] = useState(mark ? mark.bookmarked : !collection);
  const [liked, setLiked] = useState(mark ? mark.liked : true);
  // Your collections it goes in: the ones it's in already, and the one you came from.
  const [inCollections, setInCollections] = useState<Set<string>>(() => {
    const now = editing ? collectionsWith(data.userCollections, editing.id) : new Set<string>();
    // Only your collections get a chip and are saved to, so an unknown id does nothing.
    if (collection) now.add(collection);
    return now;
  });
  // Meal prep: only what you choose here is saved. Left alone, a recipe the app would
  // pick for it (a soup, a stew) goes in by itself, as any such recipe does.
  const inMealPrepNow = useInMealPrep();
  const [mealPrepWant, setMealPrepWant] = useState<boolean | undefined>(collection === MEAL_PREP_ID ? true : undefined);
  const mealPrepOn = mealPrepWant ?? (editing ? inMealPrepNow(editing) : false);
  const toggleCollection = (cid: string) =>
    setInCollections((cur) => {
      const next = new Set(cur);
      if (next.has(cid)) next.delete(cid);
      else next.add(cid);
      return next;
    });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [why, setWhy] = useState<string | undefined>(editing?.why);
  const [saving, setSaving] = useState(false);

  const set = (k: Exclude<keyof RecipeDraft, 'store'>) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const title = draft.title.trim();
  // A store meal: what you buy at the store gets its own box.
  const shop = draft.store ? storeInfo(draft.store) : undefined;
  const brands = shop?.brands ?? [];

  async function writeWithAi() {
    if (!title) return setError(t('library.newRecipe.nameFirstExample'));
    setBusy(true);
    setError(undefined);
    try {
      const r = await recipeFromIdea({
        dish: title,
        notes: draft.notes.trim(),
        // Products as you typed them ("Trader Joe's Mandarin Orange Chicken") say more than their names.
        ingredients: [
          ...(draft.store ? parseStoreProducts(draft.products, brands).map((i) => i.product ?? i.name) : []),
          ...parseUserIngredients(draft.ingredients).map((i) => i.name),
        ],
        inventory: data.items,
        profile: data.planningProfile,
        servings: Number(draft.servings) || undefined,
      });
      // Keep your name, notes and store products; take the AI's other ingredients, steps, and time.
      setDraft((d) => withAiRecipe(d, r, brands));
      setBase({ ...editing, ...r, id: editing?.id ?? '', title, notes: draft.notes.trim() || undefined });
      setWhy(r.why);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // "Write the full recipe" on an idea opens this page and starts the AI.
  const autoFilled = useRef(false);
  const writeLocked = useFeatureLocked('ai_recipe');
  useEffect(() => {
    if (autoFill && editing && !autoFilled.current && aiConfigured() && !writeLocked) {
      autoFilled.current = true;
      writeWithAi();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFill, editing]);

  async function save() {
    if (!title) return setError(t('library.newRecipe.nameFirst'));
    if (shop && !parseStoreProducts(draft.products, brands).length) return setError(t('library.newRecipe.productFirst', { store: shop.name }));
    setSaving(true);
    setError(undefined);
    try {
      const recipe = buildUserRecipe(draft, base ? { ...base, why } : undefined, new Date(), brands);
      await repo.saveRecipe(db, recipe);
      if (bookmarked || liked || mark) await repo.setMark(db, recipe, { bookmarked, liked });
      for (const c of data.userCollections) {
        const want = inCollections.has(c.id);
        if (want !== c.recipeIds.includes(recipe.id)) await setInCollection(db, c.id, recipe.id, want);
      }
      if (mealPrepWant !== undefined) await setMealPrepChoice(db, recipe.id, mealPrepChange(recipe, mealPrepWant, data.planningProfile.allergies));
      await data.refresh();
      router.replace({ pathname: '/recipe/[id]', params: { id: recipe.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  const heading = editing
    ? t('library.newRecipe.editTitle')
    : shop
      ? t('library.newRecipe.addStoreTitle', { store: shop.name })
      : t('library.newRecipe.addTitle');
  const subtitle = shop ? t('library.newRecipe.addStoreSubtitle', { store: shop.name }) : t('library.newRecipe.subtitle');
  return (
    <Page
      title={heading}
      subtitle={editing ? undefined : subtitle}
      maxWidth={760}
    >
      <Stack.Screen
        options={{
          title: editing ? t('library.newRecipe.editTitle') : shop ? t('library.newRecipe.addStoreShort') : t('library.newRecipe.addShort'),
        }}
      />
      {!wide && !editing && <Muted>{subtitle}</Muted>}

      <Card style={{ gap: 14 }}>
        <Field label={t('library.newRecipe.name')}>
          <Input
            value={draft.title}
            onChangeText={set('title')}
            placeholder={shop ? t('library.newRecipe.storeNamePlaceholder') : t('library.newRecipe.namePlaceholder')}
            autoFocus={!editing}
          />
        </Field>
        <Field label={shop ? t('library.newRecipe.storeNote') : t('library.newRecipe.note')}>
          <Input
            value={draft.notes}
            onChangeText={set('notes')}
            placeholder={shop ? t('library.newRecipe.storeNotePlaceholder') : t('library.newRecipe.notePlaceholder')}
          />
        </Field>
        {shop && (
          <>
            <Field label={t('library.newRecipe.store')}>
              <Row>
                {STORES.map((s) => (
                  <Chip key={s.id} label={s.name} active={draft.store === s.id} onPress={() => setDraft((d) => ({ ...d, store: s.id }))} />
                ))}
              </Row>
            </Field>
            <Field label={t('library.newRecipe.fromStore', { store: shop.name })} hint={t('library.newRecipe.fromStoreHint')}>
              <Input
                value={draft.products}
                onChangeText={set('products')}
                placeholder={exampleProducts(shop.id).join('\n')}
                multiline
                style={{ minHeight: 96, textAlignVertical: 'top' }}
              />
            </Field>
          </>
        )}
        <Field
          label={shop ? t('library.newRecipe.plusAnything') : t('library.newRecipe.ingredients')}
          hint={shop ? t('library.newRecipe.plusAnythingHint') : t('library.newRecipe.ingredientsHint')}
        >
          <Input
            value={draft.ingredients}
            onChangeText={set('ingredients')}
            placeholder={shop ? t('library.newRecipe.plusAnythingPlaceholder') : t('library.newRecipe.ingredientsPlaceholder')}
            multiline
            style={{ minHeight: shop ? 72 : 120, textAlignVertical: 'top' }}
          />
        </Field>
        <Field label={t('library.newRecipe.steps')} hint={t('library.newRecipe.stepsHint')}>
          <Input
            value={draft.steps}
            onChangeText={set('steps')}
            placeholder={shop ? t('library.newRecipe.storeStepsPlaceholder') : t('library.newRecipe.stepsPlaceholder')}
            multiline
            style={{ minHeight: 120, textAlignVertical: 'top' }}
          />
        </Field>
        <Row style={{ alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 120 }}>
            <Field label={t('library.newRecipe.minutes')}>
              <Input value={draft.minutes} onChangeText={set('minutes')} placeholder="10" keyboardType="number-pad" />
            </Field>
          </View>
          <View style={{ flex: 1, minWidth: 120 }}>
            <Field label={t('library.newRecipe.servings')}>
              <Input value={draft.servings} onChangeText={set('servings')} placeholder="2" keyboardType="number-pad" />
            </Field>
          </View>
        </Row>
        {why ? <Text style={{ fontStyle: 'italic', color: C.text }}>{why}</Text> : null}
      </Card>

      {aiConfigured() && (
        <Card>
          <H2>{t('library.newRecipe.aiTitle')}</H2>
          <Muted>{t('library.newRecipe.aiBody')}</Muted>
          {writeLocked ? (
            <PaidLock feature="ai_recipe" />
          ) : busy ? (
            <Row>
              <ActivityIndicator color={C.primary} />
              <Muted>{t('library.newRecipe.writing')}</Muted>
            </Row>
          ) : (
            <Button
              label={draft.steps.trim() ? t('library.newRecipe.rewrite') : t('library.newRecipe.writeFull')}
              kind="secondary"
              onPress={writeWithAi}
              disabled={!title}
            />
          )}
        </Card>
      )}

      <Card>
        <H2>{t('library.newRecipe.saveTo')}</H2>
        <Row>
          <Chip label={bookmarked ? t('library.newRecipe.wantOn') : t('library.newRecipe.wantOff')} active={bookmarked} onPress={() => setBookmarked((b) => !b)} />
          <Chip label={liked ? t('library.newRecipe.likeOn') : t('library.newRecipe.likeOff')} active={liked} onPress={() => setLiked((l) => !l)} />
        </Row>
        <Muted>
          {liked
            ? t('library.newRecipe.likedHelp')
            : t('library.newRecipe.notLikedHelp')}
        </Muted>
        <View style={{ gap: 6, marginTop: 6 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>{t('library.myCollections.alsoIn')}</Text>
          <Row>
            <Chip
              label={`${MEAL_PREP_ICON} ${t('library.mealPrepCollection.title')}${mealPrepOn ? ' ✓' : ''}`}
              active={mealPrepOn}
              onPress={() => setMealPrepWant(!mealPrepOn)}
            />
            {data.userCollections.map((c) => (
              <Chip
                key={c.id}
                label={`${c.icon || DEFAULT_COLLECTION_ICON} ${c.name}${inCollections.has(c.id) ? ' ✓' : ''}`}
                active={inCollections.has(c.id)}
                onPress={() => toggleCollection(c.id)}
              />
            ))}
          </Row>
        </View>
      </Card>

      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      <Row>
        <Button label={saving ? t('common.saving') : editing ? t('library.newRecipe.saveChanges') : t('common.save')} onPress={save} disabled={!title || saving || busy} />
        <Button label={t('common.cancel')} kind="secondary" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/recipes'))} />
      </Row>
    </Page>
  );
}
