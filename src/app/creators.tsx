// Creator posts: titles of meal-idea posts from people you follow, each linking out.
// - Save a TikTok, YouTube, or Instagram post by pasting its link.
// - Follow a YouTube channel to see its latest video titles.
// Titles and links only; the videos stay on their own sites.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { aiConfigured, linkPreview, youtubeFeed } from '../ai/client';
import { getCreators, saveCreators } from '../db/repo';
import {
  buildFeed,
  EMPTY_CREATORS,
  fallbackPreview,
  parseChannelInput,
  PLATFORM_NAME,
  type CreatorData,
  type FeedItem,
  type FollowedChannel,
} from '../domain/creators';
import { storeName, storesMentioned, listStores } from '../data/storeMeals';
import { Button, C, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Columns, Page } from '../components/layout';

/** Refetch a channel's videos when we last looked this long ago. */
const STALE_MS = 6 * 60 * 60 * 1000;
const PAGE = 40;

type Filter = 'all' | 'stores' | 'mine';

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    return u.hostname.includes('.') ? u.toString() : null;
  } catch {
    return null;
  }
}

function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (!Number.isFinite(mins)) return '';
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} day${d === 1 ? '' : 's'} ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function Creators() {
  const db = useSQLiteContext();
  const { profile } = useAppData();
  const server = aiConfigured();
  const [data, setData] = useState<CreatorData>(EMPTY_CREATORS);
  const dataRef = useRef<CreatorData>(EMPTY_CREATORS);
  const [link, setLink] = useState('');
  const [channel, setChannel] = useState('');
  const [busy, setBusy] = useState<'link' | 'channel' | 'refresh' | null>(null);
  const [linkMsg, setLinkMsg] = useState<string>();
  const [channelMsg, setChannelMsg] = useState<string>();
  const [filter, setFilter] = useState<Filter>('all');
  const [shown, setShown] = useState(PAGE);

  const commit = useCallback(
    async (change: (d: CreatorData) => CreatorData) => {
      const next = change(dataRef.current);
      dataRef.current = next;
      setData(next);
      await saveCreators(db, next);
    },
    [db],
  );

  const refreshChannels = useCallback(
    async (which: FollowedChannel[]) => {
      if (!which.length) return;
      setBusy('refresh');
      const failed: string[] = [];
      for (const c of which) {
        try {
          const feed = await youtubeFeed(c.channelId);
          await commit((d) => ({
            ...d,
            channels: d.channels.map((x) => (x.channelId === c.channelId ? { ...feed, fetchedAt: new Date().toISOString() } : x)),
          }));
        } catch {
          failed.push(c.channelName);
        }
      }
      setBusy(null);
      setChannelMsg(failed.length ? `Couldn’t update ${failed.join(', ')}. Showing the videos we had.` : undefined);
    },
    [commit],
  );

  useEffect(() => {
    let live = true;
    void getCreators(db).then((d) => {
      if (!live) return;
      dataRef.current = d;
      setData(d);
      if (server) {
        const stale = d.channels.filter((c) => Date.now() - new Date(c.fetchedAt).getTime() > STALE_MS);
        void refreshChannels(stale);
      }
    });
    return () => {
      live = false;
    };
  }, [db, server, refreshChannels]);

  async function savePost() {
    const url = normalizeUrl(link);
    if (!url) {
      setLinkMsg('Paste the post’s link, like https://www.tiktok.com/@name/video/123');
      return;
    }
    if (dataRef.current.posts.some((p) => p.url === url)) {
      setLinkMsg('You already saved that one.');
      return;
    }
    setBusy('link');
    let preview = fallbackPreview(url);
    let note: string | undefined;
    if (server) {
      try {
        preview = await linkPreview(url);
      } catch {
        note = 'Saved. We couldn’t read its title, so it shows the link instead.';
      }
    }
    await commit((d) => ({ ...d, posts: [{ ...preview, id: newId(), addedAt: new Date().toISOString() }, ...d.posts] }));
    setBusy(null);
    setLink('');
    setLinkMsg(note ?? `Saved “${preview.title}”`);
  }

  async function follow() {
    if (!parseChannelInput(channel)) {
      setChannelMsg('Paste a YouTube channel link (youtube.com/@name) or an @handle.');
      return;
    }
    if (!server) {
      setChannelMsg('Following channels needs the FridgeChef server. See the README to set it up.');
      return;
    }
    setBusy('channel');
    try {
      const feed = await youtubeFeed(channel.trim());
      const followed: FollowedChannel = { ...feed, fetchedAt: new Date().toISOString() };
      await commit((d) => ({ ...d, channels: [followed, ...d.channels.filter((c) => c.channelId !== feed.channelId)] }));
      setChannel('');
      setChannelMsg(`Following ${feed.channelName}`);
    } catch (e) {
      setChannelMsg(e instanceof Error ? e.message : 'Couldn’t find that channel.');
    }
    setBusy(null);
  }

  const unfollow = (id: string) => commit((d) => ({ ...d, channels: d.channels.filter((c) => c.channelId !== id) }));
  const removePost = (id: string) => commit((d) => ({ ...d, posts: d.posts.filter((p) => p.id !== id) }));

  const feed = useMemo(
    () => buildFeed(data, storesMentioned, filter === 'all' ? 'all' : filter === 'stores' ? 'stores' : profile.myStores),
    [data, filter, profile.myStores],
  );
  const empty = !data.posts.length && !data.channels.length;

  const side = (
    <>
      <Card>
        <H2>Save a post</H2>
        <Muted>Paste a link to a TikTok, YouTube, or Instagram post.</Muted>
        <Input
          value={link}
          onChangeText={setLink}
          placeholder="https://www.tiktok.com/@…"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onSubmitEditing={savePost}
        />
        <Button label={busy === 'link' ? 'Saving…' : 'Save post'} onPress={savePost} disabled={busy === 'link'} />
        {linkMsg && <Muted>{linkMsg}</Muted>}
      </Card>

      <Card>
        <H2>YouTube channels you follow</H2>
        <Muted>Their newest video titles show up here.</Muted>
        <Input
          value={channel}
          onChangeText={setChannel}
          placeholder="youtube.com/@channel or @handle"
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={follow}
        />
        <Button label={busy === 'channel' ? 'Looking it up…' : 'Follow'} onPress={follow} disabled={busy === 'channel'} />
        {channelMsg && <Muted>{channelMsg}</Muted>}
        {data.channels.map((c) => (
          <Row key={c.channelId} style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'nowrap' }}>
            <View style={{ flexShrink: 1 }}>
              <Text style={{ fontSize: 14, fontWeight: '600', color: C.text }}>{c.channelName}</Text>
              <Text style={{ fontSize: 12, color: C.muted }}>
                {c.videos.length} videos · updated {ago(c.fetchedAt)}
              </Text>
            </View>
            <Chip label="Unfollow" onPress={() => unfollow(c.channelId)} />
          </Row>
        ))}
        {data.channels.length > 0 && server && (
          <Chip label={busy === 'refresh' ? 'Updating…' : 'Check for new videos'} onPress={() => refreshChannels(dataRef.current.channels)} />
        )}
      </Card>

      {!server && (
        <Muted>
          Without the FridgeChef server, saved posts show their link instead of a title, and channels can’t be followed.
        </Muted>
      )}
    </>
  );

  const main = (
    <>
      <Row>
        <Chip label="All" active={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label="Mentions a store" active={filter === 'stores'} onPress={() => setFilter('stores')} />
        {profile.myStores.length > 0 && (
          <Chip label={listStores(profile.myStores)} active={filter === 'mine'} onPress={() => setFilter('mine')} />
        )}
      </Row>
      {empty ? (
        <Card>
          <H2>Nothing here yet</H2>
          <Muted>
            Save a post or follow a channel that shares easy store-bought dinners. Search YouTube or TikTok for things like
            “Trader Joe’s dinner” or “Costco meal prep” to find some.
          </Muted>
        </Card>
      ) : feed.length === 0 ? (
        <Muted>No posts mention {filter === 'mine' ? listStores(profile.myStores) : 'a store'} yet.</Muted>
      ) : (
        <Card style={{ gap: 0, paddingVertical: 4 }}>
          {feed.slice(0, shown).map((item, i) => (
            <FeedRow key={item.key} item={item} first={i === 0} onRemove={item.savedId ? () => removePost(item.savedId!) : undefined} />
          ))}
        </Card>
      )}
      {feed.length > shown && <Chip label={`Show more (${feed.length - shown})`} onPress={() => setShown((n) => n + PAGE)} />}
    </>
  );

  return (
    <Page title="Creator posts" subtitle="Meal ideas from people you follow. Tap a title to watch it.">
      <Columns main={main} side={side} sideFirst={empty} />
    </Page>
  );
}

function FeedRow({ item, first, onRemove }: { item: FeedItem; first: boolean; onRemove?: () => void }) {
  const meta = [PLATFORM_NAME[item.platform], item.author, item.date ? ago(item.date) : ''].filter(Boolean).join(' · ');
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingVertical: 10,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: C.border,
      }}
    >
      <Pressable accessibilityRole="link" onPress={() => Linking.openURL(item.url)} style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }}>{item.title}</Text>
        <Text style={{ fontSize: 12, color: C.muted }}>
          {meta}
          {item.stores.length > 0 && <Text style={{ color: C.primary }}> · {item.stores.map(storeName).join(', ')}</Text>}
        </Text>
      </Pressable>
      {onRemove && <Chip label="Remove" onPress={onRemove} />}
    </View>
  );
}
