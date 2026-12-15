// Recipes from YouTube videos and Instagram posts.
//
// Creators often write the recipe under the video (YouTube description, Instagram
// caption), or link to it on their own site. This file reads links and that text;
// the network calls live in src/ai/. We always link back to the video.

import type { Recipe, RecipeIngredient, VideoPlatform } from './types';
import { parseIngredientLine } from './ingredientLine';
import { slug, siteName } from './recipeImport';

// ---------- Links ----------

export type SocialLink =
  | { platform: 'youtube'; videoId: string }
  | { platform: 'instagram'; code: string; kind: 'p' | 'reel' | 'tv' };

const YT_ID = /^[A-Za-z0-9_-]{11}$/;

/** A YouTube video or Instagram post link → what it points to; null for anything else. */
export function parseSocialUrl(raw: string): SocialLink | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.)/, '');
  const parts = u.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be') {
    return parts[0] && YT_ID.test(parts[0]) ? { platform: 'youtube', videoId: parts[0] } : null;
  }
  if (host === 'youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    const v = u.searchParams.get('v');
    if (parts[0] === 'watch' && v && YT_ID.test(v)) return { platform: 'youtube', videoId: v };
    if (['shorts', 'live', 'embed', 'v'].includes(parts[0]) && parts[1] && YT_ID.test(parts[1])) {
      return { platform: 'youtube', videoId: parts[1] };
    }
    return null;
  }
  if (host === 'instagram.com' || host === 'instagr.am') {
    // /p/CODE, /reel/CODE, /reels/CODE, /tv/CODE, also /username/p/CODE
    const i = parts.findIndex((p) => ['p', 'reel', 'reels', 'tv'].includes(p));
    const code = i >= 0 ? parts[i + 1] : undefined;
    if (!code || !/^[A-Za-z0-9_-]{5,40}$/.test(code)) return null;
    const kind = parts[i] === 'p' ? 'p' : parts[i] === 'tv' ? 'tv' : 'reel';
    return { platform: 'instagram', code, kind };
  }
  return null;
}

export const youtubeWatchUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`;
export const youtubeSearchUrl = (q: string) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
export const youtubeChannelUrl = (c: { id: string; handle?: string }) =>
  c.handle ? `https://www.youtube.com/@${c.handle}` : `https://www.youtube.com/channel/${c.id}`;
export const instagramPostUrl = (code: string, kind: 'p' | 'reel' | 'tv' = 'p') => `https://www.instagram.com/${kind}/${code}/`;
export const instagramProfileUrl = (handle: string) => `https://www.instagram.com/${handle}/`;
/** Instagram hashtag page, e.g. #chickenrecipes. */
export const instagramTagUrl = (words: string[]) =>
  `https://www.instagram.com/explore/tags/${encodeURIComponent(words.join('').toLowerCase().replace(/[^a-z0-9_]/g, ''))}/`;

