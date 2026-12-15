// Leftover remix: turn leftovers into a new dish instead of eating the same
// thing again. Leftover roast chicken → chicken fried rice or quesadillas;
// leftover chili → chili mac or loaded baked potatoes. Bakes too: leftover cake →
// trifle or cake truffles, cookies → ice cream sandwiches, day-old bread, banana
// bread or cinnamon rolls → bread pudding or French toast, plain rice → rice pudding.
//
// Leftovers are My Food items in the "leftovers" category, named
// "leftover <dish>" (see repo.addLeftovers). They link to their recipe by that
// title only, so we look the recipe up by name. Pure and offline, like matcher.ts.

import type { InventoryItem, Profile, Rating, Recipe } from './types';
import { coreName, ingredientMatches, normalizeName } from './normalize';
import { changesForCooking, findItemFor, fromAmount, totalAmount, type InventoryChange } from './inventory';
import { buildTaste, isAllergen, tasteScore, violatesAllergies } from './taste';
import { isStaple } from './matcher';
import { daysUntil } from './shelfLife';
import { isBread, isCake, isCookieOrBar, isDessert, isSweet } from './recipeTypes';

/** "leftover roast chicken" → "roast chicken". */
export function leftoverDish(item: Pick<InventoryItem, 'name'>): string {
  return item.name.replace(/^\s*leftovers?\s+(of\s+)?/i, '').trim();
}

const VERSION_SUFFIX = /\s*\((lighter|hearty|20-minute|quick|high-protein)\)\s*$/i;
const titleKey = (t: string) => normalizeName(t.replace(VERSION_SUFFIX, ''));

/** The recipe a leftover came from, found by its title. Undefined for leftovers you typed in yourself. */
export function sourceRecipeFor(item: Pick<InventoryItem, 'name'>, recipes: Recipe[]): Recipe | undefined {
  const key = titleKey(leftoverDish(item));
  if (!key) return undefined;
  const same = recipes.filter((r) => titleKey(r.title) === key);
  return same.find((r) => !r.variantOf) ?? same[0];
}

// ---------- What a leftover can stand in for ----------

/** Dishes that don't come apart into ingredients: a leftover soup isn't "cooked chicken". */
const NOT_REMIXABLE = /\b(soup|broth|salad|smoothie|sandwich|wrap|toast|cake|cookie|muffin|pie|yogurt|oatmeal|dessert|pudding)\b/;

// ---------- Sweet, plain or savory ----------
//
// A sweet leftover (cake, banana bread) only goes into something sweet, and a savory
// one (chicken fried rice, garlic bread) never goes into a dessert. Plain rice and
// plain bread go either way: rice pudding or fried rice, bread pudding or strata.

export type LeftoverFlavor = 'sweet' | 'plain' | 'savory';

/** Words that leave rice or bread plain ("leftover jasmine rice", "no-knead bread", "dinner rolls"). */
const PLAIN_WORDS = new Set(
  'plain white brown jasmine basmati long-grain short-grain steamed cooked boiled day-old stale crusty french italian sourdough whole wheat whole-wheat multigrain no-knead homemade artisan rustic country sandwich dinner soft fluffy easy classic simple basic milk hawaiian yeast overnight buttery thick-sliced sliced fresh'.split(' '),
);
const PLAIN_BASE = /^(rice|bread|loaf|roll|bun|baguette|brioche|challah|croissant|ciabatta|boule|sourdough|bagel)$/;

function isPlain(name: string): boolean {
  const words = name.split(' ');
  return PLAIN_BASE.test(words[words.length - 1]) && words.slice(0, -1).every((w) => PLAIN_WORDS.has(w));
}

/** A recipe-shaped stand-in for a leftover typed in by hand, so the dessert and bake tests can read its name. */
const named = (title: string): Recipe => ({ id: '', title, kind: 'recipe', minutes: 0, tags: [], ingredients: [], steps: [], source: 'user' });

