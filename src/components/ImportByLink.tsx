// "Add a recipe from a link": a recipe site, a YouTube video, or an Instagram post.
// Paste a link, preview what we found, save it. Used on Web recipes, Recipe videos, and My recipes.
import { useState } from 'react';
import { Image, Linking, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { recipeFromHtml } from '../domain/recipeImport';
import { dishFromTitle, parseSocialUrl, PLATFORM_NAME, recipeSourceLabel, type SocialLink, type VideoMeta } from '../domain/social';
import { isStaple } from '../domain/matcher';
import { findItemFor } from '../domain/inventory';
import { violatesAllergies } from '../domain/taste';
import type { Recipe } from '../domain/types';
import { fetchPageHtml, importSocial, NeedCaptionError, NoRecipeError, writeForVideo } from '../ai/socialImport';
import { aiConfigured } from '../ai/client';
import * as repo from '../db/repo';
import { useFeatureLocked } from '../sync/usePlan';
import { countInterest } from '../sync/searchInterest';
import { PaidLock } from './PaidLock';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from './ui';
import type { TKey } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

/** Where the recipe came from; `caption` is true for an Instagram post, false for a video description. */
const RECIPE_FROM: Record<NonNullable<Recipe['video']>['recipeFrom'], (caption: boolean) => TKey> = {
  caption: (caption) => (caption ? 'library.importByLink.fromCaption' : 'library.importByLink.fromDescription'),
  site: () => 'library.importByLink.fromSite',
  ai: (caption) => (caption ? 'library.importByLink.aiCaption' : 'library.importByLink.aiDescription'),
  inspired: () => 'library.importByLink.inspired',
};

/** The import state, so a page can also start an import itself (e.g. from search results). */
export function useRecipeImport(initialUrl = '') {
  const { t } = useT();
  const db = useSQLiteContext();
  const { refresh, items, planningProfile } = useAppData();
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [preview, setPreview] = useState<Recipe>();
  /** A video/post we couldn't get a recipe from: keep it so the person can still watch it. */
  const [watchUrl, setWatchUrl] = useState<string>();
  /** Instagram hid the caption: ask the person to paste it. */
  const [needCaption, setNeedCaption] = useState<SocialLink>();
  /** The video/post had no written recipe: AI can write one for its dish. */
  const [noRecipe, setNoRecipe] = useState<VideoMeta>();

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
      if (e instanceof NoRecipeError) setNoRecipe(e.video);
    } finally {
      setBusy(false);
    }
  }

  async function importUrl(target: string) {
    const u = target.trim();
    setUrl(u);
    setWatchUrl(undefined);
    setNeedCaption(undefined);
    setNoRecipe(undefined);
    if (!/^https?:\/\//i.test(u)) return setError(t('library.importByLink.pasteFullLink'));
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
      if (!r) throw new Error(t('library.importByLink.noRecipeOnPage'));
      return r;
    });
  }

  /** Read a caption the person pasted (Instagram) or extra text for a video. */
  async function importCaption(caption: string) {
    const link = needCaption ?? parseSocialUrl(url);
    if (!link || !caption.trim()) return;
    return run(() => importSocial(link, { caption }));
  }

  /** No written recipe: AI writes one for the dish the person named. */
  async function writeFor(video: VideoMeta, dish: string) {
    if (!dish.trim()) return;
    setUrl(video.url);
    setWatchUrl(video.url);
    setNeedCaption(undefined);
    setNoRecipe(video);
    return run(() => writeForVideo(video, dish, { inventory: items, profile: planningProfile }));
  }

  async function save() {
    if (!preview) return;
    await repo.saveRecipe(db, preview);
    await refresh();
    router.push({ pathname: '/recipe/[id]', params: { id: preview.id } });
    setPreview(undefined);
    setWatchUrl(undefined);
    setNoRecipe(undefined);
    setUrl('');
  }

  return { url, setUrl, busy, error, preview, watchUrl, needCaption, noRecipe, importUrl, importCaption, writeFor, save };
}

export type RecipeImport = ReturnType<typeof useRecipeImport>;

