// The pieces for collections you make yourself (domain/userCollections): the form to
// make or rename one, "Add recipes" (search every recipe, or pick from Want to cook,
// your own recipes or another collection), AI ideas that fit one, and "Add to
// collection" on a recipe's page. Built-in collections never offer any of these.
// Meal prep (domain/mealPrepCollection) is yours to add to and take from as well, so
// everything here that puts a recipe in or takes it out works on it too.

import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { pendingRecipes, useAppData } from '../state';
import * as repo from '../db/repo';
import { createUserCollection, deleteUserCollection, setInCollection, updateUserCollection } from '../db/userCollections';
import { setMealPrepChoice } from '../db/mealPrepCollection';
import { inMealPrep, mealPrepChange, MEAL_PREP_ICON, MEAL_PREP_ID } from '../domain/mealPrepCollection';
import {
  cleanCollectionFields,
  collectionIdeasRequest,
  collectionsWith,
  COLLECTION_ICONS,
  DEFAULT_COLLECTION_ICON,
  MAX_COLLECTION_NAME,
  MAX_COLLECTION_NOTE,
} from '../domain/userCollections';
import type { Collection } from '../domain/collections';
import type { Recipe } from '../domain/types';
import { violatesAllergies } from '../domain/taste';
import { minutesLabel } from '../domain/userRecipe';
import { aiConfigured, generateRecipes } from '../ai/client';
import { useFeatureLocked } from '../sync/usePlan';
import { PaidLock } from './PaidLock';
import { SearchBox } from './SearchBox';
import { useRecipeSearch } from './useRecipeSearch';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from './ui';
import { toggleState } from './a11yState';
import { useT } from '../i18n/LanguageProvider';

export interface CollectionFields {
  name: string;
  icon: string;
  note: string;
}

/** Whether Meal prep has a recipe: yours added, or the app's picks you haven't taken out. */
export function useInMealPrep(): (r: Recipe) => boolean {
  const { mealPrepChoices, planningProfile } = useAppData();
  const allergies = planningProfile.allergies;
  return useMemo(() => {
    const choices = new Map(mealPrepChoices.map((c) => [c.recipeId, c.in]));
    return (r: Recipe) => inMealPrep(r, choices, allergies);
  }, [mealPrepChoices, allergies]);
}

/**
 * Whether one of your collections has a recipe, as stored: what's in it even when the
 * screen shows less (the Seasonal filter, a recipe that's gone).
 */
export function useInCollection(collectionId: string): (r: Recipe) => boolean {
  const { userCollections } = useAppData();
  const inMealPrepNow = useInMealPrep();
  return useMemo(() => {
    if (collectionId === MEAL_PREP_ID) return inMealPrepNow;
    const ids = new Set(userCollections.find((c) => c.id === collectionId)?.recipeIds);
    return (r: Recipe) => ids.has(r.id);
  }, [userCollections, collectionId, inMealPrepNow]);
}

/** Make, change and fill your collections. Each change is saved, then the app data re-read. */
export function useCollectionEditing() {
  const db = useSQLiteContext();
  const { refresh, planningProfile } = useAppData();
  const allergies = planningProfile.allergies;
  return useMemo(() => {
    // An AI idea isn't saved anywhere yet: save it, so the collection has something to point at.
    const keep = async (r: Recipe) => {
      if (r.source === 'ai') await repo.saveRecipe(db, r);
    };
    return {
      async create(fields: CollectionFields, recipes: Recipe[] = []): Promise<string> {
        for (const r of recipes) await keep(r);
        const id = await createUserCollection(db, fields, recipes.map((r) => r.id));
        await refresh();
        return id;
      },
      async update(id: string, fields: CollectionFields): Promise<void> {
        await updateUserCollection(db, id, fields);
        await refresh();
      },
      async remove(id: string): Promise<void> {
        await deleteUserCollection(db, id);
        await refresh();
      },
      async setIn(collectionId: string, recipe: Recipe, on: boolean): Promise<void> {
        if (on) await keep(recipe);
        if (collectionId === MEAL_PREP_ID) await setMealPrepChoice(db, recipe.id, mealPrepChange(recipe, on, allergies));
        else await setInCollection(db, collectionId, recipe.id, on);
        await refresh();
      },
    };
  }, [db, refresh, allergies]);
}