/** "@Joshua.Weissman", "instagram.com/joshua.weissman/" → "joshua.weissman"; null if it can't be a handle. */
export function normalizeInstagramHandle(input: string): string | null {
  const s = input
    .trim()
    .replace(/^https?:\/\/(www\.)?instagram\.com\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(s) && !/^\.|\.$|\.\./.test(s) ? s : null;
}

/** What someone typed to find a YouTube channel: a @handle, a channel id, or words to search for. */
export function parseYoutubeChannelInput(
  input: string,
): { handle: string } | { channelId: string } | { query: string } | null {
  const s = input.trim();
  if (!s) return null;
  const url = s.match(/^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/(.+)$/i);
  const path = url ? url[1].split(/[?#]/)[0] : null;
  if (path) {
    const [first, second] = path.split('/');
    if (first.startsWith('@')) return { handle: first.slice(1) };
    if (first === 'channel' && second && /^UC[A-Za-z0-9_-]{22}$/.test(second)) return { channelId: second };
    if ((first === 'c' || first === 'user') && second) return { query: decodeURIComponent(second) };
    return { query: decodeURIComponent(first) };
  }
  if (/^UC[A-Za-z0-9_-]{22}$/.test(s)) return { channelId: s };
  if (/^@[A-Za-z0-9._-]{3,30}$/.test(s)) return { handle: s.slice(1) };
  return { query: s };
}

// ---------- Reading a recipe out of a description or caption ----------

export interface ParsedCaption {
  /** Ingredient lines as written ("2 cups flour"). */
  ingredientLines: string[];
  steps: string[];
  servings?: number;
  minutes?: number;
  /** Links that may lead to the full recipe, most likely first. */
  links: string[];
}

const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;

/** Social and shopping sites: never where the written recipe is. */
const NOT_RECIPE_HOSTS = [
  'youtube.com', 'youtu.be', 'instagram.com', 'tiktok.com', 'facebook.com', 'fb.com', 'twitter.com', 'x.com',
  'threads.net', 'pinterest.com', 'pin.it', 'snapchat.com', 'twitch.tv', 'discord.gg', 'discord.com', 'reddit.com',
  'patreon.com', 'amazon.com', 'amzn.to', 'amzn.com', 'a.co', 'spotify.com', 'apple.com', 'linktr.ee', 'beacons.ai',
  'ko-fi.com', 'buymeacoffee.com', 'cameo.com', 'shopmy.us', 'ltk.app', 'liketk.it', 'geni.us', 'epidemicsound.com',
  'artlist.io', 'skl.sh', 'gofundme.com', 'paypal.me', 'venmo.com', 'whatsapp.com',
];

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Links in the text that might be the full written recipe, best first. */
export function recipeLinks(text: string): string[] {
  return scoredLinks(text).map((s) => s.url);
}

/** Links worth trying, best first; a score above 0 means the text or the link itself says "recipe". */
function scoredLinks(text: string): { url: string; score: number }[] {
  const scored: { url: string; score: number; order: number }[] = [];
  const lines = text.split(/\r?\n/);
  let order = 0;
  lines.forEach((line, i) => {
    const context = `${lines[i - 1] ?? ''} ${line}`.toLowerCase();
    for (const m of line.matchAll(URL_RE)) {
      const url = m[0].replace(/[.,;:!?]+$/, '');
      const host = hostOf(url);
      if (!host || NOT_RECIPE_HOSTS.some((h) => host === h || host.endsWith('.' + h))) continue;
      if (scored.some((s) => s.url === url)) continue;
      let score = 0;
      if (/recipe|ingredients|written|printable|full instructions|measurements/.test(context)) score += 3;
      if (/\/recipes?\b|\/recipe-/.test(url.toLowerCase())) score += 2;
      if (/merch|shop|store|gear|equipment|affiliate|discount|code|sponsor|newsletter|course|book|cookbook/.test(context)) score -= 3;
      scored.push({ url, score, order: order++ });
    }
  });
  return scored
    .filter((s) => s.score >= 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ url, score }) => ({ url, score }));
}

const HEADER_PREFIX = '^[^a-z0-9]*'; // emoji, bullets, "▶", "~"
const INGREDIENT_HEADER = new RegExp(
  `${HEADER_PREFIX}(ingredients?|ingredient list|what you(?:'|’)?ll need|you(?:'|’)?ll need|you will need|shopping list)\\b\\s*(?:\\([^)]*\\))?\\s*[:\\-–—]?\\s*(.*)$`,
  'i',
);
const STEP_HEADER = new RegExp(
  `${HEADER_PREFIX}(instructions?|directions?|method|steps?|how to make(?: it)?|preparation|recipe steps|to make)\\b\\s*[:\\-–—]?\\s*(.*)$`,
  'i',
);
/** Lines that end a recipe section: links, hashtags, chapters, "follow me", gear lists. */
const STOP_LINE = new RegExp(
  [
    '^\\s*#\\w+(\\s+#\\w+)*\\s*$',
    '^\\s*https?://\\S+\\s*$',
    '^\\s*\\(?\\d{1,2}:\\d{2}',
    `${HEADER_PREFIX}(follow|subscribe|music|song|my (gear|equipment|kitchen|tools|cookbook|book)|shop|merch|business|sponsor|chapters|timestamps|time stamps|social|instagram|tiktok|facebook|twitter|patreon|website|blog|links?|connect|contact|join|get my|order my|pre-?order|check out|disclaimer|thanks|thank you|credits?|nutrition|notes?|(prep|cook|total|active) time|servings?|serves|yield|calories)\\b`,
  ].join('|'),
  'i',
);
const SUBHEADER = /^[^a-z0-9]*(for (the )?[a-z ]{2,30}|[a-z ]{2,24}):\s*$/i;
const QUANTITY_START = /^[^a-z0-9½¼¾⅓⅔⅛]*(\d|[½¼¾⅓⅔⅛]|a (pinch|dash|handful|splash|few|couple)|one |two |three |half )/i;

/** Remove bullets, checkboxes, and emoji from the start of a line. */
function stripBullet(line: string): string {
  return line
    .replace(/^[\s\-–—•*·▪▫◦●○■□▢☐✓✔✅☑️➡️👉🔸🔹⭐️★~>]+/u, '')
    .replace(/^\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*\s*/u, '')
    .trim();
}

function stripStepNumber(line: string): string {
  return line.replace(/^(step\s*)?\d{1,2}\s*[.):\-–]\s*/i, '').trim();
}