export function ImportByLink({
  imp,
  title,
  hint,
  showStatus = true,
}: {
  imp: RecipeImport;
  title?: string;
  hint?: string;
  /** false when the page shows the error and preview somewhere else (e.g. under a search result). */
  showStatus?: boolean;
}) {
  const { t } = useT();
  const C = useColors();
  const { url, setUrl, busy, error, importUrl } = imp;
  // A pasted link: its site (never the link) is counted for "What people look for".
  const submit = () => {
    if (/^https?:\/\//i.test(url.trim())) countInterest(parseSocialUrl(url.trim()) ? 'video_site' : 'import_site', url);
    void importUrl(url);
  };
  return (
    <>
      <Card>
        <H2>{title ?? t('library.importByLink.title')}</H2>
        <Muted>{hint ?? t('library.importByLink.hint')}</Muted>
        <Input
          value={url}
          onChangeText={setUrl}
          placeholder="https://…"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onSubmitEditing={submit}
        />
        <Button label={busy ? t('library.importByLink.reading') : t('library.importByLink.import')} onPress={submit} disabled={busy || !url.trim()} />
        {showStatus && error && !imp.needCaption && <Text style={{ color: C.danger }}>{error}</Text>}
        {showStatus && imp.watchUrl && error && !imp.needCaption && (
          <Row>
            <WatchLink url={imp.watchUrl} />
          </Row>
        )}
        {showStatus && imp.noRecipe && !imp.preview && (
          <WriteForVideo key={imp.noRecipe.url} title={imp.noRecipe.title} busy={busy} onWrite={(dish) => imp.noRecipe && imp.writeFor(imp.noRecipe, dish)} />
        )}
      </Card>
      {showStatus && <ImportPreview imp={imp} />}
    </>
  );
}

/**
 * No written recipe for a video: name the dish (the video's title to start with) and AI
 * writes a recipe for it. Says plainly that it won't be the creator's own recipe.
 */
export function WriteForVideo({ title, busy, onWrite }: { title: string; busy: boolean; onWrite: (dish: string) => void }) {
  const { t } = useT();
  const C = useColors();
  const locked = useFeatureLocked('ai_recipe');
  const [dish, setDish] = useState(() => dishFromTitle(title));
  if (!aiConfigured()) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }}>{t('library.importByLink.inspiredTitle')}</Text>
      <Muted>{t('library.importByLink.inspiredHelp')}</Muted>
      {locked ? (
        <PaidLock feature="ai_recipe" />
      ) : (
        <>
          <Input
            value={dish}
            onChangeText={setDish}
            placeholder={t('library.importByLink.dishPlaceholder')}
            accessibilityLabel={t('library.importByLink.dish')}
            returnKeyType="go"
            onSubmitEditing={() => !busy && dish.trim() && onWrite(dish)}
          />
          <Button
            label={busy ? t('library.importByLink.writing') : t('library.importByLink.writeRecipe')}
            kind="secondary"
            onPress={() => onWrite(dish)}
            disabled={busy || !dish.trim()}
            busy={busy}
          />
        </>
      )}
    </View>
  );
}

function WatchLink({ url, label }: { url: string; label?: string }) {
  const { t } = useT();
  const platform = parseSocialUrl(url)?.platform;
  return (
    <Chip
      label={label ?? (platform ? t('library.importByLink.watchOn', { platform: PLATFORM_NAME[platform] }) : t('library.importByLink.watchOnSite'))}
      onPress={() => Linking.openURL(url)}
    />
  );
}

/** The paste-the-caption box and the "here's what we found" card. */
export function ImportPreview({ imp, inline = false }: { imp: RecipeImport; /** Shown under the video's own card: skip the thumbnail. */ inline?: boolean }) {
  const { t } = useT();
  const C = useColors();
  const { items, planningProfile: profile } = useAppData();
  const { preview, save, needCaption, busy } = imp;
  const [caption, setCaption] = useState('');

  if (needCaption && !preview) {
    return (
      <Card>
        <H2>{t('library.importByLink.pasteCaption')}</H2>
        <Muted>{t('library.importByLink.pasteCaptionHelp')}</Muted>
        <Row>
          {imp.watchUrl && <WatchLink url={imp.watchUrl} label={t('library.importByLink.openPost')} />}
        </Row>
        <Input
          value={caption}
          onChangeText={setCaption}
          multiline
          placeholder={t('library.importByLink.captionPlaceholder')}
          style={{ minHeight: 140, textAlignVertical: 'top' }}
        />
        <Button label={busy ? t('library.importByLink.reading') : t('library.importByLink.readRecipe')} onPress={() => imp.importCaption(caption)} disabled={busy || !caption.trim()} />
        {imp.error && <Text style={{ color: C.danger }}>{imp.error}</Text>}
      </Card>
    );
  }
  if (!preview) return null;

  const allergyHit = violatesAllergies(preview, profile.allergies);
  const video = preview.video;
  const fromCaption = video?.platform === 'instagram';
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
        {recipeSourceLabel(preview)} · {t('common.minutes', { count: preview.minutes })}
        {preview.servings ? ` · ${t('common.servings', { count: preview.servings })}` : ''}
      </Muted>
      {video && <Muted>{t(RECIPE_FROM[video.recipeFrom](fromCaption))}</Muted>}
      {allergyHit && <Text style={{ color: C.danger, fontWeight: '600' }}>{t('library.importByLink.allergyHit')}</Text>}
      <View style={{ gap: 2 }}>
        {preview.ingredients.map((i) => {
          const have = isStaple(i.name, profile.staples) || !!findItemFor(items, i.name);
          return (
            <Text key={i.name} style={{ color: C.text }}>
              {have ? '✓' : '○'} {i.amount ? <Text style={{ fontWeight: '600' }}>{i.amount} </Text> : null}
              {i.name}
              {i.optional ? <Text style={{ color: C.muted }}>{t('library.importByLink.optional')}</Text> : null}
            </Text>
          );
        })}
      </View>
      {preview.steps.length === 0 && <Muted>{t('library.importByLink.noSteps')}</Muted>}
      <Row>
        <Button label={t('library.importByLink.save')} onPress={save} />
        {video && <WatchLink url={video.url} />}
      </Row>
    </Card>
  );
}
