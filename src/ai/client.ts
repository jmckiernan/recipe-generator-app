// Calls the FridgeChef AI server. The Claude API key lives on that server, never in the app.
// - Hosted web app: EXPO_PUBLIC_AI_URL=/api (Netlify functions on the same site, set in netlify.toml).
// - Local server (see /server): EXPO_PUBLIC_AI_URL=http://<computer-ip>:8787, optional EXPO_PUBLIC_AI_TOKEN.
// When signed in, requests carry your Supabase login so the hosted server knows it's you.

import type { Filters, InventoryItem, Location, Profile, Rating, Recipe, Style } from '../domain/types';
import { classify, GROUPS, type GroupId } from '../domain/taxonomy';
import { computeExpiry, type DateKind, type NoteItem } from '../domain/noteParser';
import { describeAmount } from '../domain/inventory';
import { daysUntil, toISODate } from '../domain/shelfLife';
import { normalizeName } from '../domain/normalize';
import { saneNutrition } from '../domain/nutrition';
import { violatesAllergies } from '../domain/taste';
import { getSupabase } from '../sync/supabase';
import { describeTypes } from '../domain/recipeTypes';
import { cleanPhotoItems, type PhotoFoodItem } from '../domain/foodReview';
import { getLanguage, t } from '../i18n';
import { track } from '../lib/analytics';

const AI_URL = process.env.EXPO_PUBLIC_AI_URL;
const AI_TOKEN = process.env.EXPO_PUBLIC_AI_TOKEN;

export const aiConfigured = (): boolean => Boolean(AI_URL);

async function authHeader(): Promise<Record<string, string>> {
  const session = (await getSupabase()?.auth.getSession())?.data.session;
  if (session?.access_token) return { authorization: `Bearer ${session.access_token}` };
  return AI_TOKEN ? { authorization: `Bearer ${AI_TOKEN}` } : {};
}

/**
 * The server refused a feature the admin made paid (src/domain/features.ts): this
 * account is on the free plan. The message, in the app's language, says where to upgrade.
 */
export class PaidFeatureError extends Error {
  readonly paidOnly = true;
  readonly feature?: string;
  constructor(message: string, feature?: string) {
    super(message);
    this.name = 'PaidFeatureError';
    this.feature = feature;
  }
}

/** Was this error the server saying "that's part of the paid plan"? */
export const isPaidOnly = (e: unknown): e is PaidFeatureError =>
  e instanceof PaidFeatureError || (typeof e === 'object' && e !== null && (e as { paidOnly?: unknown }).paidOnly === true);

export interface AiResult {
  recipes: Recipe[];
  tryNext: { ingredient: string; why: string }[];
  /** Recipes the app dropped because they conflicted with allergies. */
  blocked: number;
}

interface ServerRecipe {
  title: string;
  minutes: number;
  kind: 'assembly' | 'recipe';
  cuisine: string;
  tags: string[];
  ingredients: { name: string; use: 'all' | 'half' | 'some'; optional: boolean; amount?: string }[];
  steps: string[];
  why: string;
  servings: number;
  copycat?: { restaurant: string; dish: string; savingsPerServing: number } | null;
  /** Per serving. Older servers don't send it; then the app estimates. */
  nutrition?: { kcal: number; protein: number; carbs: number; fat: number } | null;
}