const looksLikeIngredient = (line: string) => line.length <= 90 && QUANTITY_START.test(line) && !/^\d{1,2}[.)]\s+[A-Z]/.test(line);
const looksLikeStep = (line: string) => /^(step\s*)?\d{1,2}\s*[.):]\s+\S/i.test(line);

/** Split a one-line list ("2 eggs, 1 cup flour, a pinch of salt") into items. */
function splitInline(s: string): string[] {
  return s
    .split(/\s*[,;•|]\s*(?![^()]*\))/)
    .map(stripBullet)
    .filter((x) => x.length > 1);
}

/** Split a paragraph of instructions into sentences. */
function splitSentences(s: string): string[] {
  return s
    .split(/(?<=[.!])\s+(?=[A-Z])/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function findServings(text: string): number | undefined {
  const m = text.match(/\b(?:serves|servings?:?|makes|yield:?)\s*(\d{1,2})\b|\b(\d{1,2})\s*(?:servings|portions)\b/i);
  const n = m ? Number(m[1] ?? m[2]) : NaN;
  return n > 0 && n <= 24 ? n : undefined;
}

function findMinutes(text: string): number | undefined {
  const toMin = (n: string, unit: string) => (/^h/i.test(unit) ? Number(n) * 60 : Number(n));
  const total = text.match(/\b(?:total(?: time)?|ready in|takes|done in)\s*:?\s*(\d{1,3})\s*(h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?)\b/i);
  if (total) return toMin(total[1], total[2]);
  let sum = 0;
  for (const label of ['prep', 'cook']) {
    const m = text.match(new RegExp(`\\b${label}(?: time)?\\s*:?\\s*(\\d{1,3})\\s*(h(?:ours?|rs?)?|m(?:in(?:ute)?s?)?)\\b`, 'i'));
    if (m) sum += toMin(m[1], m[2]);
  }
  return sum > 0 ? sum : undefined;
}

/**
 * Find the ingredients and steps in a YouTube description or Instagram caption.
 * Handles "Ingredients:" / "Instructions:" headings, one-line lists, numbered
 * steps, and plain runs of measured lines with no heading at all.
 */
export function parseCaption(text: string): ParsedCaption {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const ingredientLines: string[] = [];
  const steps: string[] = [];
  let mode: 'none' | 'ingredients' | 'steps' = 'none';
  let blankRun = 0;

  for (const rawLine of lines) {
    if (!rawLine) {
      blankRun++;
      // Two blank lines after the steps usually means the recipe is over.
      if (mode === 'steps' && blankRun >= 2) mode = 'none';
      continue;
    }
    blankRun = 0;
    const line = stripBullet(rawLine);
    if (!line) continue;

    const ingHead = line.match(INGREDIENT_HEADER);
    if (ingHead && line.length < 120 && !(mode === 'steps' && ingHead[2] && ingHead[2].length > 40)) {
      mode = 'ingredients';
      if (ingHead[2]) ingredientLines.push(...splitInline(ingHead[2]));
      continue;
    }
    const stepHead = line.match(STEP_HEADER);
    if (stepHead && (line.length < 40 || /[:\-–—]/.test(line.slice(0, stepHead[1].length + 3)))) {
      mode = 'steps';
      if (stepHead[2]) steps.push(...splitSentences(stripStepNumber(stepHead[2])));
      continue;
    }
    if (STOP_LINE.test(line) || STOP_LINE.test(rawLine)) {
      mode = 'none';
      continue;
    }

    if (mode === 'ingredients') {
      if (SUBHEADER.test(line)) continue; // "For the sauce:"
      if (looksLikeStep(line) && ingredientLines.length > 0) {
        mode = 'steps';
        steps.push(stripStepNumber(line));
        continue;
      }
      // A sentence after the list is the method, even without a heading.
      const sentence = /[.!]$/.test(line) && line.split(/\s+/).length >= 3 && !QUANTITY_START.test(line);
      if ((line.length > 100 || sentence) && ingredientLines.length >= 2) {
        mode = 'steps';
        steps.push(...splitSentences(line));
        continue;
      }
      ingredientLines.push(...(line.includes(',') && !QUANTITY_START.test(line) && line.length > 60 ? splitInline(line) : [line]));
      continue;
    }
    if (mode === 'steps') {
      if (SUBHEADER.test(line) && line.length < 30) continue;
      const step = stripStepNumber(line);
      if (step) steps.push(...(step.length > 220 ? splitSentences(step) : [step]));
      continue;
    }
    // No heading yet: pick up measured lines and numbered steps as we see them.
    if (looksLikeIngredient(line)) ingredientLines.push(line);
    else if (looksLikeStep(line) && ingredientLines.length >= 2) {
      mode = 'steps';
      steps.push(stripStepNumber(line));
    }
  }

  // Without a heading, only trust a real run of measured lines.
  const cleanedIngredients = ingredientLines.map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1 && l.length < 140);
  return {
    ingredientLines: cleanedIngredients,
    steps: steps.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => s.length > 3).slice(0, 30),
    servings: findServings(text),
    minutes: findMinutes(text),
    links: recipeLinks(text),
  };
}