/** Name, icon and note: to make a collection or change one. */
export function CollectionForm({
  initial,
  title,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Partial<CollectionFields>;
  title: string;
  submitLabel: string;
  onSubmit: (fields: CollectionFields) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useT();
  const C = useColors();
  const [name, setName] = useState(initial?.name ?? '');
  const [icon, setIcon] = useState(initial?.icon || DEFAULT_COLLECTION_ICON);
  const [note, setNote] = useState(initial?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  async function submit() {
    const fields = cleanCollectionFields({ name, icon, note });
    if (!fields.name) return setError(t('library.myCollections.nameFirst'));
    setSaving(true);
    setError(undefined);
    try {
      await onSubmit(fields);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  return (
    <Card style={{ gap: 12 }}>
      <H2>{title}</H2>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>{t('library.myCollections.name')}</Text>
        <Input
          value={name}
          onChangeText={setName}
          placeholder={t('library.myCollections.namePlaceholder')}
          accessibilityLabel={t('library.myCollections.name')}
          maxLength={MAX_COLLECTION_NAME}
          autoFocus
          onSubmitEditing={submit}
          testID="collection-name"
        />
      </View>
      <View style={{ gap: 6 }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>{t('library.myCollections.icon')}</Text>
        <Row style={{ gap: 6 }}>
          {COLLECTION_ICONS.map((i) => (
            <Pressable
              key={i}
              onPress={() => setIcon(i)}
              accessibilityRole="button"
              accessibilityLabel={t('library.myCollections.iconLabel', { icon: i })}
              {...toggleState(icon === i)}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 2,
                borderColor: icon === i ? C.primary : C.border,
                backgroundColor: icon === i ? C.primarySoft : C.card,
              }}
            >
              <Text style={{ fontSize: 20 }}>{i}</Text>
            </Pressable>
          ))}
        </Row>
      </View>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>{t('library.myCollections.note')}</Text>
        <Input
          value={note}
          onChangeText={setNote}
          placeholder={t('library.myCollections.notePlaceholder')}
          accessibilityLabel={t('library.myCollections.note')}
          maxLength={MAX_COLLECTION_NOTE}
        />
      </View>
      {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
      <Row>
        <Button label={saving ? t('common.saving') : submitLabel} onPress={submit} disabled={!name.trim()} busy={saving} />
        <Button label={t('common.cancel')} kind="secondary" onPress={onCancel} />
      </Row>
    </Card>
  );
}

/** One recipe you can put in a collection or take out of it. The whole row toggles. */
export function PickRow({ r, added, unsafe, onToggle }: { r: Recipe; added: boolean; unsafe?: boolean; onToggle: () => void }) {
  const { t } = useT();
  const C = useColors();
  const meta = minutesLabel(r);
  return (
    <Pressable
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={added ? t('library.myCollections.removeAddedLabel', { title: r.title }) : t('library.myCollections.addLabel', { title: r.title })}
      {...toggleState(added)}
      testID="pick-row"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 15, color: C.text }} numberOfLines={2}>
          {r.title}
        </Text>
        {meta ? <Muted>{meta}</Muted> : null}
        {unsafe ? <Text style={{ fontSize: 13, color: C.danger }}>{t('library.myCollections.unsafe')}</Text> : null}
      </View>
      <View
        style={{
          borderRadius: 999,
          paddingHorizontal: 12,
          paddingVertical: 6,
          backgroundColor: added ? C.primary : C.primarySoft,
        }}
      >
        <Text style={{ color: added ? C.onPrimary : C.primary, fontWeight: '600', fontSize: 13 }}>
          {added ? t('library.myCollections.added') : t('common.add')}
        </Text>
      </View>
    </Pressable>
  );
}

const PICK_PAGE = 30;
type Source = 'want' | 'saved' | string;

/**
 * "Add recipes" on one of your collections: search every recipe, or pick from Want to
 * cook, your own recipes, or any other collection (built-in or yours).
 */
export function AddRecipesPanel({
  collection,
  others,
  onDone,
}: {
  collection: Collection;
  /** Collections to pick from: the built-in ones and your other ones. */
  others: Collection[];
  onDone: () => void;
}) {
  const { t } = useT();
  const C = useColors();
  const { marks, savedRecipes, findRecipe, planningProfile } = useAppData();
  const edit = useCollectionEditing();
  const [query, setQuery] = useState('');
  // Start where there's something to pick: Want to cook, else your recipes, else the first collection.
  const [source, setSource] = useState<Source>(() =>
    marks.some((m) => m.bookmarked) ? 'want' : savedRecipes.length ? 'saved' : (others[0]?.id ?? 'want'),
  );
  const [limit, setLimit] = useState(PICK_PAGE);
  const search = useRecipeSearch(query);
  const inIt = useInCollection(collection.id);

  const browse = useMemo<Recipe[]>(() => {
    if (source === 'want') {
      return marks.filter((m) => m.bookmarked).flatMap((m) => findRecipe(m.recipeId) ?? []);
    }
    if (source === 'saved') return savedRecipes;
    return others.find((c) => c.id === source)?.entries.map((e) => e.recipe) ?? [];
  }, [source, marks, savedRecipes, findRecipe, others]);

  const list = search.active ? search.hits.map((h) => h.recipe) : browse;
  const pick = (s: Source) => {
    setSource(s);
    setLimit(PICK_PAGE);
  };

  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <H2>{t('library.myCollections.pickerTitle')}</H2>
        <Button label={t('common.done')} kind="secondary" onPress={onDone} />
      </Row>
      <SearchBox value={query} onChange={setQuery} placeholder={t('library.myCollections.pickerSearch')} testID="collection-picker-search" />
      {!search.active && (
        <>
          <Muted>{t('library.myCollections.pickerHint')}</Muted>
          <Row style={{ gap: 6 }}>
            <Chip label={`🔖 ${t('library.myCollections.pickerWant')}`} active={source === 'want'} onPress={() => pick('want')} />
            <Chip label={`📝 ${t('library.myCollections.pickerSaved')}`} active={source === 'saved'} onPress={() => pick('saved')} />
          </Row>
          <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
            {t('library.myCollections.pickerBrowse')}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 4 }}>
            {others.map((c) => (
              <Chip key={c.id} label={`${c.icon} ${c.title}`} active={source === c.id} onPress={() => pick(c.id)} />
            ))}
          </ScrollView>
        </>
      )}
      {list.length === 0 ? (
        <Muted>{search.pending ? t('common.loading') : t('library.myCollections.pickerNone')}</Muted>
      ) : (
        <View>
          {list.slice(0, limit).map((r) => (
            <PickRow
              key={r.id}
              r={r}
              added={inIt(r)}
              unsafe={violatesAllergies(r, planningProfile.allergies)}
              onToggle={() => edit.setIn(collection.id, r, !inIt(r))}
            />
          ))}
          {list.length > limit && (
            <Pressable onPress={() => setLimit(limit + PICK_PAGE)} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: 10 }}>
              <Text style={{ color: C.primary, fontWeight: '600' }}>{t('library.collectionsScreen.showMore', { count: list.length - limit })}</Text>
            </Pressable>
          )}
        </View>
      )}
    </Card>
  );
}

