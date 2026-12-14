// "Add a recipe from a link": a recipe site, a YouTube video, or an Instagram post.
// Paste a link, preview what we found, save it. Used on Web recipes, Recipe videos, and My recipes.
import { useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { recipeFromHtml } from '../domain/recipeImport';
import { parseSocialUrl, PLATFORM_NAME, recipeSourceLabel, type SocialLink } from '../domain/social';
import { isStaple } from '../domain/matcher';
import { findItemFor } from '../domain/inventory';
import { violatesAllergies } from '../domain/taste';
import type { Recipe } from '../domain/types';
import { fetchPageHtml, importSocial, NeedCaptionError } from '../ai/socialImport';
import * as repo from '../db/repo';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from './ui';

const RECIPE_FROM: Record<NonNullable<Recipe['video']>['recipeFrom'], (where: string) => string> = {
  caption: (where) => `Recipe from the ${where}.`,
  site: () => "Recipe from the creator's website.",
  ai: (where) => `AI copied this from the ${where}. Check the amounts against the video.`,
};

/** The import state, so a page can also start an import itself (e.g. from search results). */
export function useRecipeImport(initialUrl = '') {
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [preview, setPreview] = useState<Recipe>();
  /** A video/post we couldn't get a recipe from: keep it so the person can still watch it. */
  const [watchUrl, setWatchUrl] = useState<string>();
  /** Instagram hid the caption: ask the person to paste it. */
  const [needCaption, setNeedCaption] = useState<SocialLink>();

  async function run(work: () => Promise<Recipe>) {
    setBusy(true);
    setError(undefined);
    setPreview(undefined);
    try {
      setPreview(await work());
      setNeedCaption(undefined);
    } catch (e) {
      // Instagram hid the caption: the paste box explains that, so no error line.
      if (!(e instanceof NeedCaptionError)) setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function importUrl(target: string) {
    const u = target.trim();
    setUrl(u);
    setWatchUrl(undefined);
    setNeedCaption(undefined);
    if (!/^https?:\/\//i.test(u)) return setError('Paste the full link, starting with https://');
    const social = parseSocialUrl(u);
    if (social) {
      setWatchUrl(u);
      return run(async () => {
        try {
          return await importSocial(social);
        } catch (e) {
          if (e instanceof NeedCaptionError) setNeedCaption(social);
          throw e;
        }
      });
    }
    return run(async () => {
      const r = recipeFromHtml(await fetchPageHtml(u), u);
      if (!r) throw new Error("Couldn't find a recipe on that page. Try the recipe's own page, not a list or search page.");
      return r;
    });
  }

  /** Read a caption the person pasted (Instagram) or extra text for a video. */
  async function importCaption(caption: string) {
    const link = needCaption ?? parseSocialUrl(url);
    if (!link || !caption.trim()) return;
    return run(() => importSocial(link, { caption }));
  }

  async function save() {
    if (!preview) return;
    await repo.saveRecipe(db, preview);
    await refresh();
    router.push({ pathname: '/recipe/[id]', params: { id: preview.id } });
    setPreview(undefined);
    setWatchUrl(undefined);
    setUrl('');
  }

  return { url, setUrl, busy, error, preview, watchUrl, needCaption, importUrl, importCaption, save };
}

export type RecipeImport = ReturnType<typeof useRecipeImport>;

export function ImportByLink({
  imp,
  title = 'Add a recipe from a link',
  hint = 'Paste a link to a recipe site, a YouTube video, or an Instagram post. We save a summary and link back to the original.',
  showStatus = true,
}: {
  imp: RecipeImport;
  title?: string;
  hint?: string;
  /** false when the page shows the error and preview somewhere else (e.g. under a search result). */
  showStatus?: boolean;
}) {
  const C = useColors();
  const { url, setUrl, busy, error, importUrl } = imp;
  return (
    <>
      <Card>
        <H2>{title}</H2>
        <Muted>{hint}</Muted>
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
        {showStatus && error && !imp.needCaption && <Text style={{ color: C.danger }}>{error}</Text>}
        {showStatus && imp.watchUrl && error && !imp.needCaption && (
          <Row>
            <WatchLink url={imp.watchUrl} />
          </Row>
        )}
      </Card>
      {showStatus && <ImportPreview imp={imp} />}
    </>
  );
}

function WatchLink({ url, label }: { url: string; label?: string }) {
  const platform = parseSocialUrl(url)?.platform;
  return (
    <Chip
      label={label ?? `▶ Watch on ${platform ? PLATFORM_NAME[platform] : 'the site'} ↗`}
      onPress={() => Linking.openURL(url)}
    />
  );
}

/** The paste-the-caption box and the "here's what we found" card. */
export function ImportPreview({ imp, inline = false }: { imp: RecipeImport; /** Shown under the video's own card: skip the thumbnail. */ inline?: boolean }) {
  const C = useColors();
  const { items, planningProfile: profile } = useAppData();
  const { preview, save, needCaption, busy } = imp;
  const [caption, setCaption] = useState('');

  if (needCaption && !preview) {
    return (
      <Card>
        <H2>Paste the caption</H2>
        <Muted>
          Instagram doesn&apos;t always share posts with apps. Open the post, copy its caption (on a computer, select the text; on a phone,
          tap “more” and then press and hold), and paste it here.
        </Muted>
        <Row>
          {imp.watchUrl && <WatchLink url={imp.watchUrl} label="Open the post ↗" />}
        </Row>
        <Input
          value={caption}
          onChangeText={setCaption}
          multiline
          placeholder={'Ingredients:\n2 cups flour\n1 tsp salt\n…'}
          style={{ minHeight: 140, textAlignVertical: 'top' }}
        />
        <Button label={busy ? 'Reading…' : 'Read the recipe'} onPress={() => imp.importCaption(caption)} disabled={busy || !caption.trim()} />
        {imp.error && <Text style={{ color: C.danger }}>{imp.error}</Text>}
      </Card>
    );
  }
  if (!preview) return null;

  const allergyHit = violatesAllergies(preview, profile.allergies);
  const video = preview.video;
  const where = video?.platform === 'instagram' ? 'caption' : 'video description';
  return (
    <Card>
      {video?.thumbnail && !inline ? (
        <Image
          source={{ uri: video.thumbnail }}
          style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 10, backgroundColor: C.border }}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
        />
      ) : null}
      <H2>{preview.title}</H2>
      <Muted>
        {recipeSourceLabel(preview)} · {preview.minutes} min
        {preview.servings ? ` · ${preview.servings} servings` : ''}
      </Muted>
      {video && <Muted>{RECIPE_FROM[video.recipeFrom](where)}</Muted>}
      {allergyHit && <Text style={{ color: C.danger, fontWeight: '600' }}>Contains something on your allergy list.</Text>}
      <View style={{ gap: 2 }}>
        {preview.ingredients.map((i) => {
          const have = isStaple(i.name, profile.staples) || !!findItemFor(items, i.name);
          return (
            <Text key={i.name} style={{ color: C.text }}>
              {have ? '✓' : '○'} {i.amount ? <Text style={{ fontWeight: '600' }}>{i.amount} </Text> : null}
              {i.name}
              {i.optional ? <Text style={{ color: C.muted }}> optional</Text> : null}
            </Text>
          );
        })}
      </View>
      {preview.steps.length === 0 && <Muted>No written steps: follow along with the video.</Muted>}
      <Row>
        <Button label="Save to my recipes" onPress={save} />
        {video && <WatchLink url={video.url} />}
      </Row>
    </Card>
  );
}
