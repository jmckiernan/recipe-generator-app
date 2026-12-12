// Creator posts: meal ideas from people you follow, shown as titles that link out.
// - YouTube channels: the channel's public video feed (no key needed), read by the server.
// - TikTok, YouTube, or Instagram posts you paste: the title and creator from the
//   platform's public link preview (oEmbed), or the page's own preview tags.
// We keep titles and links only, never the videos or their recipes.
//
// No runtime imports: the server (server/core.ts) uses these parsers too.

import type { StoreId } from './types';

export type Platform = 'tiktok' | 'youtube' | 'instagram' | 'web';

export interface LinkPreview {
  url: string;
  platform: Platform;
  title: string;
  author?: string;
  thumbnail?: string;
}

export interface FeedVideo {
  id: string;
  title: string;
  url: string;
  /** ISO time it was posted. */
  published: string;
  thumbnail?: string;
}

export interface ChannelFeed {
  channelId: string;
  channelName: string;
  videos: FeedVideo[];
}

/** A YouTube channel you follow, with the latest videos we fetched. */
export interface FollowedChannel extends ChannelFeed {
  fetchedAt: string;
}

/** A post you pasted a link to. */
export interface SavedPost extends LinkPreview {
  id: string;
  addedAt: string;
}

export interface CreatorData {
  channels: FollowedChannel[];
  posts: SavedPost[];
}

export const EMPTY_CREATORS: CreatorData = { channels: [], posts: [] };

const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  } catch {
    return '';
  }
};

export function detectPlatform(url: string): Platform {
  const h = hostOf(url);
  if (h === 'tiktok.com' || h.endsWith('.tiktok.com')) return 'tiktok';
  if (h === 'youtube.com' || h.endsWith('.youtube.com') || h === 'youtu.be') return 'youtube';
  if (h === 'instagram.com' || h.endsWith('.instagram.com')) return 'instagram';
  return 'web';
}

export const PLATFORM_NAME: Record<Platform, string> = { tiktok: 'TikTok', youtube: 'YouTube', instagram: 'Instagram', web: 'Web' };

/** "@cookwithme" from a TikTok link, when the link has it. */
export function handleFromUrl(url: string): string | undefined {
  const m = /tiktok\.com\/(@[\w.-]+)/i.exec(url);
  return m?.[1];
}

/** A post saved without the server's help: the link, and whatever the link itself says. */
export function fallbackPreview(url: string): LinkPreview {
  const platform = detectPlatform(url);
  const handle = handleFromUrl(url);
  const what = platform === 'youtube' ? 'video' : 'post';
  return {
    url,
    platform,
    title: platform === 'web' ? hostOf(url) || url : `${PLATFORM_NAME[platform]} ${what}${handle ? ` by ${handle}` : ''}`,
    author: handle,
  };
}

/** Turns "&amp;", "&#39;", "&#x2F;" back into characters. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const tag = (xml: string, name: string): string | undefined => {
  const m = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(xml);
  return m ? decodeEntities(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '').trim()) : undefined;
};

/** The channel's public video feed (youtube.com/feeds/videos.xml?channel_id=...). */
export function parseYouTubeFeed(xml: string, channelId: string): ChannelFeed {
  const [head, ...entries] = xml.split(/<entry>/);
  const videos: FeedVideo[] = [];
  for (const e of entries) {
    const id = tag(e, 'yt:videoId');
    const title = tag(e, 'title');
    if (!id || !title) continue;
    const link = /<link[^>]*rel="alternate"[^>]*href="([^"]+)"/.exec(e)?.[1];
    videos.push({
      id,
      title,
      url: link ? decodeEntities(link) : `https://www.youtube.com/watch?v=${id}`,
      published: tag(e, 'published') ?? '',
      thumbnail: /<media:thumbnail[^>]*url="([^"]+)"/.exec(e)?.[1],
    });
  }
  return { channelId, channelName: tag(head, 'title') ?? tag(head, 'name') ?? 'YouTube channel', videos };
}