const AMOUNT_RE =
  /^((?:\d+\s+)?\d+\/\d+|\d+(?:\.\d+)?|[½¼¾⅓⅔⅛]|\d+\s*[½¼¾⅓⅔⅛])(?:\s*(?:-|to)\s*\d+(?:\.\d+)?)?\s*(cups?|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|ounces?|oz|pounds?|lbs?|grams?|g|kg|ml|l|liters?|cloves?|cans?|sticks?|slices?|pinch(?:es)?|large|medium|small)?\b/i;

/** "2 cups flour, sifted" → "2 cups". */
export function amountOf(line: string): string | undefined {
  const m = line.trim().match(AMOUNT_RE);
  return m ? m[0].trim().replace(/\s+/g, ' ') : undefined;
}

/** Ingredient lines → matchable ingredients, keeping the amount as written. */
export function captionIngredients(lines: string[]): RecipeIngredient[] {
  const out: RecipeIngredient[] = [];
  for (const line of lines) {
    const ing = parseIngredientLine(line);
    if (!ing || out.some((o) => o.name === ing.name)) continue;
    const amount = amountOf(line);
    out.push(amount ? { ...ing, amount } : ing);
  }
  return out;
}

/** "The BEST Garlic Noodles | Easy 15 Minute Recipe #shorts" → "The BEST Garlic Noodles". */
export function cleanVideoTitle(title: string): string {
  let t = title.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/\s+/g, ' ').trim();
  const cut = t.split(/\s+[|•]\s+/)[0];
  if (cut.length >= 8) t = cut;
  return t.replace(/[\s\-–—:|]+$/, '').trim() || title.trim();
}

/** A title for a caption with no title of its own: its first real line. */
export function titleFromCaption(caption: string, fallback: string): string {
  for (const raw of caption.split('\n')) {
    const line = stripBullet(raw).replace(/#[\p{L}\p{N}_]+/gu, '').replace(/https?:\/\/\S+/g, '').trim();
    if (line.length < 4 || INGREDIENT_HEADER.test(line) || STEP_HEADER.test(line) || looksLikeIngredient(line)) continue;
    const first = line.split(/(?<=[.!?])\s/)[0].replace(/[.!?:]+$/, '');
    return first.length > 70 ? `${first.slice(0, 67).trim()}…` : first;
  }
  return fallback;
}

export interface VideoMeta {
  platform: VideoPlatform;
  /** Video id (YouTube) or post code (Instagram); makes the recipe id stable. */
  id: string;
  url: string;
  title: string;
  creator?: string;
  thumbnail?: string;
}

/** A recipe from a description/caption; null if it doesn't hold one. */
export function recipeFromCaption(text: string, meta: VideoMeta): Recipe | null {
  const parsed = parseCaption(text);
  const ingredients = captionIngredients(parsed.ingredientLines);
  if (ingredients.length < 2) return null;
  return {
    id: socialRecipeId(meta),
    title: meta.title,
    minutes: parsed.minutes ?? 30,
    kind: 'recipe',
    tags: [meta.platform, 'imported'],
    ingredients,
    steps: parsed.steps,
    servings: parsed.servings,
    source: 'user',
    sourceUrl: meta.url,
    video: { platform: meta.platform, url: meta.url, creator: meta.creator, thumbnail: meta.thumbnail, recipeFrom: 'caption' },
  };
}

/**
 * What a description or caption says about its recipe, before anyone taps "Get recipe":
 * - written: the ingredients are right there
 * - link: it links to a page that says it's the recipe
 * - maybe: amounts or an ingredients heading the app couldn't read itself (AI may)
 * - none: no sign of a written recipe (many videos only show it, or are a challenge or a vlog)
 * Undefined when the text isn't known.
 */
export type RecipeHint = 'written' | 'link' | 'maybe' | 'none';

const MEASURED =
  /(?:\d+(?:[./]\d+)?|[½¼¾⅓⅔⅛])\s*(?:cups?|tbsps?|tablespoons?|tsps?|teaspoons?|oz|ounces?|lbs?|pounds?|g|grams?|kg|ml|cloves?|tazas?|cucharadas?|cucharaditas?|gramos?)\b/gi;
/** An ingredients heading ("INGREDIENTS", "🛒 You'll need", "Ingredientes:"), not the word in passing ("$10,000 worth of ingredients"). */
const RECIPE_HEADING =
  /(?:^|\n)[^\p{L}\p{N}\n]*(?:ingredients?|ingredientes|what you(?:'|’)?ll need|you(?:'|’)?ll need)\b|\b(?:ingredients?|ingredientes)\s*:/iu;

export function recipeHint(text: string | undefined): RecipeHint | undefined {
  if (text === undefined) return undefined;
  const parsed = parseCaption(text);
  if (captionIngredients(parsed.ingredientLines).length >= 2) return 'written';
  const links = scoredLinks(text);
  if (links.some((l) => l.score > 0)) return 'link';
  if ((text.match(MEASURED)?.length ?? 0) >= 2 || RECIPE_HEADING.test(text)) return 'maybe';
  // A link to a page (not just a home page) might be the recipe even if nothing says so: let "Get recipe" try it.
  if (links.some((l) => pathOf(l.url).length > 1)) return 'maybe';
  return 'none';
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/+$/, '/');
  } catch {
    return '';
  }
}

