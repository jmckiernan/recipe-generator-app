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
import { violatesAllergies } from '../domain/taste';
import { getSupabase } from '../sync/supabase';
import { describeTypes } from '../domain/recipeTypes';

const AI_URL = process.env.EXPO_PUBLIC_AI_URL;
const AI_TOKEN = process.env.EXPO_PUBLIC_AI_TOKEN;

export const aiConfigured = (): boolean => Boolean(AI_URL);

async function authHeader(): Promise<Record<string, string>> {
  const session = (await getSupabase()?.auth.getSession())?.data.session;
  if (session?.access_token) return { authorization: `Bearer ${session.access_token}` };
  return AI_TOKEN ? { authorization: `Bearer ${AI_TOKEN}` } : {};
}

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
  meal?: 'breakfast' | 'lunch' | 'dinner';
  servings?: number;
}): Promise<AiResult> {
  if (!AI_URL) throw new Error('AI server not configured. Set EXPO_PUBLIC_AI_URL.');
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
    meal: args.meal,
    servings: args.servings,
    types: describeTypes(filters.types),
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
    source: 'ai',
  }));

  // Defense in depth: the prompt says no allergens, and we check again here.
  const safe = recipes.filter((r) => !violatesAllergies(r, profile.allergies));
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
  if (!r) throw new Error('The AI didn’t send back a recipe. Try again.');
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
    source: 'user',
  };
  if (violatesAllergies(recipe, profile.allergies)) {
    throw new Error('The recipe the AI wrote has something you’re allergic to, so it wasn’t used. Try again, or list the ingredients you want.');
  }
  return recipe;
}

async function post<T>(path: string, body: unknown): Promise<T> {
  if (!AI_URL) throw new Error('AI server not configured. Set EXPO_PUBLIC_AI_URL.');
  let res: Response;
  try {
    res = await fetch(`${AI_URL.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Couldn’t reach the AI. Check your connection and try again.');
  }
  const text = await res.text();
  let json: (T & { error?: string }) | undefined;
  try {
    json = JSON.parse(text) as T & { error?: string };
  } catch {
    // An HTML page instead of JSON: the host gave up waiting (timeout) or had an outage.
    throw new Error(
      res.status === 502 || res.status === 504 || !res.ok || /timeout/i.test(text)
        ? 'The AI took too long to answer. Try again, or ask for something simpler.'
        : 'The AI sent back something unexpected. Try again.',
    );
  }
  // The server streams its answer, so errors can arrive with a 200 status.
  if (!res.ok || json.error) throw new Error(json.error ?? `AI server error ${res.status}`);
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
}): Promise<FoundRecipe[]> {
  const r = await post<{ recipes: FoundRecipe[] }>('/find-recipes', args);
  return r.recipes;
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