/** Is the leftover sweet, plain or savory? The recipe it came from decides when we know it. */
export function leftoverFlavor(dish: string, recipe?: Recipe): LeftoverFlavor {
  const name = normalizeName(dish.replace(VERSION_SUFFIX, ''));
  if (isDessert(recipe ?? named(dish))) return 'sweet';
  return isPlain(name) ? 'plain' : 'savory';
}

/** Can a leftover of this flavor go into this recipe? */
export function flavorFits(flavor: LeftoverFlavor, recipe: Recipe): boolean {
  if (flavor === 'plain') return true;
  return isSweet(recipe) === (flavor === 'sweet');
}

// ---------- Bakes ----------

/** What leftover bread stands in for: "french bread", "day-old crusty bread", "thick-sliced brioche", "brioche loaf". */
const BREAD_STANDINS = ['bread', 'brioche', 'brioche loaf', 'challah'];
/** Breads that aren't interchangeable with a loaf: flatbreads, flavored breads, and gluten-free. */
const SPECIAL_BREAD = /\b(pita|naan|flat|garlic|corn|banana|zucchini|pumpkin|monkey|soda|rye|pumpernickel|gluten-free|sweet)\b/;
/** Sweet loaves people slice like cake: banana bread, lemon loaf, pound cake. */
const LOAF_CAKE = /\b(pound cake|loaf|(banana|zucchini|pumpkin|lemon|date|cranberry|apple|chocolate|gingerbread|cinnamon|raisin|carrot|orange|blueberry) bread)\b/;
/** Too soft, soaked or salty to cube or crumble into something new, or already a remix of bread or cake. */
const NOT_A_REMIX_BAKE =
  /\b(cheesecakes?|tres leches|ice cream cakes?|shortcakes?|pretzels?|lava cakes?|mug cakes?|puddings?|french toast|trifles?|parfaits?|truffles?|ice cream|sandwich(es)?|bread ?crumbs?|croutons?|stuffing|dressing)\b/;

/**
 * Stand-ins for a leftover bake, or undefined when it isn't one. Cake → cake (trifle,
 * cake truffles); cookies → cookie (ice cream sandwiches); brownies → both brownie and
 * cake; bread, rolls, croissants, muffins, cinnamon rolls and donuts → bread (bread
 * pudding, French toast, strata); banana bread and lemon loaf → bread and cake.
 */
function bakeStandIns(name: string, r: Recipe): string[] | undefined {
  if (NOT_A_REMIX_BAKE.test(name)) return [];
  if (/\b(brownies?|blondies?)\b/.test(name)) return ['brownie', 'cake'];
  const sweet = isDessert(r);
  if (sweet && LOAF_CAKE.test(name)) return ['cake', ...BREAD_STANDINS];
  if (isCake(r)) return ['cake'];
  if (isCookieOrBar(r)) return /\b(cookies?|biscotti|shortbread|snickerdoodles?|gingersnaps?)\b/.test(name) ? ['cookie'] : [];
  const plainBread = isPlain(name) && !/\brice$/.test(name);
  if (isBread(r) || plainBread || /\b(croissants?|donuts?|doughnuts?|baguettes?|ciabatta)\b/.test(name)) return BREAD_STANDINS;
  return undefined;
}

/** Proteins named in a dish or a recipe's ingredients → what the cooked leftover counts as. */
const PROTEINS: [RegExp, string[]][] = [
  [/\b(ground beef|taco meat|hamburger|beef mince)\b/, ['cooked ground beef']],
  [/\b(ground turkey)\b/, ['cooked ground turkey']],
  [/\b(chicken)\b/, ['cooked chicken', 'chicken']],
  [/\b(turkey)\b/, ['cooked turkey', 'turkey']],
  [/\b(steak|roast beef|pot roast|brisket|flank|sirloin)\b/, ['cooked steak', 'cooked beef', 'steak']],
  [/\b(pulled pork|carnitas|pork)\b/, ['cooked pork', 'pork']],
  [/\b(salmon)\b/, ['cooked salmon', 'salmon']],
  [/\b(shrimp)\b/, ['cooked shrimp', 'shrimp']],
];