/** A YouTube search result as the video a recipe links back to. */
export function youtubeVideoMeta(v: { id: string; title: string; channelTitle?: string; thumbnail?: string }): VideoMeta {
  return {
    platform: 'youtube',
    id: v.id,
    url: youtubeWatchUrl(v.id),
    title: cleanVideoTitle(v.title),
    creator: v.channelTitle || undefined,
    thumbnail: v.thumbnail,
  };
}

/**
 * The dish to suggest when AI writes a recipe for a video: its title without
 * clickbait ("The BEST Garlic Noodles!!" → "Garlic Noodles"). The person can change it,
 * which matters for challenge videos ("What Can You Cook With $10,000?").
 */
export function dishFromTitle(title: string): string {
  const t = cleanVideoTitle(title)
    .replace(/\b(?:the\s+)?(?:best|easiest|ultimate|perfect|famous|viral|easy|quick|simple|my|homemade)\b\s*/gi, '')
    .replace(/\b(?:recipe|how to make|how to cook)\b\s*/gi, '')
    .replace(/[!?]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length >= 3 ? t : cleanVideoTitle(title);
}

/**
 * A recipe AI wrote for the dish in a video that has no written recipe. It's the
 * person's own recipe (they can edit it), marked so it never passes for the creator's.
 */
export function inspiredByVideo(r: Recipe, meta: VideoMeta): Recipe {
  return {
    ...r,
    id: `${socialRecipeId(meta)}-ai`,
    tags: Array.from(new Set([...r.tags, meta.platform])),
    source: 'user',
    sourceUrl: meta.url,
    video: { platform: meta.platform, url: meta.url, creator: meta.creator, thumbnail: meta.thumbnail, recipeFrom: 'inspired' },
  };
}

export function socialRecipeId(meta: Pick<VideoMeta, 'platform' | 'id'>): string {
  return `${meta.platform === 'youtube' ? 'yt' : 'ig'}-${slug(meta.id) || meta.id}`;
}

/** Attach the video to a recipe found elsewhere (the creator's site, or AI). */
export function withVideo(r: Recipe, meta: VideoMeta, recipeFrom: 'site' | 'ai'): Recipe {
  return {
    ...r,
    id: recipeFrom === 'ai' ? socialRecipeId(meta) : r.id,
    tags: Array.from(new Set([...r.tags, meta.platform])),
    sourceUrl: recipeFrom === 'ai' ? meta.url : r.sourceUrl,
    video: { platform: meta.platform, url: meta.url, creator: meta.creator, thumbnail: meta.thumbnail, recipeFrom },
  };
}

export const PLATFORM_NAME: Record<VideoPlatform, string> = { youtube: 'YouTube', instagram: 'Instagram' };

/** Where a recipe came from, for lists: "Joshua Weissman · YouTube", "seriouseats.com". */
export function recipeSourceLabel(r: Recipe): string | undefined {
  if (r.video) return [r.video.creator, PLATFORM_NAME[r.video.platform]].filter(Boolean).join(' · ');
  return r.sourceUrl ? siteName(r.sourceUrl) : undefined;
}
