// Recipe videos: search YouTube (all of it, or just your favorite creators),
// see your creators' latest videos, follow Instagram creators, and import the
// written recipe from any video or post. Each result says up front whether it has a
// written recipe; when one doesn't, AI can write a recipe for its dish instead
// (marked as AI-written, not the creator's). Always links out to watch it.

import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useAppData } from '../state';
import { expiringItems, isStaple } from '../domain/matcher';
import {
  instagramProfileUrl,
  instagramTagUrl,
  recipeHint,
  youtubeChannelUrl,
  youtubeSearchUrl,
  youtubeVideoMeta,
  youtubeWatchUrl,
} from '../domain/social';
import { aiConfigured, type Quota, searchYoutube, type VideoSummary } from '../ai/client';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Grid, Page, Segmented, useMainColumns } from '../components/layout';
import { ImportByLink, ImportPreview, useRecipeImport, WriteForVideo } from '../components/ImportByLink';
import { CreatorsEditor, creatorLabel } from '../components/CreatorsEditor';
import { KitchenPicker } from '../components/KitchenPicker';
import { PaidLock } from '../components/PaidLock';
import { useFeatureLocked } from '../sync/usePlan';
import { hasTerm, kitchenFoods, toggleTerm } from '../domain/searchTerms';
import type { TFunction } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

type Scope = 'all' | 'mine';