/** New recipes from the AI that fit one of your collections, each one tap from going in. */
export function CollectionIdeas({ collection, onDone }: { collection: Collection; onDone: () => void }) {
  const { t } = useT();
  const C = useColors();
  const data = useAppData();
  const edit = useCollectionEditing();
  const locked = useFeatureLocked('ai_ideas');
  const [ask, setAsk] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ideas, setIdeas] = useState<Recipe[] | null>(null);
  const inIt = useInCollection(collection.id);

  async function getIdeas() {
    setLoading(true);
    setError('');
    try {
      const res = await generateRecipes({
        inventory: data.items,
        profile: data.planningProfile,
        ratings: data.tasteRatings,
        ratedTitles: new Map(data.allRecipes.map((r) => [r.id, r.title])),
        recentCooks: data.recentCooks,
        // Ideas for a theme, not for tonight: buying a few things is fine.
        filters: { canBuy: 6 },
        request: collectionIdeasRequest(
          { name: collection.title, note: collection.blurb },
          collection.entries.map((e) => e.recipe.title),
          ask,
        ),
      });
      res.recipes.forEach((r) => pendingRecipes.put(r));
      setIdeas(res.recipes);
      if (!res.recipes.length) setError(t('library.myCollections.aiNone'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card style={{ gap: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <H2>{t('library.myCollections.aiTitle')}</H2>
        <Button label={t('common.done')} kind="secondary" onPress={onDone} />
      </Row>
      {!aiConfigured() ? (
        <Muted>{t('library.myCollections.noAi')}</Muted>
      ) : locked ? (
        <PaidLock feature="ai_ideas" />
      ) : (
        <>
          <Muted>{t('library.myCollections.aiBody', { name: collection.title })}</Muted>
          <Input value={ask} onChangeText={setAsk} placeholder={t('library.myCollections.aiPlaceholder')} accessibilityLabel={t('library.myCollections.aiPlaceholder')} />
          <Button
            label={loading ? t('library.myCollections.aiThinking') : ideas ? t('library.myCollections.aiAgain') : t('library.myCollections.aiGet')}
            onPress={getIdeas}
            busy={loading}
          />
        </>
      )}
      {loading && <ActivityIndicator color={C.primary} />}
      {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
      {ideas && ideas.length > 0 && (
        <View style={{ gap: 10 }}>
          {ideas.map((r) => {
            const added = inIt(r);
            return (
              <View key={r.id} style={{ gap: 4, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 10 }}>
                <Pressable onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: r.id } })} accessibilityRole="link">
                  <Text style={{ fontSize: 16, fontWeight: '600', color: C.primary }}>{r.title}</Text>
                </Pressable>
                <Muted>{[minutesLabel(r), r.cuisine].filter(Boolean).join(' · ')}</Muted>
                {r.why ? <Text style={{ color: C.text, fontStyle: 'italic', fontSize: 14 }}>{r.why}</Text> : null}
                <Row>
                  <Chip
                    label={added ? t('library.myCollections.added') : t('library.myCollections.aiAdd')}
                    active={added}
                    onPress={() => edit.setIn(collection.id, r, !added)}
                  />
                </Row>
              </View>
            );
          })}
          <Muted>{t('library.myCollections.aiSaves')}</Muted>
        </View>
      )}
    </Card>
  );
}

/** "Add to collection" on a recipe's page; "In 2 collections" once it's in some. Opens AddToCollectionPanel. */
export function AddToCollectionChip({ recipe, open, onPress }: { recipe: Recipe; open: boolean; onPress: () => void }) {
  const { t } = useT();
  const { userCollections } = useAppData();
  const inMealPrepNow = useInMealPrep();
  const count = collectionsWith(userCollections, recipe.id).size + (inMealPrepNow(recipe) ? 1 : 0);
  const label = count ? t('library.myCollections.inCollections', { count }) : t('library.myCollections.addToCollection');
  return <Chip label={label} active={count > 0 || open} onPress={onPress} />;
}

/**
 * Your collections to put a recipe in or take it out of, and a new one made on the
 * spot with this recipe in it. Shown under the recipe's buttons.
 */
export function AddToCollectionPanel({ recipe }: { recipe: Recipe }) {
  const { t } = useT();
  const C = useColors();
  const { userCollections } = useAppData();
  const edit = useCollectionEditing();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const inIds = collectionsWith(userCollections, recipe.id);
  if (useInMealPrep()(recipe)) inIds.add(MEAL_PREP_ID);
  const mealPrepName = t('library.mealPrepCollection.title');

  async function toggle(id: string, title: string) {
    const on = !inIds.has(id);
    await edit.setIn(id, recipe, on);
    setNote(on ? t('library.myCollections.addedTo', { name: title }) : t('library.myCollections.removedFrom', { name: title }));
  }

  async function createAndAdd() {
    const fields = cleanCollectionFields({ name });
    if (!fields.name || busy) return;
    setBusy(true);
    try {
      await edit.create({ name: fields.name, icon: fields.icon, note: '' }, [recipe]);
      setName('');
      setNote(t('library.myCollections.addedTo', { name: fields.name }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card style={{ gap: 10 }}>
      <Muted>{t('library.myCollections.pickHint')}</Muted>
      <Row style={{ gap: 6 }}>
        <Chip
          label={`${MEAL_PREP_ICON} ${mealPrepName}${inIds.has(MEAL_PREP_ID) ? ' ✓' : ''}`}
          active={inIds.has(MEAL_PREP_ID)}
          onPress={() => toggle(MEAL_PREP_ID, mealPrepName)}
        />
        {userCollections.map((c) => (
          <Chip
            key={c.id}
            label={`${c.icon || DEFAULT_COLLECTION_ICON} ${c.name}${inIds.has(c.id) ? ' ✓' : ''}`}
            active={inIds.has(c.id)}
            onPress={() => toggle(c.id, c.name)}
          />
        ))}
      </Row>
      <Row>
        <View style={{ flexGrow: 1, flexBasis: 200, minWidth: 0 }}>
          <Input
            value={name}
            onChangeText={setName}
            placeholder={t('library.myCollections.newNamePlaceholder')}
            accessibilityLabel={t('library.myCollections.newNamePlaceholder')}
            maxLength={MAX_COLLECTION_NAME}
            onSubmitEditing={createAndAdd}
            testID="new-collection-name"
          />
        </View>
        <Button label={t('library.myCollections.createAndAdd')} kind="secondary" onPress={createAndAdd} disabled={!name.trim()} busy={busy} />
      </Row>
      {note ? <Text style={{ color: C.primary, fontWeight: '600' }}>{note}</Text> : null}
    </Card>
  );
}
