// Recipes the app didn't write itself (a household member's synced recipe box, an
// old saved copy) are checked before any screen uses them: the right shapes, so one
// odd row can't break a screen, and only web links that go where they say.

import { splitAmount } from './normalize';
import { parseSocialUrl } from './social';
import type { DrinkInfo, Recipe, RecipeIngredient, VideoPlatform } from './types';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const oneOf = <T extends string>(v: unknown, options: readonly T[]): T | undefined =>
  typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : undefined;

/** The link if it's an ordinary web link (http or https), else undefined. */
export function webLink(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? raw : undefined;
  } catch {
    return undefined;
  }
}

/** The video link if it's a YouTube or Instagram link on the platform the recipe says. */
export function videoLink(platform: VideoPlatform, raw: unknown): string | undefined {
  const link = webLink(raw);
  return link && parseSocialUrl(link)?.platform === platform ? link : undefined;
}

/** Sets `key` on `out` when `value` is defined, and removes it otherwise. */
function put<T extends object, K extends keyof T>(out: T, key: K, value: T[K] | undefined) {
  if (value === undefined) delete out[key];
  else out[key] = value;
}

function checkIngredient(raw: unknown): RecipeIngredient | null {
  if (!isObj(raw)) return null;
  const written = str(raw.name)?.trim();
  if (!written) return null;
  // An amount written into the name ("pinch paprika") goes to the amount, so the name is the
  // food the matcher and the shopping list read.
  const { name, amount } = splitAmount(written);
  const out = { ...raw, name, use: oneOf(raw.use, ['all', 'half', 'some'] as const) ?? 'some' } as RecipeIngredient;
  put(out, 'optional', typeof raw.optional === 'boolean' ? raw.optional : undefined);
  put(out, 'amount', str(raw.amount)?.trim() || amount || str(raw.amount));
  put(out, 'product', str(raw.product));
  put(out, 'aisle', str(raw.aisle) as RecipeIngredient['aisle']);
  put(out, 'brand', str(raw.brand));
  put(out, 'contains', Array.isArray(raw.contains) ? strList(raw.contains) : undefined);
  return out;
}

function checkDrink(raw: unknown): DrinkInfo | undefined {
  if (!isObj(raw)) return undefined;
  const out = {
    ...raw,
    zeroProof: raw.zeroProof === true,
    method: oneOf(raw.method, ['shake', 'stir', 'build', 'blend', 'hot'] as const) ?? 'build',
  } as DrinkInfo;
  put(out, 'glass', oneOf(raw.glass, ['short', 'tall', 'coupe', 'stemmed', 'flute', 'mug', 'copper-mug'] as const));
  put(out, 'garnish', str(raw.garnish));
  put(out, 'zeroProofVersion', str(raw.zeroProofVersion));
  return out;
}

/** The bank's baby-friendly review: a yes or no, and tips that are text. */
function checkBaby(raw: unknown): Recipe['baby'] {
  if (!isObj(raw) || typeof raw.ok !== 'boolean') return undefined;
  const out = { ...raw, ok: raw.ok } as NonNullable<Recipe['baby']>;
  put(out, 'tips', Array.isArray(raw.tips) ? strList(raw.tips) : undefined);
  put(out, 'tipsEs', Array.isArray(raw.tipsEs) ? strList(raw.tipsEs) : undefined);
  return out;
}

function checkVideo(raw: unknown): Recipe['video'] {
  if (!isObj(raw)) return undefined;
  const platform = oneOf(raw.platform, ['youtube', 'instagram'] as const);
  const url = platform ? videoLink(platform, raw.url) : undefined;
  if (!platform || !url) return undefined;
  const out = { ...raw, platform, url, recipeFrom: oneOf(raw.recipeFrom, ['caption', 'site', 'ai', 'inspired'] as const) ?? 'caption' } as NonNullable<Recipe['video']>;
  put(out, 'creator', str(raw.creator));
  put(out, 'thumbnail', webLink(raw.thumbnail));
  return out;
}

/**
 * A recipe the app can use safely, or null if it isn't one (no id, title or
 * ingredient list). Fields of the wrong kind are fixed or dropped; a recipe that's
 * already right comes back unchanged.
 */
export function checkRecipe(raw: unknown): Recipe | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id);
  const title = str(raw.title);
  if (!id || !id.trim() || !title || !title.trim() || !Array.isArray(raw.ingredients)) return null;
  const out = {
    ...raw,
    id,
    title,
    minutes: num(raw.minutes) !== undefined && (raw.minutes as number) >= 0 ? (raw.minutes as number) : 0,
    kind: oneOf(raw.kind, ['assembly', 'recipe'] as const) ?? 'recipe',
    tags: strList(raw.tags),
    ingredients: raw.ingredients.map(checkIngredient).filter((i): i is RecipeIngredient => i !== null),
    steps: strList(raw.steps),
  } as Recipe;
  put(out, 'source', oneOf(raw.source, ['builtin', 'ai', 'user', 'bank'] as const) ?? (raw.source === undefined ? undefined : 'user'));
  for (const key of ['cuisine', 'why', 'mainProtein', 'variantOf', 'notes'] as const) put(out, key, str(raw[key]));
  put(out, 'sourceUrl', webLink(raw.sourceUrl));
  put(out, 'servings', num(raw.servings) !== undefined && (raw.servings as number) > 0 ? (raw.servings as number) : undefined);
  put(out, 'activeMinutes', num(raw.activeMinutes) !== undefined && (raw.activeMinutes as number) >= 0 ? (raw.activeMinutes as number) : undefined);
  put(out, 'variant', oneOf(raw.variant, ['quick', 'high-protein'] as const));
  put(out, 'store', oneOf(raw.store, ['trader-joes', 'costco', 'aldi', 'target', 'walmart', 'sprouts'] as const));
  const n = isObj(raw.nutrition) ? raw.nutrition : undefined;
  put(
    out,
    'nutrition',
    n && [n.kcal, n.protein, n.carbs, n.fat].every((x) => num(x) !== undefined) ? (n as unknown as Recipe['nutrition']) : undefined,
  );
  const c = isObj(raw.copycat) ? raw.copycat : undefined;
  put(
    out,
    'copycat',
    c && str(c.restaurant) !== undefined && str(c.dish) !== undefined && num(c.savingsPerServing) !== undefined
      ? (c as unknown as Recipe['copycat'])
      : undefined,
  );
  put(
    out,
    'addOns',
    Array.isArray(raw.addOns)
      ? raw.addOns
          .filter((a): a is Obj => isObj(a) && typeof a.name === 'string' && typeof a.note === 'string')
          .map((a) => {
            const addOn = { ...a } as { name: string; note: string; product?: string };
            put(addOn, 'product', str(a.product));
            return addOn;
          })
      : undefined,
  );
  put(out, 'video', checkVideo(raw.video));
  put(out, 'drink', raw.drink === undefined ? undefined : checkDrink(raw.drink));
  put(out, 'baby', checkBaby(raw.baby));
  return out;
}