const CHANNEL_ID = /^UC[\w-]{22}$/;

/**
 * What someone typed to follow a channel: a channel id, a /channel/ link, or an
 * @handle or /c/ link we have to look up on YouTube first.
 */
export function parseChannelInput(raw: string): { channelId: string } | { pageUrl: string } | null {
  const s = raw.trim();
  if (CHANNEL_ID.test(s)) return { channelId: s };
  if (/^@[\w.-]{2,}$/.test(s)) return { pageUrl: `https://www.youtube.com/${s}` };
  const withScheme = /^https?:\/\//i.test(s) ? s : `https://${s}`;
  if (detectPlatform(withScheme) !== 'youtube') return null;
  let path = '';
  try {
    path = new URL(withScheme).pathname;
  } catch {
    return null;
  }
  const id = /^\/channel\/(UC[\w-]{22})/.exec(path)?.[1];
  if (id) return { channelId: id };
  const named = /^\/(@[\w.-]+|c\/[\w.-]+|user\/[\w.-]+)/.exec(path)?.[1];
  return named ? { pageUrl: `https://www.youtube.com/${named}` } : null;
}

/** The channel id on a channel's page (in its canonical link or page data). */
export function extractChannelId(html: string): string | undefined {
  const patterns = [
    /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/,
    /<meta itemprop="(?:channelId|identifier)" content="(UC[\w-]{22})"/,
    /"externalId":"(UC[\w-]{22})"/,
    /"channelId":"(UC[\w-]{22})"/,
  ];
  for (const p of patterns) {
    const m = p.exec(html);
    if (m) return m[1];
  }
  return undefined;
}

/** A page's own preview tags (og:title and friends), for links without oEmbed. */
export function parseOpenGraph(html: string): { title?: string; image?: string; site?: string } {
  const meta = (key: string): string | undefined => {
    const a = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']*)["']`, 'i').exec(html);
    const b = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${key}["']`, 'i').exec(html);
    const v = (a ?? b)?.[1];
    return v ? decodeEntities(v).trim() || undefined : undefined;
  };
  return {
    title: meta('og:title') ?? meta('twitter:title') ?? tag(html, 'title'),
    image: meta('og:image'),
    site: meta('og:site_name'),
  };
}

export interface FeedItem {
  key: string;
  url: string;
  title: string;
  author?: string;
  platform: Platform;
  /** When it was posted (channels) or saved (pasted links). */
  date: string;
  stores: StoreId[];
  /** A pasted post you can remove (channel videos come and go with the feed). */
  savedId?: string;
}

/** Saved posts and followed channels' videos together, newest first. */
export function buildFeed(
  data: CreatorData,
  mentions: (text: string) => StoreId[],
  filter: 'all' | 'stores' | StoreId[] = 'all',
): FeedItem[] {
  const items: FeedItem[] = [
    ...data.posts.map((p) => ({
      key: `post:${p.id}`,
      url: p.url,
      title: p.title,
      author: p.author,
      platform: p.platform,
      date: p.addedAt,
      stores: mentions(p.title),
      savedId: p.id,
    })),
    ...data.channels.flatMap((c) =>
      c.videos.map((v) => ({
        key: `yt:${v.id}`,
        url: v.url,
        title: v.title,
        author: c.channelName,
        platform: 'youtube' as const,
        date: v.published,
        stores: mentions(v.title),
      })),
    ),
  ];
  const seen = new Set<string>();
  const unique = items.filter((i) => (seen.has(i.url) ? false : (seen.add(i.url), true)));
  const kept =
    filter === 'all' ? unique : filter === 'stores' ? unique.filter((i) => i.stores.length) : unique.filter((i) => i.stores.some((s) => filter.includes(s)));
  return kept.sort((a, b) => b.date.localeCompare(a.date));
}
