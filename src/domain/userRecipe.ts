// Recipes and ideas you add yourself: "Avocado toast with pickled onions" with
// three ingredients you remember, or a full recipe with steps. Only the name is required.
// A store meal of your own ("Mandarin Orange Chicken + Vegetable Fried Rice" from
// Trader Joe's) also lists what you buy at the store, as it reads on the shelf.

import type { Recipe, RecipeIngredient, StoreId } from './types';
import { parseIngredientLine } from './ingredientLine';
import { ingredientMatches } from './normalize';
import { slug } from './recipeImport';
import { waitAhead, waitPhrase } from './waitTime';

export interface RecipeDraft {
  title: string;
  /** One ingredient per line (or comma-separated), with or without amounts: "2 slices sourdough". */
  ingredients: string;
  /** One step per line. Leading "1." numbering is removed. */
  steps: string;
  /** Where you had it, or anything else to remember. */
  notes: string;
  minutes: string;
  servings: string;
  /** A store meal: the store it's from. Then `products` lists what you buy there. */
  store?: StoreId;
  /** Store meals: one product per line, as it reads on the shelf ("1 bag Mandarin Orange Chicken"). */
  products: string;
}

export const EMPTY_DRAFT: RecipeDraft = { title: '', ingredients: '', steps: '', notes: '', minutes: '', servings: '', products: '' };

const UNICODE_FRACTIONS = '½⅓⅔¼¾⅛';
/** Leading amount on a line: "2", "1 1/2 cups", "½ cup", "3 slices of". */
const AMOUNT = new RegExp(
  `^((\\d+\\s+)?\\d+/\\d+|\\d+(\\.\\d+)?|[${UNICODE_FRACTIONS}]|\\d+\\s*[${UNICODE_FRACTIONS}])(\\s*(-|to)\\s*\\d+)?` +
    '(\\s*(cups?|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|ounces?|oz|pounds?|lbs?|grams?|g|kg|ml|pinch(es)?|dash(es)?|handfuls?|' +
    'splash(es)?|cans?|jars?|bags?|box(es)?|packages?|packs?|tubs?|bottles?|cartons?|containers?|pouch(es)?|' +
    'slices?|cloves?|sticks?|pieces?|bunch(es)?|heads?|small|medium|large)\\b\\.?)?',
  'i',
);

/** Foods with "and" in their name: one food, not two. */
const AND_FOODS =
  /\b(?:half and half|mac(?:aroni)? and cheese|sweet and sour|salt and vinegar|cookies and cream|pork and beans|bread and butter)\b/gi;