/** Starches → the cooked version. */
const STARCHES: [RegExp, string[]][] = [
  [/\b(rice|risotto|pilaf)\b/, ['cooked rice']],
  [/\b(pasta|spaghetti|penne|macaroni|mac|rigatoni|fusilli|linguine|noodle|orzo)\b/, ['cooked pasta']],
  [/\b(sweet potato)\b/, ['cooked sweet potato']],
  [/\b(potato|potatoes|mash|mashed)\b/, ['cooked potato']],
  [/\b(quinoa)\b/, ['cooked quinoa']],
];

/**
 * Curated dish types. Every rule whose pattern matches the dish name applies.
 * "chili" also covers ground beef unless the name says another protein or it's vegetarian.
 */
const DISH_TYPES: { re: RegExp; standIns: string[]; unless?: RegExp }[] = [
  { re: /\bchil[ie]\b(?! (powder|flake|oil|crisp|sauce|garlic|lime))/, standIns: ['cooked chili', 'bean'] },
  {
    re: /\bchil[ie]\b(?! (powder|flake|oil|crisp|sauce|garlic|lime))/,
    standIns: ['cooked ground beef'],
    unless: /\b(chicken|turkey|pork|vegetarian|veggie|vegan|bean|lentil|tofu|shrimp)\b/,
  },
  { re: /\b(roast(ed)? (vegetable|veggie|veg)s?|roasted (broccoli|cauliflower|carrot|squash|zucchini|pepper)s?|ratatouille)\b/, standIns: ['roasted vegetable'] },
  { re: /\b(burrito bowl|rice and beans|rice & beans)\b/, standIns: ['cooked rice', 'bean'] },
  { re: /\b(dal|dhal|lentil)\b/, standIns: ['lentil'] },
  { re: /\b(refried beans|black beans|baked beans|beans)\b/, standIns: ['bean'] },
];

/** Ingredients of the source recipe that come back out of the leftover. */
const SKIP_INGREDIENT = /\b(broth|stock|sauce|vinegar|powder|flake|paste|bouillon|seasoning|wine)\b/;
const LEGUMES = /\b(bean|chickpea|lentil)\b/;

function fromIngredient(name: string): string[] {
  const n = coreName(name);
  if (SKIP_INGREDIENT.test(n) || /\bgreen bean\b/.test(n)) return [];
  for (const [re, out] of PROTEINS) if (re.test(n)) return out;
  for (const [re, out] of STARCHES) if (re.test(n)) return out;
  if (LEGUMES.test(n)) return [n];
  return [];
}

/**
 * The ingredient names a leftover can stand in for, e.g. leftover chili →
 * cooked chili, bean, cooked ground beef. Uses the source recipe's main protein
 * and key ingredients when we know the recipe, plus the dish-type map above.
 */
export function standInsFor(dish: string, recipe?: Recipe): string[] {
  const name = normalizeName(dish.replace(VERSION_SUFFIX, ''));
  if (!name) return [];
  // A bake is what it is: a loaf of bread or a cake doesn't come apart into flour and eggs.
  const bake = bakeStandIns(dish.replace(VERSION_SUFFIX, '').toLowerCase(), recipe ?? named(dish));
  if (bake) return bake;
  if (NOT_REMIXABLE.test(name)) return [];
  const out: string[] = [];
  const add = (xs: string[]) => {
    for (const x of xs) if (!out.includes(x)) out.push(x);
  };
  for (const t of DISH_TYPES) if (t.re.test(name) && !(t.unless && t.unless.test(name))) add(t.standIns);
  if (recipe) {
    if (recipe.mainProtein) add(fromIngredient(recipe.mainProtein));
    for (const ing of recipe.ingredients) if (!ing.optional) add(fromIngredient(ing.name));
  }
  // The dish name still counts when the recipe is unknown or has odd ingredient names.
  for (const [re, xs] of PROTEINS) if (re.test(name)) add(xs);
  for (const [re, xs] of STARCHES) if (re.test(name)) add(xs);
  return out;
}

