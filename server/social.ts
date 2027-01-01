// Recipe videos: YouTube search, creators, and video details (YouTube Data API v3),
// a best-effort read of a public Instagram post's caption, and AI reading a
// recipe out of a description or caption that the app's own reader couldn't.
//
// YOUTUBE_API_KEY (server only) turns on the YouTube routes. Get one in Google
// Cloud Console → APIs & Services → enable "YouTube Data API v3" → Credentials.
// The default quota is 10,000 units a day: a search costs 100, everything else 1.

import { z } from 'zod';
import { outputFormat } from './structuredOutput.js';
import type Anthropic from '@anthropic-ai/sdk';
import type { AiTally } from './aiCost.js';
import { type AiModelChoice, aiModelFor, fallbackParams } from './aiModels.js';
import { type ApiContext, processCache, type Quota, requireQuota } from './limits.js';

export class SocialError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

// ---------- YouTube ----------

const YT = 'https://www.googleapis.com/youtube/v3';

export interface VideoSummary {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  thumbnail?: string;
  publishedAt?: string;
  /**
   * The full description, where creators write the recipe. Search results carry it so
   * the app can say which videos have a written recipe before anyone taps "Get recipe".
   * Missing if YouTube couldn't be asked.
   */
  description?: string;
}

export interface ChannelSummary {
  id: string;
  title: string;
  handle?: string;
  thumbnail?: string;
}

type Thumbs = Record<string, { url?: string } | undefined> | undefined;
const thumb = (t: Thumbs) => t?.medium?.url ?? t?.high?.url ?? t?.default?.url;

/** The API escapes titles in search results ("Mac &amp; Cheese"). */
function unescape(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/** How long to keep each kind of answer. Searches are the costly ones (100 units). */
const TTL: Record<string, number> = {
  search: 24 * 3_600_000,
  videos: 24 * 3_600_000,
  channels: 7 * 24 * 3_600_000,
  playlistItems: 30 * 60_000,
};

interface YtCall {
  path: string;
  params: Record<string, string>;
}

/** Costs 100 units, so it counts against the person's daily searches. */
const isSearch = (c: YtCall) => c.path === 'search';
// Keyed by every param, so a Spanish search (relevanceLanguage=es) never shares an English answer.
const cacheKey = (c: YtCall) => `yt:${c.path}?${new URLSearchParams(c.params).toString()}`;

async function ytFetch<T>(c: YtCall, key: string, fetcher: typeof fetch): Promise<T> {
  const qs = new URLSearchParams({ ...c.params, key }).toString();
  const res = await fetcher(`${YT}/${c.path}?${qs}`, { signal: AbortSignal.timeout(12_000) });
  const body = (await res.json().catch(() => ({}))) as T & { error?: { errors?: { reason?: string }[]; message?: string } };
  if (!res.ok) {
    const reason = body.error?.errors?.[0]?.reason ?? '';
    if (/quota|rateLimit/i.test(reason)) throw new SocialError(429, "YouTube's search limit for today is used up. Try again tomorrow.");
    if (/keyInvalid/i.test(reason) || /api key/i.test(body.error?.message ?? '')) {
      throw new SocialError(500, "The server's YouTube API key is invalid.");
    }
    if (res.status === 404 || /notFound/i.test(reason)) throw new SocialError(404, 'YouTube could not find that.');
    throw new SocialError(502, `YouTube error ${res.status}`);
  }
  return body;
}

/**
 * Make several YouTube calls, answering from the shared cache where possible.
 * Searches that miss the cache are taken from the person's daily allowance up
 * front (all or nothing), and given back if YouTube fails.
 * Returns each answer, or the error for that call.
 */
async function ytMany<T>(calls: YtCall[], ctx: ApiContext): Promise<{ results: (T | SocialError)[]; quota?: Quota }> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) throw new SocialError(503, 'YouTube search is not set up on the server yet (YOUTUBE_API_KEY is missing).');
  const cache = ctx.cache ?? processCache;
  const fetcher = ctx.fetch ?? fetch;

  const cached = await Promise.all(calls.map((c) => cache.get(cacheKey(c))));
  const searches = calls.filter((c, i) => cached[i] === undefined && isSearch(c)).length;
  let quota: Quota | undefined;
  if (searches && ctx.meter) quota = requireQuota(await ctx.meter.take('youtube_search', searches), searches);

  let failedSearches = 0;
  const results = await Promise.all(
    calls.map(async (c, i): Promise<T | SocialError> => {
      if (cached[i] !== undefined) return cached[i] as T;
      try {
        const body = await ytFetch<T>(c, key, fetcher);
        await cache.put(cacheKey(c), body, TTL[c.path] ?? 30 * 60_000);
        return body;
      } catch (e) {
        if (isSearch(c)) failedSearches++;
        return e instanceof SocialError ? e : new SocialError(502, 'Could not reach YouTube.');
      }
    }),
  );
  if (failedSearches && ctx.meter && quota) {
    await ctx.meter.refund('youtube_search', failedSearches);
    quota = { ...quota, used: Math.max(0, quota.used - failedSearches) };
  }
  return { results, quota };
}

