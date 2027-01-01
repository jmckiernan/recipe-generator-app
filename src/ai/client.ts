// Calls the Already Dinner AI server. The Claude API key lives on that server, never in the app.
// - Hosted web app: EXPO_PUBLIC_AI_URL=/api (Netlify functions on the same site, set in netlify.toml).
// - Local server (see /server): EXPO_PUBLIC_AI_URL=http://<computer-ip>:8787, optional EXPO_PUBLIC_AI_TOKEN.
// When signed in, requests carry your Supabase login so the hosted server knows it's you.

import type { Filters, InventoryItem, Location, Profile, Rating, Recipe, Style } from '../domain/types';
import { classify, GROUPS, type GroupId } from '../domain/taxonomy';
import { computeExpiry, type DateKind, type NoteItem } from '../domain/noteParser';
import { describeAmount } from '../domain/inventory';
import { daysUntil, toISODate } from '../domain/shelfLife';
import { normalizeName, own } from '../domain/normalize';
import { saneNutrition } from '../domain/nutrition';
import { violatesAllergies } from '../domain/taste';
import { getSupabase } from '../sync/supabase';
import { describeTypes } from '../domain/recipeTypes';
import { cleanPhotoItems, type PhotoFoodItem } from '../domain/foodReview';
import { cleanCurrency, cleanPrice, cleanText, cleanWeight, MAX_TEXT, orderStore } from '../domain/prices';
import { cleanAmount, cleanPeople, MAX_PLACE, mealCategory, mealHow, type MealCategory, type MealHow } from '../domain/mealsOut';
import { checkRecipe, webLink } from '../domain/recipeCheck';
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
  const sent = list(json.recipes);
  const recipes = sent.map((r, idx) => fromServer(r, `ai-${stamp}-${idx}`, 'ai')).filter((r): r is Recipe => r !== null);
  // Every recipe the server sent was unusable: say so rather than "no ideas".
  if (sent.length && !recipes.length) throw new Error(t('lang.ai.unexpected'));
  const tryNext = list(json.tryNext).filter(
    (x): x is { ingredient: string; why: string } => isObj(x) && typeof x.ingredient === 'string' && typeof x.why === 'string',
  );

  // Defense in depth: the prompt says no allergens, and we check again here.
  const safe = recipes.filter((r) => !violatesAllergies(r, profile.allergies));
  track('recipe_ideas_generated', {
    count: safe.length,
    style: body.style,
    meal: body.meal ?? null,
    typed_request: !!args.request?.trim(),
    food_count: inventory.length,
  });
  return { recipes: safe, tryNext, blocked: recipes.length - safe.length };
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
  const [first] = list(json.recipes);
  if (!first) throw new Error(t('lang.ai.noRecipe'));
  const checked = fromServer(first, 'idea', 'user');
  if (!checked) throw new Error(t('lang.ai.unexpected'));
  const recipe: Recipe = { ...checked, id: '' };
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
  if (!json.recipe) throw new Error(t('lang.ai.noRecipe'));
  const checked = fromServer({ ...json.recipe, copycat: undefined }, 'high-protein', 'user');
  if (!checked) throw new Error(t('lang.ai.unexpected'));
  const recipe: Recipe = { ...checked, id: '' };
  // Defense in depth: the prompt puts allergies first, and we check again here.
  if (violatesAllergies(recipe, profile.allergies)) throw new Error(t('lang.ai.allergen'));
  const changes = list(json.changes).filter((c): c is string => typeof c === 'string' && c.trim().length > 0).slice(0, 8);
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
  // Every answer is a JSON object; anything else (null, a number, a list) didn't come from our server's code.
  if (!isObj(json)) throw new Error(res.ok ? t('lang.ai.unexpected') : t('lang.ai.serverError', { status: res.status }));
  // A feature the admin made paid, on the free plan (server/features.ts): the server's message says where to upgrade.
  const refusal = json as { paidOnly?: unknown; feature?: unknown };
  if (refusal.paidOnly === true) {
    throw new PaidFeatureError(json.error ?? t('account.features.paidOnlyAny'), typeof refusal.feature === 'string' ? refusal.feature : undefined);
  }
  // The server streams its answer, so errors can arrive with a 200 status.
  if (!res.ok || json.error) {
    throw new Error(typeof json.error === 'string' && json.error ? json.error : t('lang.ai.serverError', { status: res.status }));
  }
  return json;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A list from the server's answer: missing is empty, anything else that isn't a list is a bad answer. */
