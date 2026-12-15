// "What kind of recipe are you in the mood for?" Types you can pick on Tonight
// and Week plan. Built-in tags are uneven, so each type also looks at the
// title and ingredients.

import type { Recipe } from './types';
import { t, type TKey } from '../i18n';
import { recipeMacros } from './nutrition';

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
  | 'seafood'
  | 'no-cook'
  | 'no-bake'
  | 'microwave';

/**
 * meal, dish and method: picking several means "any of these" (soup OR salad).
 * diet: picking several means "all of these" (high protein AND vegetarian).
 */
type Group = 'meal' | 'diet' | 'dish' | 'method';

/** Meat in an ingredient name. Shared with the recipe bank generator's vegetarian tag (scripts/recipe-bank/validate.ts). */
export const MEAT =
  /\b(chicken|beef|steak|turkey|pork|ham|bacon|sausage|chorizo|pepperoni|salami|prosciutto|lamb|meatball|ground meat|hot dog|pancetta|guanciale|lardons?|mortadella|soppressata|capicola|coppa|speck|bresaola|nduja|kielbasa|andouille|bratwurst|pastrami|brisket|spam|luncheon meat|lunch meat|deli meat|cold cuts|chicharrons?|chicharrones|pork rinds?|duck|veal|venison|bison|lard|suet|tallow|schmaltz)\b/;
/** Fish and shellfish in an ingredient name (not "oyster mushroom"). Shared with the generator's seafood tag. */
export const FISH =
  /\b(shrimp|prawn|salmon|tuna|fish|cod|tilapia|halibut|crab|lobster|scallop|clam|mussel|anchov|sardine|oyster(?! mushroom)|squid|calamari|octopus|crawfish|crayfish|langoustine|trout|mackerel|haddock|pollock|snapper|swordfish|mahi|catfish|herring|bonito|branzino|sea bass|flounder|lox|caviar)\w*/;

/** Protein a serving needs to count as high protein. */
export const HIGH_PROTEIN_GRAMS = 30;
/** Breakfast's bar: a lighter meal, so 25 g already counts. */
export const HIGH_PROTEIN_BREAKFAST_GRAMS = 25;

const text = (r: Recipe) => `${r.title} ${r.tags.join(' ')}`.toLowerCase();
const ings = (r: Recipe) => r.ingredients.filter((i) => !i.optional).map((i) => i.name.toLowerCase());
const has = (r: Recipe, ...tags: string[]) => r.tags.some((t) => tags.includes(t.toLowerCase()));

/**
 * Breakfast dishes: oatmeal, pancakes, omelets... A meal tag on the recipe settles it
 * ("dinner frittata" stays dinner); recipes without one go by their title.
 */
export function isBreakfast(r: Recipe): boolean {
  if (has(r, 'breakfast', 'brunch')) return true;
  if (has(r, 'lunch', 'dinner')) return false;
  return /\b(breakfast|pancake|waffle|oatmeal|overnight oats|granola|parfait|smoothie|omelet|omelette|frittata|scramble|french toast|egg on toast|egg sandwich|breakfast burrito)\b/.test(
    text(r),
  );
}

/** The protein a serving needs to count as high protein: 25 g at breakfast, 30 g otherwise. */
export function proteinBar(r: Recipe): number {
  return isBreakfast(r) ? HIGH_PROTEIN_BREAKFAST_GRAMS : HIGH_PROTEIN_GRAMS;
}

/**
 * High protein goes by the grams a serving gives: the recipe's own nutrition when it has
 * some, else the estimate from its ingredients (domain/nutrition). Tags and names don't
 * decide it, so the label and the number on the card always agree.
 */
export function isHighProtein(r: Recipe): boolean {
  return recipeMacros(r).protein >= proteinBar(r);
}

/** Sides, snacks and desserts: part of a meal or between meals, not the meal itself. */
export function isSide(r: Recipe): boolean {
  return has(r, 'side', 'snack', 'dessert');
}

const hasMealTag = (r: Recipe) => has(r, 'breakfast', 'brunch', 'lunch', 'dinner');

const isLunch = (r: Recipe) =>
  !isSide(r) &&
  (has(r, 'lunch', 'sandwich', 'wrap', 'salad', 'bowl', 'soup') ||
    (!isBreakfast(r) && (r.kind === 'assembly' || !hasMealTag(r))));

const isDinner = (r: Recipe) =>
  !isBreakfast(r) &&
  !isSide(r) &&
  (r.kind === 'recipe' || has(r, 'dinner', 'pasta', 'soup', 'stir-fry', 'sheet-pan', 'tacos', 'seafood', 'comfort', 'bowl'));

export type MealId = 'breakfast' | 'lunch' | 'dinner';
export const MEALS: MealId[] = ['breakfast', 'lunch', 'dinner'];

/** The meal for this time of day: breakfast before 11 am, lunch before 3 pm, then dinner. */
export function mealAt(when: Date = new Date()): MealId {
  const h = when.getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : 'dinner';
}