async function yt<T>(path: string, params: Record<string, string>, ctx: ApiContext): Promise<T> {
  const { results } = await ytMany<T>([{ path, params }], ctx);
  const r = results[0];
  if (r instanceof SocialError) throw r;
  return r;
}

const ChannelIdRe = /^UC[A-Za-z0-9_-]{22}$/;

export const YoutubeSearchSchema = z.object({
  /** Words to search for; empty with channelIds = their latest videos. */
  query: z.string().max(200).default(''),
  /** Only these channels (favorite creators). */
  channelIds: z.array(z.string().regex(ChannelIdRe)).max(8).optional(),
  /** The app's language: 'es' prefers Spanish videos. */
  lang: z.enum(['en', 'es']).optional(),
});

interface SearchItem {
  id?: { videoId?: string };
  snippet?: { title?: string; channelId?: string; channelTitle?: string; publishedAt?: string; thumbnails?: Thumbs };
}

function toVideo(id: string | undefined, s: SearchItem['snippet']): VideoSummary | null {
  if (!id || !s?.title) return null;
  return {
    id,
    title: unescape(s.title),
    channelId: s.channelId ?? '',
    channelTitle: unescape(s.channelTitle ?? ''),
    thumbnail: thumb(s.thumbnails),
    publishedAt: s.publishedAt,
  };
}

type SearchList = { items?: SearchItem[] };
type PlaylistList = { items?: { snippet?: SearchItem['snippet'] & { resourceId?: { videoId?: string } } }[] };

function searchCall(q: string, channelId: string | undefined, max: number, lang: 'en' | 'es' = 'en'): YtCall {
  return {
    path: 'search',
    params: {
      part: 'snippet',
      type: 'video',
      q,
      maxResults: String(max),
      safeSearch: 'moderate',
      ...(channelId ? { channelId } : { videoCategoryId: '26' }), // 26 = Howto & Style, where most cooking lives
      // Spanish: prefer Spanish videos. Part of the params, so the shared cache keeps them apart.
      ...(lang === 'es' ? { relevanceLanguage: 'es' } : {}),
    },
  };
}

/** A channel's newest uploads, from its uploads playlist (UC… → UU…). Costs 1 unit. */
function uploadsCall(channelId: string, max: number): YtCall {
  return { path: 'playlistItems', params: { part: 'snippet', playlistId: `UU${channelId.slice(2)}`, maxResults: String(max) } };
}

const searchVideos = (r: SearchList) =>
  (r.items ?? []).map((i) => toVideo(i.id?.videoId, i.snippet)).filter((v): v is VideoSummary => v !== null);

const playlistVideos = (r: PlaylistList) =>
  (r.items ?? [])
    .map((i) => toVideo(i.snippet?.resourceId?.videoId, i.snippet))
    .filter((v): v is VideoSummary => v !== null && v.title !== 'Private video' && v.title !== 'Deleted video');