function list(v: unknown): unknown[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new Error(t('lang.ai.unexpected'));
  return v;
}

/**
 * A recipe from the server's answer, checked like any recipe the app didn't write
 * itself (src/domain/recipeCheck.ts), with names ready for the matcher. null if it
 * isn't a recipe (no title or ingredient list).
 */
function fromServer(raw: unknown, id: string, source: Recipe['source']): Recipe | null {
  if (!isObj(raw)) return null;
  const checked = checkRecipe({
    id,
    title: raw.title,
    minutes: raw.minutes,
    kind: raw.kind,
    cuisine: raw.cuisine,
    tags: raw.tags,
    ingredients: raw.ingredients,
    steps: raw.steps,
    why: raw.why,
    servings: raw.servings,
    copycat: raw.copycat ?? undefined,
    nutrition: raw.nutrition ?? undefined,
    source,
  });
  if (!checked || !checked.ingredients.length) return null;
  const ingredients = checked.ingredients
    .map((x) => ({ ...x, name: normalizeName(x.name), amount: x.amount || undefined }))
    .filter((x) => x.name);
  const recipe: Recipe = { ...checked, ingredients };
  const nutrition = saneNutrition(checked.nutrition);
  if (nutrition) recipe.nutrition = nutrition;
  else delete recipe.nutrition;
  return recipe;
}

/** A food line on a receipt: what it is, how many, and what it cost when the AI could read it. */
export interface ReceiptItem {
  name: string;
  count: number;
  /** Dollars (or the receipt's currency) for the line, after any coupon on it, before tax. */
  price?: number;
  /** Pounds, for food sold by weight. */
  weightLb?: number;
  brand?: string;
  size?: string;
}

/** What a restaurant receipt adds: kept as one meal out (domain/mealsOut), never as food. */
export interface ReadMeal {
  /** Amount paid with tax and tip, when the receipt shows it. */
  total?: number;
  subtotal?: number;
  tax?: number;
  tip?: number;
  category: MealCategory;
  how?: MealHow;
  /** How many it fed, when the receipt says. */
  people?: number;
}

export interface ReadReceipt {
  /** Groceries, or a meal out (restaurant, fast food, cafe, bar, restaurant delivery). */
  kind: 'grocery' | 'restaurant';
  /** False when the AI couldn't tell for sure: the review asks. */
  sure: boolean;
  /** Only when kind is restaurant. */
  meal?: ReadMeal;
  /** The restaurant alone, for a delivery order ("Chipotle", not "Chipotle · DoorDash"). */
  place?: string;
  store: string;
  /** YYYY-MM-DD, when printed. */
  date?: string;
  /** 3-letter code; missing means dollars. */
  currency?: string;
  items: ReceiptItem[];
}

type MediaType = 'image/jpeg' | 'image/png' | 'image/webp';
type RawReceipt = {
  store?: unknown;
  service?: unknown;
  date?: unknown;
  currency?: unknown;
  items?: unknown;
  kind?: unknown;
  sure?: unknown;
  subtotal?: unknown;
  tax?: unknown;
  tip?: unknown;
  total?: unknown;
  category?: unknown;
  how?: unknown;
  people?: unknown;
};