/** Does the recipe suit this meal? Breakfasts are for breakfast; your own untagged recipes also count for lunch and dinner. */
export function fitsMeal(r: Recipe, meal: MealId): boolean {
  return meal === 'breakfast' ? isBreakfast(r) : meal === 'lunch' ? isLunch(r) : isDinner(r);
}

// No-cook, no-bake and microwave: the recipe's own tags first ('no-cook', 'no-bake',
// 'microwave'), then the title ("No-Cook …", "No-Bake …", "Microwave …", "Mug …").
// Never the steps: lots of ordinary recipes "microwave to reheat" or warm the tortillas,
// and a step without a heat verb isn't proof enough that nothing gets cooked.
// "No-bake" and "no-cook" count anywhere in the title. "20-minute rajma with microwave
// rice" isn't a microwave meal, so "Microwave" and "Mug" only count at the start of the
// title (after "Easy", "5-minute" and the like), or as "mug cake", "in the microwave".
const title = (r: Recipe) => r.title.toLowerCase().replace(/[‐‑–]/g, '-');
const LEAD = String.raw`^(?:(?:easy|quick|simple|healthy|high-protein|\d+-minute|\d+ minute|single-serve|one-serving|5-ingredient)\s+)*`;
const startsWith = (r: Recipe, words: string) => new RegExp(`${LEAD}(?:${words})\\b`).test(title(r));

export function isNoCook(r: Recipe): boolean {
  return has(r, 'no-cook', 'no cook') || /\bno[- ]?cook\b/.test(title(r));
}

export function isNoBake(r: Recipe): boolean {
  return has(r, 'no-bake', 'no bake') || /\bno[- ]?bake\b/.test(title(r));
}

export function isMicrowaveMeal(r: Recipe): boolean {
  return (
    has(r, 'microwave') ||
    startsWith(r, 'microwave|microwaved|mug') ||
    // "Chocolate mug cake", "Scrambled eggs in the microwave".
    /\bmug (cake|brownie|cookie|omelet|omelette|muffin|bread|pizza|lasagna|mac|quiche|meal)s?\b|\bin (a|the) microwave\b/.test(title(r))
  );
}

export const RECIPE_TYPES: { id: RecipeTypeId; label: string; group: Group; test: (r: Recipe) => boolean }[] = [
  { id: 'breakfast', label: 'Breakfast', group: 'meal', test: isBreakfast },
  { id: 'lunch', label: 'Lunch', group: 'meal', test: isLunch },
  { id: 'dinner', label: 'Dinner', group: 'meal', test: isDinner },
  {
    id: 'high-protein',
    label: 'High protein',
    group: 'diet',
    test: isHighProtein,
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
  { id: 'no-cook', label: 'No-cook', group: 'method', test: isNoCook },
  { id: 'no-bake', label: 'No-bake', group: 'method', test: isNoBake },
  { id: 'microwave', label: 'Microwave', group: 'method', test: isMicrowaveMeal },
];

const BY_ID = new Map(RECIPE_TYPES.map((t) => [t.id, t]));

/** The type's name in the app's language ("High protein" / "Alto en proteína"). `label` stays English for the AI. */
export function recipeTypeLabel(id: RecipeTypeId): string {
  const key = `tonight.recipeTypes.${id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}` as TKey;
  const label = t(key);
  return label === key ? (BY_ID.get(id)?.label ?? id) : label;
}

/** Does the recipe fit the picked types? (any meal, all diets, any dish form, any method) */
export function matchesTypes(recipe: Recipe, ids: RecipeTypeId[] | undefined): boolean {
  if (!ids?.length) return true;
  return matchesTypesWith(ids, (id) => BY_ID.get(id)!.test(recipe));
}

/** matchesTypes with the per-type test supplied (domain/recipeFacts caches it). */
export function matchesTypesWith(ids: RecipeTypeId[], passes: (id: RecipeTypeId) => boolean): boolean {
  const picked = ids.map((id) => BY_ID.get(id)).filter((t): t is (typeof RECIPE_TYPES)[number] => !!t);
  const meal = picked.filter((t) => t.group === 'meal');
  const dish = picked.filter((t) => t.group === 'dish');
  const diet = picked.filter((t) => t.group === 'diet');
  const method = picked.filter((t) => t.group === 'method');
  if (meal.length && !meal.some((t) => passes(t.id))) return false;
  if (dish.length && !dish.some((t) => passes(t.id))) return false;
  if (method.length && !method.some((t) => passes(t.id))) return false;
  return diet.every((t) => passes(t.id));
}

/** For the AI: what the picked types mean, in words. */
export function describeTypes(ids: RecipeTypeId[] | undefined): string | undefined {
  if (!ids?.length) return undefined;
  const words = (g: Group) => RECIPE_TYPES.filter((t) => t.group === g && ids.includes(t.id)).map((t) => t.label.toLowerCase());
  const parts: string[] = [];
  const meal = words('meal');
  const diet = words('diet');
  const dish = words('dish');
  const method = words('method');
  if (meal.length) parts.push(`a ${meal.join(' or ')} recipe`);
  if (dish.length) parts.push(`a ${dish.join(' or ')}`);
  if (method.length) parts.push(method.join(' or '));
  if (diet.length) parts.push(diet.join(' and '));
  return parts.join('; ');
}