export async function generateRecipes(args: {
  inventory: InventoryItem[];
  profile: Profile;
  ratings: Rating[];
  ratedTitles: Map<string, string>;
  recentCooks: string[];
  filters: Filters;
  request?: string;
  style?: Style;
  /** Every recipe must use these foods. */
  mustUse?: string[];
  /** Defaults to the meal picked in filters. */
  meal?: import('../domain/recipeTypes').MealId;
  servings?: number;
}): Promise<AiResult> {
  if (!AI_URL) throw new Error(t('lang.ai.notConfigured'));
  const { inventory, profile, ratings, ratedTitles, filters } = args;
  const titleOf = (id: string) => ratedTitles.get(id) ?? id;

  const body = {
    inventory: inventory.map((i) => ({
      name: i.name,
      amount: describeAmount(i),
      daysLeft: daysUntil(i.expiresAt),
    })),
    staples: profile.staples,
    likes: profile.likes,
    dislikes: profile.dislikes,
    allergies: profile.allergies,
    favoriteRestaurants: profile.favoriteRestaurants,
    topRated: ratings.filter((r) => r.stars >= 4).map((r) => titleOf(r.recipeId)),
    lowRated: ratings.filter((r) => r.stars <= 2).map((r) => titleOf(r.recipeId)),
    recentCooks: args.recentCooks,
    filters,
    request: args.request,
    style: args.style ?? 'classic',
    count: 4,
    mustUse: args.mustUse,
    meal: args.meal ?? filters.meal,
    servings: args.servings,
    types: describeTypes(filters.types),
    proteinFirst: profile.proteinFirst || undefined,
  };

  const json = await post<{
    recipes?: ServerRecipe[];
    tryNext?: { ingredient: string; why: string }[];
  }>('/recipes', body);

  const stamp = Date.now().toString(36);
  const recipes: Recipe[] = (json.recipes ?? []).map((r, idx) => ({
    id: `ai-${stamp}-${idx}`,
    title: r.title,
    minutes: r.minutes,
    kind: r.kind,
    cuisine: r.cuisine,
    tags: r.tags,
    ingredients: r.ingredients.map((x) => ({ ...x, name: normalizeName(x.name), amount: x.amount || undefined })),
    steps: r.steps,
    why: r.why,
    servings: r.servings,
    copycat: r.copycat ?? undefined,
    nutrition: saneNutrition(r.nutrition ?? undefined),
    source: 'ai',
  }));

  // Defense in depth: the prompt says no allergens, and we check again here.
  const safe = recipes.filter((r) => !violatesAllergies(r, profile.allergies));
  track('recipe_ideas_generated', {
    count: safe.length,
    style: body.style,
    meal: body.meal ?? null,
    typed_request: !!args.request?.trim(),
    food_count: inventory.length,
  });
  return { recipes: safe, tryNext: json.tryNext ?? [], blocked: recipes.length - safe.length };
}

/**
 * Write a full recipe for a dish you have in mind ("avocado toast with pickled
 * onions" from a café). Uses what you know about it and what's in your kitchen.
 */
export async function recipeFromIdea(args: {
  dish: string;
  notes?: string;
  ingredients?: string[];
  inventory: InventoryItem[];
  profile: Profile;
  servings?: number;
}): Promise<Recipe> {
  const { profile } = args;
  const json = await post<{ recipes?: ServerRecipe[] }>('/recipes', {
    inventory: args.inventory.map((i) => ({ name: i.name, amount: describeAmount(i), daysLeft: daysUntil(i.expiresAt) })),
    staples: profile.staples,
    likes: profile.likes,
    dislikes: profile.dislikes,
    allergies: profile.allergies,
    favoriteRestaurants: [],
    topRated: [],
    lowRated: [],
    recentCooks: [],
    filters: { canBuy: 20 },
    count: 1,
    servings: args.servings,
    idea: { dish: args.dish, notes: args.notes || undefined, ingredients: args.ingredients?.length ? args.ingredients : undefined },
    // Older servers don't know "idea"; this asks for the same thing in words.
    request: `Write the full recipe for "${args.dish}" exactly as named${args.ingredients?.length ? `, with ${args.ingredients.join(', ')}` : ''}. Buying ingredients is fine.`.slice(0, 500),
  });
  const r = json.recipes?.[0];
  if (!r) throw new Error(t('lang.ai.noRecipe'));
  const recipe: Recipe = {
    id: '',
    title: r.title,
    minutes: r.minutes,
    kind: r.kind,
    cuisine: r.cuisine,
    tags: r.tags,
    ingredients: r.ingredients.map((x) => ({ ...x, name: normalizeName(x.name), amount: x.amount || undefined })),
    steps: r.steps,
    why: r.why,
    servings: r.servings,
    copycat: r.copycat ?? undefined,
    nutrition: saneNutrition(r.nutrition ?? undefined),
    source: 'user',
  };
  if (violatesAllergies(recipe, profile.allergies)) {
    throw new Error(t('lang.ai.allergen'));
  }
  return recipe;
}