/** Split an ingredients box into lines: one per line, or comma-separated when it's all on one line. */
function ingredientLines(text: string): string[] {
  const lines = text
    .split(/\n/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
  // "bread, avocado, pickled onion" typed on one line means three ingredients;
  // "milk, half and half and eggs" means three too.
  if (lines.length === 1 && lines[0].includes(',')) {
    return lines[0]
      .replace(AND_FOODS, (food) => food.replace(/\s+and\s+/i, ' & '))
      .split(/,|\band\b/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  return lines;
}

export function parseUserIngredients(text: string): RecipeIngredient[] {
  const out: RecipeIngredient[] = [];
  for (const line of ingredientLines(text)) {
    const ing = parseIngredientLine(line);
    if (!ing || out.some((o) => o.name === ing.name)) continue;
    const amount = line.match(AMOUNT)?.[0].trim();
    out.push(amount ? { ...ing, amount } : ing);
  }
  return out;
}

/** A product box: one per line, or comma-separated on one line. Never split at "and": "Chicken and Broccoli Stir Fry" is one product. */
function productLines(text: string): string[] {
  const lines = text
    .split(/\n/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, '').trim())
    .filter(Boolean);
  if (lines.length === 1 && lines[0].includes(',')) return lines[0].split(',').map((l) => l.trim()).filter(Boolean);
  return lines;
}

const plainText = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();

/**
 * The product without the store's own name or brand in front ("Trader Joe's Mandarin Orange
 * Chicken" → "Mandarin Orange Chicken"), the way My Food names it once you've bought it.
 */
function withoutStoreBrand(product: string, brands: string[]): string {
  const plain = plainText(product);
  const brand = [...brands]
    .sort((a, b) => b.length - a.length)
    .find((b) => new RegExp(`^${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:'s)?\\s`).test(plain));
  if (!brand) return product;
  const rest = plain.slice(brand.length).replace(/^'s/, '').trim();
  return rest || product;
}

/**
 * What a store meal needs from the store, as you typed it: "1 bag Trader Joe's Mandarin
 * Orange Chicken" → product "Trader Joe's Mandarin Orange Chicken", amount "1 bag", and the
 * name the matcher compares with your food, "mandarin orange chicken". `storeBrands` are the
 * store's name and its own brands, lowercase (data/storeMeals STORES).
 */
export function parseStoreProducts(text: string, storeBrands: string[] = []): RecipeIngredient[] {
  const out: RecipeIngredient[] = [];
  for (const line of productLines(text)) {
    const amountText = line.match(AMOUNT)?.[0];
    const amount = amountText?.trim();
    const product = line
      .slice(amountText?.length ?? 0)
      .replace(/^\s*of\s+/i, '')
      .replace(/\(\s*optional\s*\)/gi, ' ')
      .replace(/,?\s*optional\s*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!product) continue;
    const parsed = parseIngredientLine(`${amount ?? ''} ${withoutStoreBrand(product, storeBrands)}`);
    if (!parsed || out.some((o) => o.name === parsed.name)) continue;
    const optional = parsed.optional || /\boptional\b/i.test(line);
    out.push({
      name: parsed.name,
      use: parsed.use,
      product,
      ...(amount ? { amount } : {}),
      ...(optional ? { optional: true } : {}),
    });
  }
  return out;
}

export function parseSteps(text: string): string[] {
  return text
    .split(/\n/)
    .map((l) => l.replace(/^\s*(\d+[.)]|step\s*\d+[:.]?|[-•*])\s*/i, '').trim())
    .filter(Boolean);
}

const positive = (s: string, max: number): number | undefined => {
  const n = Math.round(Number(s.trim()));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : undefined;
};

/**
 * Build a recipe from the form. Keeps `existing`'s id (and its other details) when editing.
 * Unknown time is stored as 0 and shown as nothing rather than a made-up number.
 * A store meal's products come first, marked with what to look for on the shelf;
 * `storeBrands` are that store's names for its own products (see parseStoreProducts).
 */
export function buildUserRecipe(d: RecipeDraft, existing?: Recipe, now: Date = new Date(), storeBrands: string[] = []): Recipe {
  const title = d.title.trim().replace(/\s+/g, ' ');
  const steps = parseSteps(d.steps);
  // Ingredients left as they were keep their details (how much of each gets used).
  const was = existing ? draftFrom(existing) : undefined;
  const unchanged =
    !!was && d.ingredients.trim() === was.ingredients.trim() && d.products.trim() === was.products.trim() && d.store === was.store;
  const ingredients =
    unchanged && existing
      ? existing.ingredients
      : withoutRepeats([...(d.store ? parseStoreProducts(d.products, storeBrands) : []), ...parseUserIngredients(d.ingredients)]);
  // The bank's baby-friendly review was of the dish as written: change what's in it or
  // how it's made and only the app's own rules decide (domain/baby.ts).
  const sameDish = unchanged && !!existing && parseSteps(d.steps).join('\n') === existing.steps.join('\n');
  const notes = d.notes.trim();
  const recipe: Recipe = {
    ...existing,
    id: existing?.id || `user-${slug(title) || 'recipe'}-${now.getTime().toString(36)}`,
    title,
    minutes: positive(d.minutes, 24 * 60) ?? 0,
    // A recipe with real steps; otherwise a quick idea you put together.
    kind: steps.length >= 2 ? 'recipe' : 'assembly',
    tags: existing?.tags ?? [],
    ingredients,
    steps,
    servings: positive(d.servings, 50) ?? existing?.servings ?? 2,
    source: existing?.source ?? 'user',
    notes: notes || undefined,
    baby: sameDish ? existing?.baby : undefined,
    store: d.store,
  };
  if (!recipe.store) delete recipe.store;
  return recipe;
}

/** The first of each ingredient: a product you listed and the same food typed again below it are one. */
function withoutRepeats(ings: RecipeIngredient[]): RecipeIngredient[] {
  return ings.filter((ing, i) => ings.findIndex((o) => o.name === ing.name) === i);
}

const ingredientText = (i: RecipeIngredient, label: string) => (i.amount ? `${i.amount} ${label}` : label) + (i.optional ? ' (optional)' : '');

/** The form, filled in from a recipe you're editing. A store meal's products go in their own box. */
export function draftFrom(r: Recipe): RecipeDraft {
  const fromStore = (i: RecipeIngredient) => !!r.store && !!i.product;
  return {
    title: r.title,
    ingredients: r.ingredients
      .filter((i) => !fromStore(i))
      .map((i) => ingredientText(i, i.name))
      .join('\n'),
    steps: r.steps.join('\n'),
    notes: r.notes ?? '',
    minutes: r.minutes > 0 ? String(r.minutes) : '',
    servings: r.servings ? String(r.servings) : '',
    ...(r.store ? { store: r.store } : {}),
    products: r.ingredients
      .filter(fromStore)
      .map((i) => ingredientText(i, i.product!))
      .join('\n'),
  };
}

/**
 * The form with a recipe the AI wrote: its ingredients, steps and time, and what you typed
 * yourself (the name, note, store and products). A store meal's products aren't listed
 * again among the other ingredients.
 */
export function withAiRecipe(d: RecipeDraft, ai: Recipe, storeBrands: string[] = []): RecipeDraft {
  const products = d.store ? parseStoreProducts(d.products, storeBrands) : [];
  const isProduct = (name: string) => products.some((p) => ingredientMatches(p.name, name) || ingredientMatches(name, p.name));
  const rest = draftFrom({ ...ai, store: undefined, ingredients: ai.ingredients.filter((i) => !isProduct(i.name)) });
  return { ...rest, title: d.title, notes: d.notes, products: d.products, ...(d.store ? { store: d.store } : {}) };
}

/** An idea you saved without a recipe yet: no steps. */
export function isIdea(r: Recipe): boolean {
  return r.steps.length === 0;
}

/**
 * "25 min", or nothing when the time isn't known. A long wait the minutes leave
 * out is added: "10 min + freeze 24 h", "10 min + chill overnight".
 */
export function minutesLabel(r: Pick<Recipe, 'minutes'> & { steps?: string[] }): string {
  const time = r.minutes > 0 ? `${r.minutes} min` : '';
  const w = r.steps ? waitAhead({ minutes: r.minutes, steps: r.steps }) : null;
  if (!w) return time;
  return time ? `${time} + ${waitPhrase(w)}` : waitPhrase(w);
}