/** A recipe that asks for a gluten-free, vegan or sugar-free version needs that version. */
const SPECIAL_DIET = /\b(gluten-free|grain-free|keto|low-carb|sugar-free|dairy-free|vegan)\b/;

/** Does any stand-in cover this recipe ingredient? */
export function covers(standIns: string[], ingredientName: string): boolean {
  const need = normalizeName(ingredientName);
  return standIns.some((s) => {
    if (SPECIAL_DIET.test(need) && !SPECIAL_DIET.test(s)) return false;
    // A leftover loaf works for "day-old french bread", not for pita or garlic bread.
    if (BREAD_STANDINS.includes(s) && SPECIAL_BREAD.test(need)) return false;
    return ingredientMatches(s, ingredientName);
  });
}

/** Bread for serving ("crusty bread, for dipping") isn't turning the leftover into anything. */
const coversOptional = (standIns: string[], ingredientName: string) =>
  covers(standIns.filter((s) => !BREAD_STANDINS.includes(s)), ingredientName);

// ---------- Remix ideas ----------

export interface RemixIdea {
  recipe: Recipe;
  /** Ingredients the leftover stands in for. */
  covers: string[];
  /** Other ingredients you already have. */
  have: string[];
  /** What you'd still need to buy. */
  missing: string[];
  score: number;
}

export interface RemixOptions {
  /** Most ingredients you'd need to buy. Default 3. */
  maxMissing?: number;
  limit?: number;
  today?: Date;
}

/** Recipes made from leftovers by design, e.g. the built-in remixes. */
const isRemixRecipe = (r: Recipe) => r.tags.includes('remix') || r.tags.includes('leftovers');

/**
 * Recipes where this leftover covers one or more ingredients, ranked by how
 * little else you'd need. Honors allergies (pass the planning profile, which
 * includes whoever you're cooking for) and dislikes, like suggest() does.
 */
export function remixIdeas(
  leftover: InventoryItem,
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Pick<Profile, 'allergies' | 'dislikes' | 'likes' | 'staples'>,
  ratings: Rating[] = [],
  opts: RemixOptions = {},
): RemixIdea[] {
  const today = opts.today ?? new Date();
  const maxMissing = opts.maxMissing ?? 3;
  const source = sourceRecipeFor(leftover, recipes);
  const dish = leftoverDish(leftover);
  // Never pass an allergen along: if the leftover itself has one for whoever
  // you're cooking for, it can't go into a new dish for them.
  if (source && violatesAllergies(source, profile.allergies)) return [];
  if (profile.allergies.length && isAllergen(dish, profile.allergies)) return [];
  const standIns = standInsFor(dish, source);
  if (!standIns.length) return [];
  const flavor = leftoverFlavor(dish, source);
  const taste = buildTaste({ likes: profile.likes ?? [], dislikes: profile.dislikes ?? [] } as Profile, ratings);
  const dishKey = titleKey(dish);
  const out: RemixIdea[] = [];

  for (const recipe of recipes) {
    if (recipe.store || recipe.variantOf) continue;
    if (recipe === source || titleKey(recipe.title) === dishKey) continue;
    if (violatesAllergies(recipe, profile.allergies)) continue;
    // No rice pudding from chicken fried rice, no strata from banana bread.
    if (!flavorFits(flavor, recipe)) continue;
    const t = tasteScore(recipe, taste);
    // A disliked main ingredient rules it out; the shortlist is only 2-3 ideas.
    if (recipe.ingredients.some((i) => !i.optional && (profile.dislikes ?? []).some((d) => ingredientMatches(i.name, d) || ingredientMatches(d, i.name))))
      continue;

    const covered: string[] = [];
    const have: string[] = [];
    const missing: string[] = [];
    let optionalCovers = 0;
    for (const ing of recipe.ingredients) {
      if (isStaple(ing.name, profile.staples)) continue;
      if (ing.optional ? coversOptional(standIns, ing.name) : covers(standIns, ing.name)) {
        if (ing.optional) optionalCovers++;
        else covered.push(ing.name);
        continue;
      }
      if (ing.optional) continue;
      if (findItemFor(inventory, ing.name, today)) have.push(ing.name);
      else missing.push(ing.name);
    }
    if (covered.length === 0 && optionalCovers === 0) continue;
    if (missing.length > maxMissing) continue;
    // "cooked chicken", "cooked rice" or "day-old bread" in the recipe: written for leftovers.
    const cookedFit = covered.filter((c) => /\b(cooked|leftover|roasted|day-old|stale)\b/.test(c)).length;
    const score =
      20 +
      covered.length * 8 +
      optionalCovers * 3 +
      cookedFit * 3 +
      (isRemixRecipe(recipe) ? 5 : 0) -
      missing.length * 6 +
      have.length * 1.5 +
      t * 2 -
      recipe.minutes / 15;
    out.push({ recipe, covers: covered, have, missing, score });
  }
  out.sort((a, b) => b.score - a.score || a.recipe.title.localeCompare(b.recipe.title));
  return opts.limit ? out.slice(0, opts.limit) : out;
}

