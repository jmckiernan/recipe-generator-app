// Recipe videos: search YouTube (all of it, or just your favorite creators),
// see your creators' latest videos, follow Instagram creators, and import the
// written recipe from any video or post. Always links out to watch it.

import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useAppData } from '../state';
import { expiringItems, isStaple } from '../domain/matcher';
import { instagramProfileUrl, instagramTagUrl, youtubeChannelUrl, youtubeSearchUrl, youtubeWatchUrl } from '../domain/social';
import { aiConfigured, type Quota, searchYoutube, type VideoSummary } from '../ai/client';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Grid, Page, Segmented, useMainColumns } from '../components/layout';
import { ImportByLink, ImportPreview, useRecipeImport } from '../components/ImportByLink';
import { CreatorsEditor, creatorLabel } from '../components/CreatorsEditor';

type Scope = 'all' | 'mine';

export default function VideosScreen() {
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

  const channelKey = youtubeCreators.map((c) => c.id).join(',');
  async function run(q: string, s: Scope) {
    const channelIds = s === 'mine' ? channelKey.split(',').filter(Boolean) : undefined;
    if (!q.trim() && !channelIds?.length) return;
    setBusy(true);
    setError(undefined);
    setImporting(undefined);
    try {
      const r = await searchYoutube({ query: q.trim(), channelIds });
      setVideos(r.videos);
      if (r.quota) setQuota(r.quota);
      setHeading(q.trim() ? `“${q.trim()}”${s === 'mine' ? ' from your creators' : ' on YouTube'}` : 'Latest from your creators');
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
        setHeading('Latest from your creators');
      })
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [server, channelKey]);
  const loadingLatest = server && !!channelKey && videos === undefined && !error;

  function toggleWord(t: string) {
    const words = query.split(/\s+/).filter(Boolean);
    setQuery((words.includes(t) ? words.filter((w) => w !== t) : [...words, t]).join(' '));
  }

  function getRecipe(v: VideoSummary) {
    setImporting(v.id);
    imp.importUrl(youtubeWatchUrl(v.id));
  }

  const searchText = query.trim() || terms.slice(0, 2).join(' ');
  // Still importing a search result (not something pasted at the top since)?
  const fromResult = importing && imp.url === youtubeWatchUrl(importing) ? importing : undefined;
  return (
    <Page title="Recipe videos" subtitle="Recipes from YouTube and Instagram creators, with the video one tap away." maxWidth={1100}>
      <ImportByLink
        imp={imp}
        showStatus={!fromResult}
        title="Import a video or post"
        hint="Paste a YouTube or Instagram link. We read the recipe the creator wrote under it (or on their website) and keep the link to the video."
      />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>Your creators</H2>
          {profile.favoriteCreators.length > 0 && (
            <Chip label={editCreators ? 'Done' : 'Edit'} active={editCreators} onPress={() => setEditCreators(!editCreators)} />
          )}
        </Row>
        {profile.favoriteCreators.length === 0 || editCreators ? (
          <>
            {profile.favoriteCreators.length === 0 && (
              <Muted>Add the cooks you follow. We&apos;ll show their latest YouTube videos and let you search just their channels.</Muted>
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
        <H2>Search YouTube</H2>
        <Input
          value={query}
          onChangeText={setQuery}
          placeholder={terms.length ? `e.g. ${terms.slice(0, 2).join(' ')}` : 'e.g. chicken thighs, birria tacos'}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => run(searchText, scope)}
        />
        {terms.length > 0 && (
          <>
            <Muted>From your kitchen (tap to add):</Muted>
            <Row>
              {terms.map((t) => (
                <Chip key={t} label={t} active={query.split(/\s+/).includes(t)} onPress={() => toggleWord(t)} />
              ))}
            </Row>
          </>
        )}
        {youtubeCreators.length > 0 && (
          <Segmented
            options={[
              { label: 'All of YouTube', value: 'all' as Scope },
              { label: `My creators (${youtubeCreators.length})`, value: 'mine' as Scope },
            ]}
            value={scope}
            onChange={setScope}
          />
        )}
        {server ? (
          <Row>
            <Button label={busy ? 'Searching…' : 'Search'} onPress={() => run(searchText, scope)} disabled={busy || !searchText} />
            {scope === 'mine' && (
              <Button label="Latest videos" kind="secondary" onPress={() => run('', 'mine')} disabled={busy} />
            )}
          </Row>
        ) : null}
        <Pressable onPress={() => Linking.openURL(youtubeSearchUrl(`${searchText || 'easy dinner'} recipe`))}>
          <Text style={{ color: C.primary, fontWeight: '600', paddingVertical: 4 }}>
            {server ? 'Or open this search in YouTube ↗' : 'Search YouTube ↗'}
          </Text>
        </Pressable>
        {server && quota && quota.limit > 0 && !error && (
          <Muted>
            {searchesLeft(quota)}
            {scope === 'mine' && youtubeCreators.length > 1 ? ` Searching your creators uses one per creator.` : ''}
          </Muted>
        )}
        {(busy || loadingLatest) && <ActivityIndicator color={C.primary} />}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
      </Card>

      {videos && (
        <View style={{ gap: 12 }}>
          <Text style={{ fontSize: 17, fontWeight: '700', color: C.text }}>{heading}</Text>
          {videos.length === 0 && <Muted>No videos found. Try fewer or different words.</Muted>}
          <Grid columns={cols}>
            {videos.map((v) => (
              <View key={v.id} style={{ gap: 10 }}>
                <VideoCard
                  video={v}
                  loading={fromResult === v.id && imp.busy}
                  onGetRecipe={() => getRecipe(v)}
                  error={fromResult === v.id && !imp.busy && !imp.preview ? imp.error : undefined}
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
          <Muted>
            Instagram doesn&apos;t let apps search posts. Find a recipe there, tap Share → Copy link, and paste it at the top of this
            page.
          </Muted>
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

function searchesLeft(q: Quota): string {
  const left = Math.max(0, q.limit - q.used);
  if (left === 0) return 'No YouTube searches left today; they reset at midnight UTC.';
  return `${left} of ${q.limit} YouTube searches left today.`;
}

function VideoCard({
  video: v,
  loading,
  error,
  onGetRecipe,
}: {
  video: VideoSummary;
  loading: boolean;
  error?: string;
  onGetRecipe: () => void;
}) {
  const C = useColors();
  const watch = () => Linking.openURL(youtubeWatchUrl(v.id));
  return (
    <Card style={{ padding: 0, overflow: 'hidden', gap: 0 }}>
      <Pressable onPress={watch} accessibilityRole="link" accessibilityLabel={`Watch ${v.title} on YouTube`}>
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
        <Row>
          <Chip label={loading ? 'Reading…' : 'Get recipe'} active onPress={onGetRecipe} />
          <Chip label="▶ Watch ↗" onPress={watch} />
        </Row>
        {error ? <Text style={{ color: C.danger, fontSize: 13 }}>{error}</Text> : null}
      </View>
    </Card>
  );
}