/**
 * The AI rewrites a recipe as a high-protein version: at least `grams` of protein a
 * serving (the app's bar: 30 g, 25 g at breakfast), the same dish otherwise, and
 * nothing that clashes with allergies. Paid by default (src/domain/features.ts).
 */
export async function rewriteHighProtein(args: {
  recipe: Recipe;
  grams: number;
  /** Protein a serving now, as the app counts it. */
  proteinNow?: number;
  profile: Profile;
  inventory: InventoryItem[];
}): Promise<{ recipe: Recipe; changes: string[] }> {
  const { recipe: r, profile } = args;
  const clip = (s: string, n: number) => s.slice(0, n);
  const json = await post<{ recipe?: ServerRecipe; changes?: string[] }>('/high-protein', {
    recipe: {
      title: clip(r.title, 200),
      servings: Math.min(50, Math.max(1, Math.round(r.servings ?? 2))),
      minutes: r.minutes > 0 ? Math.min(24 * 60, r.minutes) : undefined,
      cuisine: r.cuisine ? clip(r.cuisine, 60) : undefined,
      tags: r.tags.slice(0, 30).map((x) => clip(x, 40)),
      ingredients: r.ingredients.slice(0, 60).map((i) => ({
        name: clip(i.name, 100),
        amount: i.amount ? clip(i.amount, 80) : undefined,
        optional: i.optional || undefined,
      })),
      steps: r.steps.slice(0, 40).map((x) => clip(x, 1500)),
    },
    proteinNow: args.proteinNow === undefined ? undefined : Math.min(300, Math.max(0, Math.round(args.proteinNow))),
    grams: Math.min(80, Math.max(10, Math.round(args.grams))),
    allergies: profile.allergies.slice(0, 30).map((x) => clip(x, 60)),
    dislikes: profile.dislikes.slice(0, 60).map((x) => clip(x, 60)),
    have: args.inventory.slice(0, 200).map((i) => clip(i.name, 100)),
  });
  const x = json.recipe;
  if (!x) throw new Error(t('lang.ai.noRecipe'));
  const recipe: Recipe = {
    id: '',
    title: x.title,
    minutes: x.minutes,
    kind: x.kind,
    cuisine: x.cuisine,
    tags: x.tags,
    ingredients: x.ingredients.map((i) => ({ ...i, name: normalizeName(i.name), amount: i.amount || undefined })),
    steps: x.steps,
    why: x.why,
    servings: x.servings,
    nutrition: saneNutrition(x.nutrition ?? undefined),
    source: 'user',
  };
  // Defense in depth: the prompt puts allergies first, and we check again here.
  if (violatesAllergies(recipe, profile.allergies)) throw new Error(t('lang.ai.allergen'));
  const changes = (json.changes ?? []).filter((c): c is string => typeof c === 'string' && c.trim().length > 0).slice(0, 8);
  return { recipe, changes };
}