/** What the server read off a receipt or an order, cleaned: nothing odd reaches the screen. */
function cleanReceipt(r: RawReceipt, store: string): ReadReceipt {
  const restaurant = r.kind === 'restaurant';
  const place = cleanText(r.store, MAX_PLACE);
  return {
    kind: restaurant ? 'restaurant' : 'grocery',
    // An older server sends no kind: that's a grocery receipt, for sure.
    sure: r.kind === undefined ? true : r.sure !== false,
    // A meal out, or maybe one: keep its totals for the review in case it was.
    ...(restaurant || (r.kind !== undefined && r.sure === false)
      ? {
          meal: {
            total: cleanAmount(r.total),
            subtotal: cleanAmount(r.subtotal),
            tax: cleanAmount(r.tax),
            tip: cleanAmount(r.tip),
            category: mealCategory(r.category),
            how: mealHow(r.how),
            people: typeof r.people === 'number' && r.people >= 1 ? cleanPeople(r.people) : undefined,
          },
          place: place ?? (cleanText(r.service, MAX_PLACE) || undefined),
        }
      : {}),
    store,
    date: typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : undefined,
    currency: cleanCurrency(r.currency),
    items: list(r.items)
      .filter((i): i is Record<string, unknown> & { name: string } => isObj(i) && typeof i.name === 'string')
      .map((i) => ({
        name: normalizeName(i.name),
        count: Math.max(1, Math.round(Number(i.count)) || 1),
        price: cleanPrice(i.price),
        weightLb: cleanWeight(i.weightLb),
        brand: cleanText(i.brand, MAX_TEXT.brand),
        size: cleanText(i.size, MAX_TEXT.size),
      }))
      .filter((i) => i.name),
  };
}

/**
 * A receipt → groceries (food items and their prices) or a meal out (the restaurant and
 * its totals). One photo of a paper receipt, or up to six screenshots of an email or text
 * receipt. Claude reads it on the server and says which kind it is.
 */
export async function scanReceipt(images: { imageBase64: string; mediaType: MediaType }[]): Promise<ReadReceipt> {
  const r =
    images.length === 1
      ? await post<RawReceipt>('/receipt', images[0])
      : await post<RawReceipt>('/receipt', { kind: 'receipt', images: images.slice(0, MAX_ORDER_SCREENSHOTS) });
  return cleanReceipt(r, typeof r.store === 'string' ? r.store : '');
}

/** Most screenshots of one online order the server reads at once (server/core.ts). */
export const MAX_ORDER_SCREENSHOTS = 6;

/**
 * Screenshots of an online grocery order (Instacart, Walmart, Amazon Fresh…) → what was
 * delivered and what each line cost. One AI request, whatever the number of screenshots.
 * The store is "Safeway · Instacart": delivery prices are kept apart from the shelf's.
 */
export async function scanOrder(images: { imageBase64: string; mediaType: MediaType }[], today: Date = new Date()): Promise<ReadReceipt> {
  const r = await post<RawReceipt>('/receipt', { kind: 'order', images: images.slice(0, MAX_ORDER_SCREENSHOTS), today: toISODate(today) });
  return cleanReceipt(r, orderStore(r.store, r.service));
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
  /** Which of the foods searched for found it (Brave Search only). */
  uses?: string[];
}

/**
 * Web search limited to the user's favorite recipe sites: Claude's web search, or
 * Brave Search when the admin turned it on. `blocked`: sites AI search couldn't use.
 */
export async function findOnSites(args: {
  sites: string[];
  ingredients: string[];
  likes: string[];
  allergies: string[];
  request?: string;
}): Promise<{ recipes: FoundRecipe[]; blocked: string[]; engine: 'ai' | 'brave' }> {
  const r = await post<{ recipes?: unknown; blocked?: unknown; engine?: unknown }>('/find-recipes', args);
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const strings = (v: unknown) => list(v).filter((b): b is string => typeof b === 'string');
  const recipes = list(r.recipes)
    .filter(isObj)
    .map((x) => {
      const uses = strings(x.uses);
      return { title: text(x.title).trim(), url: webLink(x.url) ?? '', site: text(x.site), why: text(x.why), ...(uses.length ? { uses } : {}) };
    })
    .filter((x) => x.title && x.url);
  return { recipes, blocked: strings(r.blocked), engine: r.engine === 'brave' ? 'brave' : 'ai' };
}