/** Interleave lists (a, b, c, a, b, c…) so one creator doesn't fill the page. */
function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

export interface YoutubeSearchResult {
  videos: VideoSummary[];
  /** The person's searches today, when the server keeps count. */
  quota?: Quota;
}

/**
 * Search all of YouTube, search within favorite creators (one search each), or,
 * with no words, list the creators' latest uploads (cheap, not counted).
 */
export async function youtubeSearch(raw: unknown, ctx: ApiContext = {}): Promise<YoutubeSearchResult> {
  const p = YoutubeSearchSchema.safeParse(raw);
  if (!p.success) throw new SocialError(400, p.error.message);
  const { query, channelIds, lang = 'en' } = p.data;
  const q = query.trim();
  if (!q && !channelIds?.length) throw new SocialError(400, 'Type something to search for.');

  const calls = channelIds?.length
    ? channelIds.map((c) => (q ? searchCall(q, c, 4, lang) : uploadsCall(c, 6)))
    : [searchCall(/\b(recipe|receta)/i.test(q) ? q : `${q} ${lang === 'es' ? 'receta' : 'recipe'}`, undefined, 12, lang)];
  const { results, quota } = await ytMany<SearchList & PlaylistList>(calls, ctx);

  const lists = results.map((r) => {
    if (!(r instanceof SocialError)) return q ? searchVideos(r) : playlistVideos(r);
    if (r.status === 404 && channelIds?.length) return []; // a channel was deleted or renamed
    throw r;
  });
  const all = interleave(lists);
  const sorted = q ? all : all.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
  const videos = await withDescriptions(sorted, ctx);
  return { videos, quota: quota ?? (await ctx.meter?.peek('youtube_search')) };
}

/** YouTube answers up to 50 videos in one call. */
const VIDEOS_PER_CALL = 50;

/**
 * Add each video's full description (search results only carry the first line or two).
 * One call per 50 videos, 1 unit each, cached, and not counted as a search. If YouTube
 * can't be asked, the videos come back without descriptions: the app then just offers
 * "Get recipe" as before.
 */
async function withDescriptions(videos: VideoSummary[], ctx: ApiContext): Promise<VideoSummary[]> {
  const ids = Array.from(new Set(videos.map((v) => v.id)));
  if (!ids.length) return videos;
  const calls: YtCall[] = [];
  for (let i = 0; i < ids.length; i += VIDEOS_PER_CALL) {
    calls.push({ path: 'videos', params: { part: 'snippet', id: ids.slice(i, i + VIDEOS_PER_CALL).join(','), maxResults: String(VIDEOS_PER_CALL) } });
  }
  let results: (VideoList | SocialError)[];
  try {
    ({ results } = await ytMany<VideoList>(calls, ctx));
  } catch {
    return videos;
  }
  const descriptions = new Map<string, string>();
  for (const r of results) {
    if (r instanceof SocialError) continue;
    for (const item of r.items ?? []) {
      if (item.id && typeof item.snippet?.description === 'string') descriptions.set(item.id, item.snippet.description);
    }
  }
  return videos.map((v) => (descriptions.has(v.id) ? { ...v, description: descriptions.get(v.id) } : v));
}

export const YoutubeChannelSchema = z.object({
  handle: z.string().regex(/^[A-Za-z0-9._-]{3,30}$/).optional(),
  channelId: z.string().regex(ChannelIdRe).optional(),
  query: z.string().min(2).max(100).optional(),
});

interface ChannelItem {
  id?: string | { channelId?: string };
  snippet?: { title?: string; customUrl?: string; thumbnails?: Thumbs; channelId?: string };
}

function toChannel(i: ChannelItem): ChannelSummary | null {
  const id = typeof i.id === 'string' ? i.id : (i.id?.channelId ?? i.snippet?.channelId);
  if (!id || !i.snippet?.title) return null;
  const handle = i.snippet.customUrl?.startsWith('@') ? i.snippet.customUrl.slice(1) : undefined;
  return { id, title: unescape(i.snippet.title), handle, thumbnail: thumb(i.snippet.thumbnails) };
}

