// "What kind of recipe are you in the mood for?" Types you can pick on Tonight
// and Week plan. Built-in tags are uneven, so each type also looks at the
// title and ingredients.

import type { Recipe } from './types';

export type RecipeTypeId =
  | 'breakfast'
  | 'lunch'
  | 'dinner'
  | 'high-protein'
  | 'vegetarian'
  | 'healthy'
  | 'comfort'
  | 'soup'
  | 'salad'
  | 'pasta'
  | 'bowl'
  | 'handheld'
  | 'seafood';

/**
 * meal and dish: picking several means "any of these" (soup OR salad).
 * diet: picking several means "all of these" (high protein AND vegetarian).
 */
type Group = 'meal' | 'diet' | 'dish';

const MEAT = /\b(chicken|beef|steak|turkey|pork|ham|bacon|sausage|chorizo|pepperoni|salami|prosciutto|lamb|meatball|ground meat|hot dog)\b/;
const FISH = /\b(shrimp|prawn|salmon|tuna|fish|cod|tilapia|halibut|crab|lobster|scallop|clam|mussel|anchov|sardine)\w*/;
const PROTEIN = new RegExp(
  `${MEAT.source}|${FISH.source}|\\b(tofu|tempeh|seitan|lentil|edamame|greek yogurt|skyr|cottage cheese|protein)\\b`,
);

/** Protein per serving that counts as high protein, when a recipe has real nutrition. */
export const HIGH_PROTEIN_GRAMS = 30;

const text = (r: Recipe) => `${r.title} ${r.tags.join(' ')}`.toLowerCase();
const ings = (r: Recipe) => r.ingredients.filter((i) => !i.optional).map((i) => i.name.toLowerCase());
const has = (r: Recipe, ...tags: string[]) => r.tags.some((t) => tags.includes(t.toLowerCase()));

function isBreakfast(r: Recipe): boolean {
  return (
    has(r, 'breakfast', 'brunch') ||
    /\b(breakfast|pancake|waffle|oatmeal|overnight oats|granola|parfait|smoothie|omelet|omelette|frittata|scramble|french toast|egg on toast|egg sandwich|breakfast burrito)\b/.test(
      text(r),
    )
  );
}

export const RECIPE_TYPES: { id: RecipeTypeId; label: string; group: Group; test: (r: Recipe) => boolean }[] = [
  { id: 'breakfast', label: 'Breakfast', group: 'meal', test: isBreakfast },
  {
    id: 'lunch',
    label: 'Lunch',
    group: 'meal',
    test: (r) => has(r, 'lunch', 'sandwich', 'wrap', 'salad', 'bowl') || (r.kind === 'assembly' && !isBreakfast(r)),
  },
  {
    id: 'dinner',
    label: 'Dinner',
    group: 'meal',
    test: (r) =>
      !isBreakfast(r) &&
      (r.kind === 'recipe' || has(r, 'dinner', 'pasta', 'soup', 'stir-fry', 'sheet-pan', 'tacos', 'seafood', 'comfort', 'bowl')),
  },
  {
    id: 'high-protein',
    label: 'High protein',
    group: 'diet',
    // Real nutrition (bank recipes) settles it; otherwise go by tags and ingredients.
    test: (r) =>
      r.nutrition ? r.nutrition.protein >= HIGH_PROTEIN_GRAMS : has(r, 'high-protein', 'protein') || ings(r).some((n) => PROTEIN.test(n)),
  },
  {
    id: 'vegetarian',
    label: 'Vegetarian',
    group: 'diet',
    test: (r) => has(r, 'vegetarian', 'vegan') || !ings(r).some((n) => MEAT.test(n) || FISH.test(n)),
  },
  {
    id: 'healthy',
    label: 'Light & healthy',
    group: 'diet',
    test: (r) => has(r, 'healthy', 'light', 'salad', 'side') || /\bsalad\b/.test(text(r)),
  },
  { id: 'comfort', label: 'Comfort food', group: 'diet', test: (r) => has(r, 'comfort') },
  { id: 'soup', label: 'Soup & stew', group: 'dish', test: (r) => has(r, 'soup', 'stew') || /\b(soup|stew|chili|chowder|bisque|ramen|pho)\b/.test(text(r)) },
  { id: 'salad', label: 'Salad', group: 'dish', test: (r) => has(r, 'salad') || /\bsalad\b/.test(text(r)) },
  {
    id: 'pasta',
    label: 'Pasta & noodles',
    group: 'dish',
    test: (r) => has(r, 'pasta', 'noodles') || /\b(pasta|spaghetti|penne|mac|macaroni|noodle|lasagna|ramen|linguine|fettuccine|orzo)\w*/.test(`${text(r)} ${ings(r).join(' ')}`),
  },
  { id: 'bowl', label: 'Bowl', group: 'dish', test: (r) => has(r, 'bowl', 'stir-fry') || /\b(bowl|stir[- ]fry|fried rice)\b/.test(text(r)) },
  {
    id: 'handheld',
    label: 'Sandwich, wrap & taco',
    group: 'dish',
    test: (r) => has(r, 'sandwich', 'wrap', 'tacos', 'burger') || /\b(sandwich|wrap|taco|burrito|quesadilla|burger|melt|pita|sub)\w*/.test(text(r)),
  },
  { id: 'seafood', label: 'Seafood', group: 'dish', test: (r) => has(r, 'seafood') || ings(r).some((n) => FISH.test(n)) },
];

const BY_ID = new Map(RECIPE_TYPES.map((t) => [t.id, t]));

export function recipeTypeLabel(id: RecipeTypeId): string {
  return BY_ID.get(id)?.label ?? id;
}

/** Does the recipe fit the picked types? (any meal, all diets, any dish form) */
export function matchesTypes(recipe: Recipe, ids: RecipeTypeId[] | undefined): boolean {
  if (!ids?.length) return true;
  const picked = ids.map((id) => BY_ID.get(id)).filter((t): t is (typeof RECIPE_TYPES)[number] => !!t);
  const meal = picked.filter((t) => t.group === 'meal');
  const dish = picked.filter((t) => t.group === 'dish');
  const diet = picked.filter((t) => t.group === 'diet');
  if (meal.length && !meal.some((t) => t.test(recipe))) return false;
  if (dish.length && !dish.some((t) => t.test(recipe))) return false;
  return diet.every((t) => t.test(recipe));
}

/** For the AI: what the picked types mean, in words. */
export function describeTypes(ids: RecipeTypeId[] | undefined): string | undefined {
  if (!ids?.length) return undefined;
  const words = (g: Group) => RECIPE_TYPES.filter((t) => t.group === g && ids.includes(t.id)).map((t) => t.label.toLowerCase());
  const parts: string[] = [];
  const meal = words('meal');
  const diet = words('diet');
  const dish = words('dish');
  if (meal.length) parts.push(`a ${meal.join(' or ')} recipe`);
  if (dish.length) parts.push(`a ${dish.join(' or ')}`);
  if (diet.length) parts.push(diet.join(' and '));
  return parts.join('; ');
}
