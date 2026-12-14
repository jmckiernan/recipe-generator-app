// Add your own recipe or just an idea ("avocado toast with pickled onions" from a
// café), optionally have the AI write the full recipe, then save it to Want to
// cook and/or Liked. With ?id=... it edits one of your recipes; &fill=1 starts
// the AI right away (from an idea's "Write the full recipe" button).

import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { aiConfigured, recipeFromIdea } from '../ai/client';
import { buildUserRecipe, draftFrom, EMPTY_DRAFT, parseUserIngredients, type RecipeDraft } from '../domain/userRecipe';
import type { Recipe } from '../domain/types';
import * as repo from '../db/repo';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Page, useWide } from '../components/layout';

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
  const { id, fill } = useLocalSearchParams<{ id?: string; fill?: string }>();
  const data = useAppData();
  const editing = id ? data.savedRecipes.find((r) => r.id === id && r.source === 'user') : undefined;
  if (id && !editing) {
    return (
      <Page title="Edit recipe">
        <Muted>{data.ready ? 'Only recipes you added yourself can be edited here.' : 'Loading…'}</Muted>
      </Page>
    );
  }
  // Keyed so the form starts fresh from whichever recipe it's given.
  return <RecipeForm key={editing?.id ?? 'new'} editing={editing} autoFill={!!fill} />;
}

function RecipeForm({ editing, autoFill }: { editing?: Recipe; autoFill: boolean }) {
  const C = useColors();
  const db = useSQLiteContext();
  const data = useAppData();
  const wide = useWide();
  const mark = editing ? data.markOf(editing.id) : undefined;

  const [draft, setDraft] = useState<RecipeDraft>(() => (editing ? draftFrom(editing) : EMPTY_DRAFT));
  // Starts from the recipe being edited; the AI's version replaces it when you use one.
  const [base, setBase] = useState<Recipe | undefined>(editing);
  const [bookmarked, setBookmarked] = useState(mark ? mark.bookmarked : true);
  const [liked, setLiked] = useState(mark ? mark.liked : true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [why, setWhy] = useState<string | undefined>(editing?.why);
  const [saving, setSaving] = useState(false);

  const set = (k: keyof RecipeDraft) => (v: string) => setDraft((d) => ({ ...d, [k]: v }));
  const title = draft.title.trim();

  async function writeWithAi() {
    if (!title) return setError('Give it a name first, like “Avocado toast with pickled onions”.');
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
  useEffect(() => {
    if (autoFill && editing && !autoFilled.current && aiConfigured()) {
      autoFilled.current = true;
      writeWithAi();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoFill, editing]);

  async function save() {
    if (!title) return setError('Give it a name first.');
    setSaving(true);
    setError(undefined);
    try {
      const recipe = buildUserRecipe(draft, base ? { ...base, why } : undefined);
      await repo.saveRecipe(db, recipe);
      if (bookmarked || liked || mark) await repo.setMark(db, recipe, { bookmarked, liked });
      await data.refresh();
      router.replace({ pathname: '/recipe/[id]', params: { id: recipe.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  const heading = editing ? 'Edit recipe' : 'Add a recipe or idea';
  return (
    <Page
      title={heading}
      subtitle={editing ? undefined : 'Had something good out, or have a dish in mind? Save it here. Only the name is needed.'}
      maxWidth={760}
    >
      <Stack.Screen options={{ title: editing ? 'Edit recipe' : 'Add a recipe' }} />
      {!wide && !editing && <Muted>Had something good out, or have a dish in mind? Save it here. Only the name is needed.</Muted>}

      <Card style={{ gap: 14 }}>
        <Field label="Name">
          <Input value={draft.title} onChangeText={set('title')} placeholder="Avocado toast with pickled onions" autoFocus={!editing} />
        </Field>
        <Field label="Where you had it, or a note (optional)">
          <Input value={draft.notes} onChangeText={set('notes')} placeholder="Café on 5th. The pickled onions made it." />
        </Field>
        <Field label="Ingredients you know (optional)" hint="One per line, or separated by commas. Amounts are optional.">
          <Input
            value={draft.ingredients}
            onChangeText={set('ingredients')}
            placeholder={'sourdough bread\navocado\npickled red onion'}
            multiline
            style={{ minHeight: 120, textAlignVertical: 'top' }}
          />
        </Field>
        <Field label="Steps (optional)" hint="One per line. Leave empty if it's just an idea for now.">
          <Input
            value={draft.steps}
            onChangeText={set('steps')}
            placeholder={'Toast the bread\nMash avocado with salt and lemon\nTop with pickled onions'}
            multiline
            style={{ minHeight: 120, textAlignVertical: 'top' }}
          />
        </Field>
        <Row style={{ alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, minWidth: 120 }}>
            <Field label="Minutes (optional)">
              <Input value={draft.minutes} onChangeText={set('minutes')} placeholder="10" keyboardType="number-pad" />
            </Field>
          </View>
          <View style={{ flex: 1, minWidth: 120 }}>
            <Field label="Servings (optional)">
              <Input value={draft.servings} onChangeText={set('servings')} placeholder="2" keyboardType="number-pad" />
            </Field>
          </View>
        </Row>
        {why ? <Text style={{ fontStyle: 'italic', color: C.text }}>{why}</Text> : null}
      </Card>

      {aiConfigured() && (
        <Card>
          <H2>Don&apos;t know the whole recipe?</H2>
          <Muted>
            FridgeChef can write it from the name and anything you listed above, using what&apos;s in your kitchen where it fits. You
            can edit it before saving.
          </Muted>
          {busy ? (
            <Row>
              <ActivityIndicator color={C.primary} />
              <Muted>Writing the recipe…</Muted>
            </Row>
          ) : (
            <Button
              label={draft.steps.trim() ? 'Rewrite it with AI' : 'Write the full recipe with AI'}
              kind="secondary"
              onPress={writeWithAi}
              disabled={!title}
            />
          )}
        </Card>
      )}

      <Card>
        <H2>Save to</H2>
        <Row>
          <Chip label={bookmarked ? '🔖 Want to cook ✓' : '🔖 Want to cook'} active={bookmarked} onPress={() => setBookmarked((b) => !b)} />
          <Chip label={liked ? '♥ I like it ✓' : '♡ I like it'} active={liked} onPress={() => setLiked((l) => !l)} />
        </Row>
        <Muted>
          {liked
            ? 'Liked recipes help build your taste profile, so suggestions lean toward food like this.'
            : 'Like it to help build your taste profile. Bookmarks are just a list of things to cook.'}
        </Muted>
      </Card>

      {error && <Text style={{ color: C.danger }}>{error}</Text>}
      <Row>
        <Button label={saving ? 'Saving…' : editing ? 'Save changes' : 'Save'} onPress={save} disabled={!title || saving || busy} />
        <Button label="Cancel" kind="secondary" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/recipes'))} />
      </Row>
    </Page>
  );
}