/** Find a creator's channel by @handle, channel id, or name. */
export async function youtubeChannels(raw: unknown, ctx: ApiContext = {}): Promise<{ channels: ChannelSummary[] }> {
  const p = YoutubeChannelSchema.safeParse(raw);
  if (!p.success || !(p.data.handle || p.data.channelId || p.data.query)) {
    throw new SocialError(400, 'Type a channel name, @handle, or link.');
  }
  const { handle, channelId, query } = p.data;
  if (handle || channelId) {
    const r = await yt<{ items?: ChannelItem[] }>(
      'channels',
      { part: 'snippet', ...(handle ? { forHandle: `@${handle}` } : { id: channelId! }) },
      ctx,
    );
    const found = (r.items ?? []).map(toChannel).filter((c): c is ChannelSummary => c !== null);
    if (found.length || !handle) return { channels: found };
    // No such handle: fall back to a name search.
  }
  const r = await yt<{ items?: ChannelItem[] }>('search', { part: 'snippet', type: 'channel', q: query ?? handle!, maxResults: '6' }, ctx);
  return { channels: (r.items ?? []).map(toChannel).filter((c): c is ChannelSummary => c !== null) };
}

export const YoutubeVideoSchema = z.object({ videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/) });

export interface VideoDetails extends VideoSummary {
  description: string;
  /** Length in minutes, if known. */
  minutes?: number;
}

function isoMinutes(d: string | undefined): number | undefined {
  const m = d?.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return undefined;
  const total = Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + (Number(m[4] ?? 0) >= 30 ? 1 : 0);
  return total || undefined;
}

type VideoList = {
  items?: { id?: string; snippet?: SearchItem['snippet'] & { description?: string }; contentDetails?: { duration?: string } }[];
};

/** A video's title and full description (where creators write the recipe). */
export async function youtubeVideo(raw: unknown, ctx: ApiContext = {}): Promise<VideoDetails> {
  const p = YoutubeVideoSchema.safeParse(raw);
  if (!p.success) throw new SocialError(400, 'That is not a YouTube video link.');
  const r = await yt<VideoList>('videos', { part: 'snippet,contentDetails', id: p.data.videoId }, ctx);
  const item = r.items?.[0];
  const v = toVideo(item?.id, item?.snippet);
  if (!item || !v) throw new SocialError(404, 'That video is private, deleted, or not on YouTube.');
  return { ...v, description: item.snippet?.description ?? '', minutes: isoMinutes(item.contentDetails?.duration) };
}

// ---------- Instagram ----------

export const InstagramPostSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{5,40}$/),
  kind: z.enum(['p', 'reel', 'tv']).default('p'),
});