export default function VideosScreen() {
  const { t } = useT();
  const C = useColors();
  const params = useLocalSearchParams<{ url?: string }>();
  const { items, profile, planningProfile } = useAppData();
  const imp = useRecipeImport(params.url ?? '');
  const cols = useMainColumns(0, 260, 3);
  const server = aiConfigured();

  const youtubeCreators = profile.favoriteCreators.filter((c) => c.platform === 'youtube');
  const instagramCreators = profile.favoriteCreators.filter((c) => c.platform === 'instagram');

  // Suggested words: what expires soonest first, then other foods.
  const terms = useMemo(() => {
    const exp = expiringItems(items, planningProfile.expiryWarnDays + 2).map((i) => i.name);
    const rest = items
      .filter((i) => i.category !== 'leftovers' && !isStaple(i.name, planningProfile.staples))
      .map((i) => i.name);
    return Array.from(new Set([...exp, ...rest])).slice(0, 8);
  }, [items, planningProfile]);

  const [query, setQuery] = useState('');
  const [scopeChoice, setScope] = useState<Scope>();
  const scope: Scope = scopeChoice ?? (youtubeCreators.length ? 'mine' : 'all');
  const [videos, setVideos] = useState<VideoSummary[]>();
  const [heading, setHeading] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [quota, setQuota] = useState<Quota>();
  /** The result being imported, so its preview shows right under it. */
  const [importing, setImporting] = useState<string>();
  const [editCreators, setEditCreators] = useState(false);
  const [picking, setPicking] = useState(false);
  // Searching YouTube can be made paid-only (src/domain/features.ts); your creators' latest videos stay free.
  const searchLocked = useFeatureLocked('youtube_search');
  const kitchenCount = useMemo(() => kitchenFoods(items).reduce((n, g) => n + g.names.length, 0), [items]);

  const channelKey = youtubeCreators.map((c) => c.id).join(',');
  async function run(q: string, s: Scope) {
    const channelIds = s === 'mine' ? channelKey.split(',').filter(Boolean) : undefined;
    if (!q.trim() && !channelIds?.length) return;
    if (q.trim() && searchLocked) return;
    setBusy(true);
    setError(undefined);
    setImporting(undefined);
    try {
      const r = await searchYoutube({ query: q.trim(), channelIds });
      setVideos(r.videos);
      if (r.quota) setQuota(r.quota);
      setHeading(
        q.trim()
          ? t(s === 'mine' ? 'library.videos.fromCreators' : 'library.videos.onYoutube', { query: q.trim() })
          : t('library.videos.latest'),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // Open on your creators' newest videos (cheap: no search needed).
  useEffect(() => {
    if (!server || !channelKey) return;
    let alive = true;
    searchYoutube({ query: '', channelIds: channelKey.split(',') })
      .then((r) => {
        if (!alive) return;
        setVideos(r.videos);
        if (r.quota) setQuota(r.quota);
        setHeading(t('library.videos.latest'));
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [server, channelKey, t]);
  const loadingLatest = server && !!channelKey && videos === undefined && !error;

  // Foods can be several words ("raw argentine red shrimp"), so match them as whole phrases.
  const toggleFood = (name: string) => setQuery((q) => toggleTerm(q, name));

  function getRecipe(v: VideoSummary) {
    setImporting(v.id);
    imp.importUrl(youtubeWatchUrl(v.id));
  }

  function writeRecipe(v: VideoSummary, dish: string) {
    setImporting(v.id);
    imp.writeFor(youtubeVideoMeta(v), dish);
  }

  const searchText = query.trim() || terms.slice(0, 2).join(' ');
  // Still importing a search result (not something pasted at the top since)?
  const fromResult = importing && imp.url === youtubeWatchUrl(importing) ? importing : undefined;
  return (
    <Page title={t('library.videos.title')} subtitle={t('library.videos.subtitle')} maxWidth={1100}>
      <ImportByLink
        imp={imp}
        showStatus={!fromResult}
        title={t('library.videos.importTitle')}
        hint={t('library.videos.importHint')}
      />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>{t('library.videos.yourCreators')}</H2>
          {profile.favoriteCreators.length > 0 && (
            <Chip label={editCreators ? t('common.done') : t('common.edit')} active={editCreators} onPress={() => setEditCreators(!editCreators)} />
          )}
        </Row>
        {profile.favoriteCreators.length === 0 || editCreators ? (
          <>
            {profile.favoriteCreators.length === 0 && (
              <Muted>{t('library.videos.addCreators')}</Muted>
            )}
            <CreatorsEditor />
          </>
        ) : (
          <Row>
            {profile.favoriteCreators.map((c) => (
              <Chip
                key={`${c.platform}:${c.id}`}
                label={`${creatorLabel(c)} ↗`}
                onPress={() => Linking.openURL(c.platform === 'youtube' ? youtubeChannelUrl(c) : instagramProfileUrl(c.id))}
              />
            ))}
          </Row>
        )}
      </Card>

      <Card>
        <H2>{t('library.videos.searchYoutube')}</H2>
        <Input
          value={query}
          onChangeText={setQuery}
          placeholder={
            terms.length ? t('library.videos.placeholderTerms', { terms: terms.slice(0, 2).join(' ') }) : t('library.videos.placeholderExample')
          }
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => run(searchText, scope)}
        />
        {terms.length > 0 && (
          <>
            <Muted>{t('library.videos.fromKitchen')}</Muted>
            <Row>
              {terms.map((name) => (
                <Chip key={name} label={name} active={hasTerm(query, name)} onPress={() => toggleFood(name)} />
              ))}
              {kitchenCount > terms.length && (
                <Chip label={t('library.videos.pickAll', { count: kitchenCount })} onPress={() => setPicking(true)} />
              )}
            </Row>
            <KitchenPicker
              visible={picking}
              items={items}
              query={query}
              onToggle={toggleFood}
              onClear={() => setQuery((q) => kitchenFoods(items).flatMap((g) => g.names).reduce((acc, n) => (hasTerm(acc, n) ? toggleTerm(acc, n) : acc), q))}
              onClose={() => setPicking(false)}
            />
          </>
        )}
        {youtubeCreators.length > 0 && (
          <Segmented
            options={[
              { label: t('library.videos.allYoutube'), value: 'all' as Scope },
              { label: t('library.videos.myCreators', { count: youtubeCreators.length }), value: 'mine' as Scope },
            ]}
            value={scope}
            onChange={setScope}
          />
        )}
        {server ? (
          <Row>
            {!searchLocked && (
              <Button label={busy ? t('library.videos.searching') : t('common.search')} onPress={() => run(searchText, scope)} disabled={busy || !searchText} />
            )}
            {scope === 'mine' && (
              <Button label={t('library.videos.latestVideos')} kind="secondary" onPress={() => run('', 'mine')} disabled={busy} />
            )}
          </Row>
        ) : null}
        {server && searchLocked && <PaidLock feature="youtube_search" />}
        <Pressable onPress={() => Linking.openURL(youtubeSearchUrl(`${searchText || 'easy dinner'} recipe`))}>
          <Text style={{ color: C.primary, fontWeight: '600', paddingVertical: 4 }}>
            {server ? t('library.videos.openInYoutube') : t('library.videos.searchYoutubeLink')}
          </Text>
        </Pressable>
        {server && quota && quota.limit > 0 && !error && (
          <Muted>
            {searchesLeft(quota, t)}
            {scope === 'mine' && youtubeCreators.length > 1 ? t('library.videos.perCreator') : ''}
          </Muted>
        )}
        {(busy || loadingLatest) && <ActivityIndicator color={C.primary} />}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
      </Card>

      {videos && (
        <View style={{ gap: 12 }}>
          <Text style={{ fontSize: 17, fontWeight: '700', color: C.text }}>{heading}</Text>
          {videos.length === 0 && <Muted>{t('library.videos.noVideos')}</Muted>}
          <Grid columns={cols}>
            {videos.map((v) => (
              <View key={v.id} style={{ gap: 10 }}>
                <VideoCard
                  video={v}
                  loading={fromResult === v.id && imp.busy}
                  onGetRecipe={() => getRecipe(v)}
                  onWrite={(dish) => writeRecipe(v, dish)}
                  error={fromResult === v.id && !imp.busy && !imp.preview ? imp.error : undefined}
                  // Tried and found nothing: offer AI right away.
                  noRecipe={fromResult === v.id && !imp.preview && !!imp.noRecipe}
                  done={fromResult === v.id && !!imp.preview}
                />
                {fromResult === v.id && <ImportPreview imp={imp} inline />}
              </View>
            ))}
          </Grid>
        </View>
      )}

      {instagramCreators.length > 0 || terms.length > 0 ? (
        <Card>
          <H2>Instagram</H2>
          <Muted>{t('library.videos.instagramHelp')}</Muted>
          <Row>
            {instagramCreators.map((c) => (
              <Chip key={c.id} label={`📷 ${c.name} ↗`} onPress={() => Linking.openURL(instagramProfileUrl(c.id))} />
            ))}
            {terms.slice(0, 3).map((t) => (
              <Chip key={t} label={`#${t.replace(/\s+/g, '')}recipes ↗`} onPress={() => Linking.openURL(instagramTagUrl([t, 'recipes']))} />
            ))}
          </Row>
        </Card>
      ) : null}
    </Page>
  );
}

function searchesLeft(q: Quota, t: TFunction): string {
  const left = Math.max(0, q.limit - q.used);
  if (left === 0) return t('library.videos.noSearchesLeft');
  return t('library.videos.searchesLeft', { left, limit: q.limit });
}

function VideoCard({
  video: v,
  loading,
  error,
  noRecipe,
  done,
  onGetRecipe,
  onWrite,
}: {
  video: VideoSummary;
  loading: boolean;
  error?: string;
  /** "Get recipe" found no written recipe for this video. */
  noRecipe: boolean;
  /** Its recipe is showing under the card. */
  done: boolean;
  onGetRecipe: () => void;
  onWrite: (dish: string) => void;
}) {
  const { t } = useT();
  const C = useColors();
  const watch = () => Linking.openURL(youtubeWatchUrl(v.id));
  // From the description the search sent: no need to tap to find out there's no recipe.
  const hint = useMemo(() => recipeHint(v.description), [v.description]);
  const none = hint === 'none';
  const [writing, setWriting] = useState(false);
  const canWrite = aiConfigured();
  const showWriter = !done && (noRecipe || (none && writing));
  return (
    <Card style={{ padding: 0, overflow: 'hidden', gap: 0 }}>
      <Pressable onPress={watch} accessibilityRole="link" accessibilityLabel={t('library.videos.watchTitle', { title: v.title })}>
        {v.thumbnail ? (
          <Image source={{ uri: v.thumbnail }} style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: C.border }} resizeMode="cover" />
        ) : (
          <View style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: C.border }} />
        )}
      </Pressable>
      <View style={{ padding: 12, gap: 6 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }} numberOfLines={2}>
          {v.title}
        </Text>
        <Muted>{v.channelTitle}</Muted>
        {hint === 'written' || hint === 'link' ? (
          <Text style={{ color: C.primary, fontSize: 13, fontWeight: '600' }}>
            {t(hint === 'written' ? 'library.videos.hintWritten' : 'library.videos.hintLink')}
          </Text>
        ) : none ? (
          <Muted>{t('library.videos.hintNone')}</Muted>
        ) : null}
        <Row>
          {none ? (
            canWrite && !showWriter && !done && (
              <Chip label={t('library.videos.writeWithAi')} active onPress={() => setWriting(true)} />
            )
          ) : (
            <Chip label={loading ? t('library.videos.reading') : t('library.videos.getRecipe')} active onPress={onGetRecipe} />
          )}
          <Chip label={t('library.videos.watch')} onPress={watch} />
        </Row>
        {error ? <Text style={{ color: C.danger, fontSize: 13 }}>{error}</Text> : null}
        {showWriter && <WriteForVideo title={v.title} busy={loading} onWrite={onWrite} />}
      </View>
    </Card>
  );
}