async function post<T>(path: string, body: unknown): Promise<T> {
  if (!AI_URL) throw new Error(t('lang.ai.notConfigured'));
  // The app's language: the server writes recipe text, and its own messages, in it.
  const lang = getLanguage();
  const withLang = body && typeof body === 'object' && !Array.isArray(body) ? { ...body, lang } : body;
  let res: Response;
  try {
    res = await fetch(`${AI_URL.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-app-language': lang, ...(await authHeader()) },
      body: JSON.stringify(withLang),
    });
  } catch {
    throw new Error(t('lang.ai.unreachable'));
  }
  const text = await res.text();
  let json: (T & { error?: string }) | undefined;
  try {
    json = JSON.parse(text) as T & { error?: string };
  } catch {
    // An HTML page instead of JSON: the host gave up waiting (timeout) or had an outage.
    // A 401/403 page (not our JSON) means the host itself turned the request away,
    // e.g. the site is behind a login, so the server never ran. Say so, not "too long".
    if (res.status === 401 || res.status === 403) throw new Error(t('lang.ai.blocked', { status: res.status }));
    throw new Error(
      res.status === 502 || res.status === 504 || /timeout/i.test(text)
        ? t('lang.ai.timeout')
        : !res.ok
          ? t('lang.ai.serverError', { status: res.status })
          : t('lang.ai.unexpected'),
    );
  }
  // A feature the admin made paid, on the free plan (server/features.ts): the server's message says where to upgrade.
  const refusal = json as { paidOnly?: unknown; feature?: unknown };
  if (refusal.paidOnly === true) {
    throw new PaidFeatureError(json.error ?? t('account.features.paidOnlyAny'), typeof refusal.feature === 'string' ? refusal.feature : undefined);
  }
  // The server streams its answer, so errors can arrive with a 200 status.
  if (!res.ok || json.error) throw new Error(json.error ?? t('lang.ai.serverError', { status: res.status }));
  return json;
}

/** Photo of a grocery receipt → food items (Claude reads it on the server). */
export async function scanReceipt(
  imageBase64: string,
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp',
): Promise<{ store: string; items: { name: string; count: number }[] }> {
  const r = await post<{ store: string; items: { name: string; count: number }[] }>('/receipt', { imageBase64, mediaType });
  return {
    store: r.store,
    items: r.items
      .map((i) => ({ name: normalizeName(i.name), count: Math.max(1, Math.round(i.count) || 1) }))
      .filter((i) => i.name),
  };
}

/**
 * Photo of a fridge shelf, pantry or grocery haul → the foods in it, with rough
 * amounts where the AI can tell. Counts as one AI request; `quota` is what's left today.
 */
export async function scanFoodPhoto(
  imageBase64: string,
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp',
): Promise<{ items: PhotoFoodItem[]; quota?: Quota }> {
  const r = await post<{ items: unknown; quota?: Quota }>('/food-photo', { imageBase64, mediaType });
  return { items: cleanPhotoItems(r), quota: r.quota };
}

export interface FoundRecipe {
  title: string;
  url: string;
  site: string;
  why: string;
}

/** Web search limited to the user's favorite recipe sites. */
export async function findOnSites(args: {
  sites: string[];
  ingredients: string[];
  likes: string[];
  allergies: string[];
  request?: string;
}): Promise<{ recipes: FoundRecipe[]; blocked: string[] }> {
  const r = await post<{ recipes: FoundRecipe[]; blocked?: string[] }>('/find-recipes', args);
  return { recipes: r.recipes, blocked: r.blocked ?? [] };
}

/**
 * Read a recipe page through the server. Browsers can't read other sites'
 * pages directly, so the web app needs this; the phone app can fetch directly.
 */
export async function fetchRecipeHtml(url: string): Promise<{ url: string; html: string }> {
  return post<{ url: string; html: string }>('/fetch-recipe', { url });
}

/**
 * Let Claude read list lines the app's own reader was unsure about.
 * Returns items in the same shape as the reader, keyed by input line.
 */
export async function readUnclearLines(
  lines: { raw: string; location: Location }[],
  today = new Date(),
): Promise<{ index: number; item: NoteItem }[]> {
  const r = await post<{ items: AiParsedItem[] }>('/parse-items', {
    lines: lines.map((l) => l.raw),
    today: toISODate(today),
    groups: (Object.keys(GROUPS) as GroupId[]).map((id) => `${id}: ${GROUPS[id].label}`),
  });
  const out: { index: number; item: NoteItem }[] = [];
  for (const a of r.items) {
    const src = lines[a.line];
    if (!src || !a.name.trim()) continue;
    const group: GroupId = a.group in GROUPS ? (a.group as GroupId) : classify(a.name);
    const opened = a.opened === 'opened' ? true : a.opened === 'sealed' ? false : undefined;
    const printedDate = /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : undefined;
    const kind: DateKind = printedDate && a.dateKind !== 'none' ? a.dateKind : printedDate ? 'best-by' : 'estimated';
    const { expiresAt, estimated } = computeExpiry({ group, location: src.location, opened, printedDate, kind, today });
    out.push({
      index: a.line,
      item: {
        raw: src.raw,
        name: normalizeName(a.name) || a.name.toLowerCase(),
        brand: a.brand || undefined,
        count: Math.max(1, Math.round(a.count) || 1),
        qtyLevel: 'full',
        size: a.size || undefined,
        opened,
        location: src.location,
        group,
        printedDate,
        dateKind: kind,
        expiresAt,
        expiryEstimated: estimated,
        notes: a.notes || undefined,
        useSoon: a.useSoon || undefined,
        issues: [],
      },
    });
  }
  return out;
}

interface AiParsedItem {
  line: number;
  name: string;
  count: number;
  size: string;
  brand: string;
  opened: 'opened' | 'sealed' | 'unknown';
  date: string;
  dateKind: 'best-by' | 'use-by' | 'sell-by' | 'packed' | 'none';
  group: string;
  notes: string;
  useSoon: boolean;
}

// ---------- Recipe videos (YouTube, Instagram) ----------

export interface VideoSummary {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  thumbnail?: string;
  publishedAt?: string;
}

export interface VideoDetails extends VideoSummary {
  description: string;
  minutes?: number;
}

export interface ChannelSummary {
  id: string;
  title: string;
  handle?: string;
  thumbnail?: string;
}

/** This period's use of a limit, when the server keeps count. On a Family plan it's the household's. */
export interface Quota {
  plan: 'free' | 'paid' | 'family';
  used: number;
  limit: number;
  period?: 'day' | 'month';
  shared?: boolean;
}

/**
 * Search YouTube for recipe videos, optionally only on chosen channels (one
 * search each). No query + channels = their latest videos, which isn't counted.
 */
export async function searchYoutube(args: {
  query: string;
  channelIds?: string[];
}): Promise<{ videos: VideoSummary[]; quota?: Quota }> {
  return post<{ videos: VideoSummary[]; quota?: Quota }>('/youtube-search', args);
}

/** Find YouTube channels by @handle, channel id, or name. */
export async function findYoutubeChannels(args: { handle: string } | { channelId: string } | { query: string }): Promise<ChannelSummary[]> {
  return (await post<{ channels: ChannelSummary[] }>('/youtube-channels', args)).channels;
}

/** A YouTube video's title and full description. */
export async function getYoutubeVideo(videoId: string): Promise<VideoDetails> {
  return post<VideoDetails>('/youtube-video', { videoId });
}

/** A public Instagram post's caption, when Instagram shows it to the server (often it doesn't: caption is ''). */
export async function getInstagramPost(code: string, kind: 'p' | 'reel' | 'tv'): Promise<{ url: string; caption: string; author?: string; thumbnail?: string }> {
  return post('/instagram-post', { code, kind });
}

export interface ReadRecipe {
  found: boolean;
  title: string;
  minutes: number;
  servings: number;
  ingredients: { name: string; amount: string; optional: boolean }[];
  steps: string[];
}

/** Let Claude copy the recipe out of a description or caption the app couldn't read itself. */
export async function readRecipeText(args: { text: string; title?: string; creator?: string; platform: 'youtube' | 'instagram' }): Promise<ReadRecipe> {
  return post<ReadRecipe>('/read-recipe-text', { ...args, text: args.text.slice(0, 12_000) });
}