// ---------- Cooking a remix ----------

/**
 * changesForCooking, plus leftovers: when a leftover stands in for an
 * ingredient, cooking uses up servings of the leftover instead of fridge items.
 * `preferLeftoverId` is the leftover you picked the remix for (the Tonight card
 * links with it); it's used even when the fridge also has that ingredient and
 * also covers optional ones. Without it, a leftover is used only for required
 * ingredients nothing else in My Food covers.
 */
export function cookingChanges(
  inventory: InventoryItem[],
  recipe: Recipe,
  staples: string[],
  recipes: Recipe[],
  today: Date = new Date(),
  times = 1,
  preferLeftoverId?: number | string,
): InventoryChange[] {
  const preferId = preferLeftoverId === undefined || preferLeftoverId === '' ? undefined : Number(preferLeftoverId);
  const leftovers = inventory
    .filter((i) => i.category === 'leftovers' && daysUntil(i.expiresAt, today) >= 0)
    .sort((a, b) => (a.id === preferId ? -1 : b.id === preferId ? 1 : a.expiresAt.localeCompare(b.expiresAt)));
  if (!leftovers.length) return changesForCooking(inventory, recipe, staples, today, times);

  const standIns = new Map(
    leftovers.map((l) => {
      const dish = leftoverDish(l);
      const source = sourceRecipeFor(l, recipes);
      // A leftover that doesn't suit the dish (fried rice in a rice pudding) stands in for nothing.
      return [l.id, flavorFits(leftoverFlavor(dish, source), recipe) ? standInsFor(dish, source) : []];
    }),
  );
  const used = new Set<number>();
  const coveredIdx = new Set<number>();
  recipe.ingredients.forEach((ing, idx) => {
    if (isStaple(ing.name, staples)) return;
    for (const l of leftovers) {
      if (!covers(standIns.get(l.id)!, ing.name)) continue;
      const preferred = l.id === preferId;
      if (!preferred && (ing.optional || findItemFor(inventory, ing.name, today))) continue;
      used.add(l.id);
      coveredIdx.add(idx);
      return;
    }
  });
  const rest = { ...recipe, ingredients: recipe.ingredients.filter((_, idx) => !coveredIdx.has(idx)) };
  const changes = changesForCooking(inventory, rest, staples, today, times);
  // About one serving of leftovers per serving of the new dish.
  const servings = (recipe.servings ?? 2) * times;
  for (const l of leftovers) {
    if (!used.has(l.id)) continue;
    const next = fromAmount(totalAmount(l) - servings);
    changes.push(next ? { id: l.id, kind: 'update', name: l.name, ...next } : { id: l.id, kind: 'remove', name: l.name });
  }
  return changes;
}