/**
 * Read a recipe page through the server. Browsers can't read other sites'
 * pages directly, so the web app needs this; the phone app can fetch directly.
 */
export async function fetchRecipeHtml(url: string): Promise<{ url: string; html: string }> {
  const r = await post<{ url?: unknown; html?: unknown }>('/fetch-recipe', { url });
  if (typeof r.html !== 'string') throw new Error(t('lang.ai.unexpected'));
  return { url: typeof r.url === 'string' ? r.url : url, html: r.html };
}

/**
 * Let Claude read list lines the app's own reader was unsure about.
 * Returns items in the same shape as the reader, keyed by input line.
 */
export async function readUnclearLines(
  lines: { raw: string; location: Location }[],
  today = new Date(),
): Promise<{ index: number; item: NoteItem }[]> {
  const r = await post<{ items?: unknown }>('/parse-items', {
    lines: lines.map((l) => l.raw),
    today: toISODate(today),
    groups: (Object.keys(GROUPS) as GroupId[]).map((id) => `${id}: ${GROUPS[id].label}`),
  });
  const out: { index: number; item: NoteItem }[] = [];
  for (const a of list(r.items).filter(isParsedItem)) {
    const src = lines[a.line];
    if (!src || !a.name.trim()) continue;
    const group: GroupId = own(GROUPS, a.group) ? (a.group as GroupId) : classify(a.name);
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

/** The server's reading of one line, in the shape above (the text fields can be empty). */
function isParsedItem(v: unknown): v is AiParsedItem {
  if (!isObj(v) || !Number.isInteger(v.line) || typeof v.name !== 'string') return false;
  for (const k of ['size', 'brand', 'date', 'group', 'notes'] as const) if (typeof v[k] !== 'string') v[k] = '';
  if (typeof v.count !== 'number') v.count = 1;
  if (!['opened', 'sealed', 'unknown'].includes(v.opened as string)) v.opened = 'unknown';
  if (!['best-by', 'use-by', 'sell-by', 'packed', 'none'].includes(v.dateKind as string)) v.dateKind = 'none';
  v.useSoon = v.useSoon === true;
  return true;
}

// ---------- Recipe videos (YouTube, Instagram) ----------

export interface VideoSummary {
  id: string;
  title: string;
  channelId: string;
  channelTitle: string;
  thumbnail?: string;
  publishedAt?: string;
  /** The full description, when the server sent it: says whether there's a written recipe (domain/social recipeHint). */
  description?: string;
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
  const r = await post<{ videos?: unknown; quota?: Quota }>('/youtube-search', args);
  const videos = list(r.videos)
    .filter((v): v is VideoSummary => isObj(v) && typeof v.id === 'string' && typeof v.title === 'string' && typeof v.channelId === 'string')
    .map((v) => (v.description === undefined || typeof v.description === 'string' ? v : { ...v, description: undefined }));
  return { videos, quota: r.quota };
}

/** Find YouTube channels by @handle, channel id, or name. */
export async function findYoutubeChannels(args: { handle: string } | { channelId: string } | { query: string }): Promise<ChannelSummary[]> {
  const r = await post<{ channels?: unknown }>('/youtube-channels', args);
  return list(r.channels).filter((c): c is ChannelSummary => isObj(c) && typeof c.id === 'string' && typeof c.title === 'string');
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
  const r = await post<Partial<Record<keyof ReadRecipe, unknown>>>('/read-recipe-text', { ...args, text: args.text.slice(0, 12_000) });
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    found: r.found === true,
    title: typeof r.title === 'string' ? r.title : '',
    minutes: num(r.minutes),
    servings: num(r.servings),
    ingredients: list(r.ingredients)
      .filter((i): i is Record<string, unknown> & { name: string } => isObj(i) && typeof i.name === 'string')
      .map((i) => ({ name: i.name, amount: typeof i.amount === 'string' ? i.amount : '', optional: i.optional === true })),
    steps: list(r.steps).filter((x): x is string => typeof x === 'string'),
  };
}
