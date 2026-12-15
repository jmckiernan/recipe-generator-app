// Add your own recipe or just an idea ("avocado toast with pickled onions" from a
// café), optionally have the AI write the full recipe, then save it to Want to
// cook and/or Liked, and into any of your own collections. With ?id=... it edits one
// of your recipes; &fill=1 starts the AI right away (from an idea's "Write the full
// recipe" button). ?collection=<id> comes from one of your collections: it's picked.

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { aiConfigured, recipeFromIdea } from '../ai/client';
import { PaidLock } from '../components/PaidLock';
import { useFeatureLocked } from '../sync/usePlan';
import { buildUserRecipe, draftFrom, EMPTY_DRAFT, parseUserIngredients, type RecipeDraft } from '../domain/userRecipe';
import type { Recipe } from '../domain/types';
import * as repo from '../db/repo';
import { setInCollection } from '../db/userCollections';
import { collectionsWith, DEFAULT_COLLECTION_ICON } from '../domain/userCollections';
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
  const { id, fill, collection } = useLocalSearchParams<{ id?: string; fill?: string; collection?: string }>();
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
  return <RecipeForm key={editing?.id ?? 'new'} editing={editing} autoFill={!!fill} collection={collection} />;
}

function RecipeForm({ editing, autoFill, collection }: { editing?: Recipe; autoFill: boolean; collection?: string }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const data = useAppData();
  const wide = useWide();
  const mark = editing ? data.markOf(editing.id) : undefined;

  const [draft, setDraft] = useState<RecipeDraft>(() => (editing ? draftFrom(editing) : EMPTY_DRAFT));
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

  const set = (k: keyof RecipeDraft) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const title = draft.title.trim();

  async function writeWithAi() {
    if (!title) return setError(t('library.newRecipe.nameFirstExample'));
    setBusy(true);
    setError(undefined);
    try {
      const r = await recipeFromIdea({
        dish: title,
        notes: draft.notes.trim(),
        ingredients: parseUserIngredients(draft.ingredients).map((i) => i.name),
        inventory: data.items,
        profile: data.planningProfile,
        servings: Number(draft.servings) || undefined,
      });
      // Keep your name and notes; take the AI's ingredients, steps, and time.
      const filled = draftFrom(r);
      setDraft((d) => ({ ...filled, title: d.title, notes: d.notes }));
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
    setSaving(true);
    setError(undefined);
    try {
      const recipe = buildUserRecipe(draft, base ? { ...base, why } : undefined);
      await repo.saveRecipe(db, recipe);
      if (bookmarked || liked || mark) await repo.setMark(db, recipe, { bookmarked, liked });
      for (const c of data.userCollections) {
        const want = inCollections.has(c.id);
        if (want !== c.recipeIds.includes(recipe.id)) await setInCollection(db, c.id, recipe.id, want);
      }
      await data.refresh();
      router.replace({ pathname: '/recipe/[id]', params: { id: recipe.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  const heading = editing ? t('library.newRecipe.editTitle') : t('library.newRecipe.addTitle');
  return (
    <Page
      title={heading}
      subtitle={editing ? undefined : t('library.newRecipe.subtitle')}
      maxWidth={760}
    >
      <Stack.Screen options={{ title: editing ? t('library.newRecipe.editTitle') : t('library.newRecipe.addShort') }} />
      {!wide && !editing && <Muted>{t('library.newRecipe.subtitle')}</Muted>}

      <Card style={{ gap: 14 }}>
        <Field label={t('library.newRecipe.name')}>
          <Input value={draft.title} onChangeText={set('title')} placeholder={t('library.newRecipe.namePlaceholder')} autoFocus={!editing} />
        </Field>
        <Field label={t('library.newRecipe.note')}>
          <Input value={draft.notes} onChangeText={set('notes')} placeholder={t('library.newRecipe.notePlaceholder')} />
        </Field>
        <Field label={t('library.newRecipe.ingredients')} hint={t('library.newRecipe.ingredientsHint')}>
          <Input
            value={draft.ingredients}
            onChangeText={set('ingredients')}
            placeholder={t('library.newRecipe.ingredientsPlaceholder')}
            multiline
            style={{ minHeight: 120, textAlignVertical: 'top' }}
          />
        </Field>
        <Field label={t('library.newRecipe.steps')} hint={t('library.newRecipe.stepsHint')}>
          <Input
            value={draft.steps}
            onChangeText={set('steps')}
            placeholder={t('library.newRecipe.stepsPlaceholder')}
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
        {data.userCollections.length > 0 && (
          <View style={{ gap: 6, marginTop: 6 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>{t('library.myCollections.alsoIn')}</Text>
            <Row>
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
        )}
      </Card>

      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      <Row>
        <Button label={saving ? t('common.saving') : editing ? t('library.newRecipe.saveChanges') : t('common.save')} onPress={save} disabled={!title || saving || busy} />
        <Button label={t('common.cancel')} kind="secondary" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/recipes'))} />
      </Row>
    </Page>
  );
}
