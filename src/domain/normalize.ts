// Ingredient name normalization so "Onions", "onion", and "red onion" can match.
// Spanish names ("cebollas", "pechuga de pollo") keep their Spanish for display and
// match through their English meaning (spanishFood.ts).
//
// The matcher compares every ingredient of every recipe with your food, so these run
// many thousands of times per screen on the same few thousand names: each name is
// worked out once and remembered (see memo.ts). Everything here depends only on the
// name, never on the app language, so remembering by name is safe.

import { memoByString } from './memo';
import { englishFood, spanishName } from './spanishFood';

const IRREGULAR: Record<string, string> = {
  tomatoes: 'tomato',
  potatoes: 'potato',
  leaves: 'leaf',
  loaves: 'loaf',
  knives: 'knife',
  berries: 'berry',
  cherries: 'cherry',
  anchovies: 'anchovy',
  chilies: 'chili',
  chillies: 'chili',
  eggs: 'egg',
  radishes: 'radish',
  peaches: 'peach',
  sandwiches: 'sandwich',
};

/** Words that never get singularized (mass nouns or words ending in "s"). */
const KEEP = new Set([
  'hummus',
  'couscous',
  'asparagus',
  'swiss',
  'molasses',
  'grits',
  'brussels',
  'greens',
  'citrus',
  'hibiscus',
]);

export function singularize(word: string): string {
  const w = word.toLowerCase();
  if (KEEP.has(w)) return w;
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

export function normalizeName(raw: string): string {
  return normalized(raw);
}

const normalized = memoByString((raw: string): string => {
  // Spanish food: its Spanish name, singular, as the user would write it ("Limones" → "limón").
  const es = spanishName(raw);
  if (es) return es;
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  const words = cleaned.split(' ');
  words[words.length - 1] = singularize(words[words.length - 1]);
  return words.join(' ');
});

/** Descriptors stripped when matching, so "red onion" satisfies "onion". */
const DESCRIPTORS = new Set([
  'red',
  'white',
  'yellow',
  'fresh',
  'large',
  'small',
  'baby',
  'sliced',
  'shredded',
  'chopped',
  'boneless',
  'skinless',
  'organic',
  'whole',
  'low-fat',
  'sharp',
  'mild',
  'deli',
  'leftover',
]);

export function coreName(name: string): string {
  return coreOf(name).name;
}

/** A name's core, split into words once for ingredientMatches. Shared: never change one. */
interface Core {
  /** coreName(): normalized, descriptors dropped. */
  name: string;
  words: readonly string[];
  last: string;
  compound: boolean;
  /** Ends in a prepared-food word ("chicken gyoza potsticker"). */
  prepared: boolean;
}

const coreOf = memoByString((raw: string): Core => {
  // Spanish names match as the English food they mean ("pimientos rojos" → "bell pepper").
  const full = normalizeName(englishFood(raw) || raw);
  const name =
    full
      .split(' ')
      .filter((w) => !DESCRIPTORS.has(w))
      .join(' ') || full;
  const words = name.split(' ');
  const last = words[words.length - 1];
  return { name, words, last, compound: COMPOUNDS.has(name), prepared: PREPARED_HEADS.has(last) };
});

/** True when `a` ends with all of `b` as whole words: "green bell pepper" and "bell pepper". */
function endsWithWords(a: string, b: string): boolean {
  return a.length > b.length && a.charCodeAt(a.length - b.length - 1) === 32 && a.endsWith(b);
}

/**
 * Multi-word ingredients that are a different food from their last word.
 * "peanut butter" is not butter; "garlic powder" is not fresh garlic.
 */
const COMPOUNDS = new Set([
  'green onion',
  'green bean',
  'green pepper',
  'bell pepper',
  'sweet potato',
  'peanut butter',
  'almond butter',
  'garlic powder',
  'onion powder',
  'chili powder',
  'sour cream',
  'ice cream',
  'cream cheese',
  'coconut milk',
  'almond milk',
  'oat milk',
  'soy sauce',
  'hot sauce',
  'fish sauce',
  'chicken broth',
  'chicken stock',
  'beef broth',
  'pepper flake', // "red" is stripped as a descriptor
  // Lighter swaps are different foods from the generic word, so "rice" never counts as cauliflower rice.
  'cauliflower rice',
  'whole-wheat pasta',
  'whole-grain bread',
  'low-carb tortilla',
  'turkey bacon',
  'chicken sausage',
  'ground turkey',
  'rice vinegar',
  'tomato paste',
  'tomato sauce',
  // Store-meal products that are a dish, not the plain ingredient.
  'orange chicken',
  'fried rice',
]);

/**
 * Prepared foods named after what's inside them. "Chicken gyoza potstickers" are
 * potstickers, so they don't stand in for the chicken in another recipe.
 */
const PREPARED_HEADS = new Set(['potsticker', 'dumpling', 'mandu', 'gyoza', 'burrito', 'pizza', 'nugget', 'soup', 'kit', 'tortellini', 'ravioli', 'meatball']);

/**
 * True when an inventory item can stand in for a recipe ingredient.
 * Matches on the core name, or when one name's last word is the other's head noun
 * ("cheddar cheese" covers "cheese", "chicken thigh" covers "chicken").
 */
export function ingredientMatches(inventoryName: string, recipeName: string): boolean {
  const a = coreOf(inventoryName);
  const b = coreOf(recipeName);
  if (a.name === b.name) return true;
  if (a.compound || b.compound) {
    // Only "green bell pepper" → "bell pepper" style suffix matches are allowed.
    return b.compound && endsWithWords(a.name, b.name);
  }
  const aw = a.words;
  const bw = b.words;
  // "chicken thigh" vs "chicken": the recipe asks for the broader thing.
  if (bw.length === 1 && aw.includes(bw[0]) && (!a.prepared || a.last === bw[0])) return true;
  // "green bell pepper" vs "bell pepper"; "aged cheddar cheese" vs "cheddar cheese".
  if (bw.length > 1 && endsWithWords(a.name, b.name)) return true;
  // Generic covers specific: fridge "rice" works for "long-grain rice", "cheese" for "goat cheese".
  if (aw.length === 1 && bw.length > 1 && b.last === aw[0]) return true;
  return false;
}