export interface InstagramPost {
  url: string;
  /** Empty when Instagram didn't show the post to us (it often asks to log in). */
  caption: string;
  author?: string;
  thumbnail?: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function meta(html: string, prop: string): string | undefined {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0];
  const content = tag?.match(/content=["']([\s\S]*?)["']\s*\/?>/i)?.[1] ?? tag?.match(/content="([^"]*)"/i)?.[1];
  return content ? decodeEntities(content) : undefined;
}

/**
 * Read the caption from a public post's link preview tags, the same ones a chat
 * app uses to show a preview. Instagram often hides these from servers, so an
 * empty caption is normal: the app then asks the person to paste it.
 */
export function parseInstagramHtml(html: string, url: string): InstagramPost {
  const desc = meta(html, 'og:description') ?? meta(html, 'description') ?? '';
  const title = meta(html, 'og:title') ?? '';
  // og:description: '1,234 likes, 56 comments - handle on March 3, 2026: "caption…"'
  // og:title:       'Name on Instagram: "caption…"'
  const quoted = (s: string) => s.match(/:\s*["“]([\s\S]*)["”]\.?\s*$/)?.[1];
  const caption = (quoted(desc) ?? quoted(title) ?? '').trim();
  const author =
    desc.match(/-\s*([A-Za-z0-9._]{1,30}) on [A-Z]/)?.[1] ??
    title.match(/^(.+?) on Instagram/)?.[1] ??
    title.match(/\(@([A-Za-z0-9._]{1,30})\)/)?.[1];
  return { url, caption, author, thumbnail: meta(html, 'og:image') };
}

export async function instagramPost(raw: unknown, fetcher: typeof fetch = fetch): Promise<InstagramPost> {
  const p = InstagramPostSchema.safeParse(raw);
  if (!p.success) throw new SocialError(400, 'That is not an Instagram post link.');
  const url = `https://www.instagram.com/${p.data.kind}/${p.data.code}/`;
  try {
    const res = await fetcher(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AlreadyDinner/1.0; link preview)', Accept: 'text/html' },
      redirect: 'follow',
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 404) throw new SocialError(404, 'That Instagram post is private or was deleted.');
    if (!res.ok) return { url, caption: '' };
    const html = (await res.text()).slice(0, 1_500_000);
    return parseInstagramHtml(html, url);
  } catch (e) {
    if (e instanceof SocialError) throw e;
    return { url, caption: '' };
  }
}

// ---------- AI: read the recipe out of a description or caption ----------

export const ReadRecipeSchema = z.object({
  text: z.string().min(20).max(12_000),
  title: z.string().max(300).optional(),
  creator: z.string().max(200).optional(),
  platform: z.enum(['youtube', 'instagram']),
});

const ExtractedSchema = z.object({
  found: z.boolean().describe('false if the text does not contain a recipe (ingredients) at all'),
  title: z.string().describe('short dish name, e.g. "Garlic butter noodles"; no hashtags or clickbait'),
  minutes: z.number().describe('total time in minutes if stated or clearly implied, else 0'),
  servings: z.number().describe('servings if stated, else 0'),
  ingredients: z.array(
    z.object({
      name: z.string().describe('singular, lowercase, no quantities, e.g. "onion"'),
      amount: z.string().describe('amount exactly as written, e.g. "2 cups", or empty string if none given'),
      optional: z.boolean(),
    }),
  ),
  steps: z.array(z.string()).describe('the method as written, one step per item; empty if the text has no steps'),
});

const READ_SYSTEM = `You read recipe text that a cook wrote under their video (a YouTube description or an Instagram caption) for a recipe app.
Copy out only what is written there: the ingredients with their amounts, and the steps.
Never invent ingredients, amounts, or steps that are not in the text. If an amount is missing, leave it empty. If there are no steps, return none.
Ignore sponsor messages, links, hashtags, gear lists, and "follow me" lines.
If the text has no recipe, set found to false and leave the lists empty.`;

export async function readRecipeText(client: Anthropic, raw: unknown, tally?: AiTally, pick: AiModelChoice = aiModelFor('reading')) {
  const p = ReadRecipeSchema.safeParse(raw);
  if (!p.success) throw new SocialError(400, 'There is not enough text to read a recipe from.');
  const r = p.data;
  const { model, effort } = pick;
  const call = client.beta.messages.parse({
    model,
    max_tokens: 8000,
    ...fallbackParams(model),
    system: READ_SYSTEM,
    output_config: { effort, format: outputFormat(ExtractedSchema) },
    messages: [
      {
        role: 'user',
        content: [
          `Platform: ${r.platform === 'youtube' ? 'YouTube description' : 'Instagram caption'}`,
          r.title ? `Video title: ${r.title}` : '',
          r.creator ? `Creator: ${r.creator}` : '',
          `\n<text>\n${r.text}\n</text>`,
        ]
          .filter(Boolean)
          .join('\n'),
      },
    ],
  });
  const response = tally ? await tally.track(model, call) : await call;
  if (response.stop_reason === 'refusal') throw new SocialError(422, 'Could not read this text.');
  if (!response.parsed_output) throw new SocialError(502, 'Could not read the recipe. Try again.');
  return response.parsed_output;
}
