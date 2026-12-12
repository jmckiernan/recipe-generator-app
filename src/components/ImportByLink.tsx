// "Add a recipe from a website": paste a link, preview what we found, save it.
// Used on Web recipes and My recipes.
import { useState } from 'react';
import { Platform, Text } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { recipeFromHtml, siteName } from '../domain/recipeImport';
import { isStaple } from '../domain/matcher';
import { findItemFor } from '../domain/inventory';
import { violatesAllergies } from '../domain/taste';
import type { Recipe } from '../domain/types';
import { aiConfigured, fetchRecipeHtml } from '../ai/client';
import * as repo from '../db/repo';
import { Button, C, Card, H2, Input, Muted } from './ui';

/** The import state, so a page can also start an import itself (e.g. from search results). */
export function useRecipeImport(initialUrl = '') {
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [preview, setPreview] = useState<Recipe>();

  async function importUrl(target: string) {
    const u = target.trim();
    setUrl(u);
    if (!/^https?:\/\//i.test(u)) return setError('Paste the full link, starting with https://');
    setBusy(true);
    setError(undefined);
    setPreview(undefined);
    try {
      let html: string;
      if (Platform.OS === 'web') {
        // Browsers block reading other sites, so the server fetches the page.
        if (!aiConfigured()) throw new Error('Importing on the web needs the FridgeChef server.');
        html = (await fetchRecipeHtml(u)).html;
      } else {
        const res = await fetch(u, { headers: { Accept: 'text/html' } });
        if (!res.ok) throw new Error(`The site answered ${res.status}.`);
        html = await res.text();
      }
      const r = recipeFromHtml(html, u);
      if (!r) throw new Error("Couldn't find a recipe on that page. Try the recipe's own page, not a list or search page.");
      setPreview(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!preview) return;
    await repo.saveRecipe(db, preview);
    await refresh();
    router.push({ pathname: '/recipe/[id]', params: { id: preview.id } });
    setPreview(undefined);
    setUrl('');
  }

  return { url, setUrl, busy, error, preview, importUrl, save };
}

export function ImportByLink({ imp, title = 'Add a recipe from a website' }: { imp: ReturnType<typeof useRecipeImport>; title?: string }) {
  const { items, planningProfile: profile } = useAppData();
  const { url, setUrl, busy, error, preview, importUrl, save } = imp;
  const allergyHit = preview ? violatesAllergies(preview, profile.allergies) : false;
  return (
    <>
      <Card>
        <H2>{title}</H2>
        <Muted>Paste a recipe&apos;s link. Works with most recipe sites. We save a summary and link back to the original.</Muted>
        <Input
          value={url}
          onChangeText={setUrl}
          placeholder="https://…"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onSubmitEditing={() => importUrl(url)}
        />
        <Button label={busy ? 'Reading…' : 'Import'} onPress={() => importUrl(url)} disabled={busy || !url.trim()} />
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
      </Card>

      {preview && (
        <Card>
          <H2>{preview.title}</H2>
          <Muted>
            {siteName(preview.sourceUrl ?? '')} · {preview.minutes} min
            {preview.servings ? ` · ${preview.servings} servings` : ''}
          </Muted>
          {allergyHit && <Text style={{ color: C.danger, fontWeight: '600' }}>Contains something on your allergy list.</Text>}
          {preview.ingredients.map((i) => {
            const have = isStaple(i.name, profile.staples) || !!findItemFor(items, i.name);
            return (
              <Text key={i.name} style={{ color: C.text }}>
                {have ? '✓' : '○'} {i.name}
                {i.optional ? <Text style={{ color: C.muted }}> optional</Text> : null}
              </Text>
            );
          })}
          <Button label="Save to my recipes" onPress={save} />
        </Card>
      )}
    </>
  );
}
