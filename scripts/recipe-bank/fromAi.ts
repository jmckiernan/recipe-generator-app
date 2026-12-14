// Turn recipes the app's AI wrote for people (saved as `ai-request` drafts by
// server/bank.ts) into planned dishes. The normal batch then rewrites each one
// as a full bank recipe with checked nutrition and quick / high-protein versions,
// and `load` swaps the rough AI draft for it.

import type { Meal, PlannedDish, Protein } from './schema';

export interface AiDraft {
  id: string;
  recipe: {
    title?: unknown;
    minutes?: unknown;
    cuisine?: unknown;
    tags?: unknown;
    ingredients?: unknown;
  };
}

/** In order: the first family a main ingredient belongs to wins. */
const FAMILIES: [Protein, RegExp][] = [
  ['chicken', /\bchicken\b/],
  ['turkey', /\bturkey\b/],
  ['beef', /\b(beef|steak|brisket|short rib)\b/],
  ['pork', /\b(pork|bacon|ham|sausage|chorizo|prosciutto|pancetta)\b/],
  ['seafood', /\b(shrimp|prawn|salmon|tuna|fish|cod|tilapia|halibut|crab|lobster|scallop|clam|mussel|anchov\w*|sardine)\b/],
  ['tofu', /\b(tofu|tempeh|seitan)\b/],
  ['egg', /\beggs?\b/],
  ['legume', /\b(beans?|lentils?|chickpeas?|edamame|black-eyed peas?)\b/],
  ['dairy', /\b(cheese|paneer|halloumi|ricotta|cottage cheese|greek yogurt|yogurt)\b/],
];

export function guessProtein(ingredients: { name: string; optional?: boolean }[]): Protein {
  const names = ingredients.filter((i) => !i.optional).map((i) => i.name.toLowerCase());
  for (const name of names) for (const [family, re] of FAMILIES) if (re.test(name)) return family;
  return 'vegetable';
}

export function guessMeal(tags: string[]): Meal {
  const t = new Set(tags.map((x) => x.toLowerCase()));
  if (t.has('dessert') || t.has('desserts') || t.has('baking')) return 'dessert';
  if (t.has('breakfast') || t.has('brunch')) return 'breakfast';
  if (t.has('side')) return 'side';
  if (t.has('lunch')) return 'lunch';
  return 'dinner';
}

/** A planned dish for one AI draft, or null if the draft is too broken to use. */
export function dishFromAiDraft(d: AiDraft): (PlannedDish & { fromDraft: string }) | null {
  const r = d.recipe;
  const title = typeof r.title === 'string' ? r.title.trim() : '';
  const minutes = typeof r.minutes === 'number' ? Math.round(r.minutes) : NaN;
  if (!title || !(minutes > 0)) return null;
  const tags = Array.isArray(r.tags) ? r.tags.filter((t): t is string => typeof t === 'string') : [];
  const ingredients = Array.isArray(r.ingredients)
    ? r.ingredients.filter((i): i is { name: string; optional?: boolean } => !!i && typeof i.name === 'string')
    : [];
  const cuisine = typeof r.cuisine === 'string' && r.cuisine.trim() ? r.cuisine.trim().toLowerCase() : 'american';
  const key = ingredients.filter((i) => !i.optional).slice(0, 5).map((i) => i.name.toLowerCase());
  const meal = guessMeal(tags);
  return {
    title,
    meal,
    protein: meal === 'dessert' ? 'sweet' : guessProtein(ingredients),
    cuisine,
    minutes,
    idea: `A dish people asked the app's AI for. Key ingredients: ${key.join(', ') || 'see title'}.`,
    fromDraft: d.id,
  };
}
