// Check a generated recipe set and turn it into recipe_bank rows.
// A main recipe that fails is rejected (with reasons, so it can be retried);
// a version that fails is dropped and the main recipe is kept.

import { ingredientMatches, normalizeName } from '../../src/domain/normalize';
import type { Recipe } from '../../src/domain/types';
import { DEFAULT_STAPLES } from '../../src/data/recipes';
import { HIGH_PROTEIN_GRAMS, isBaking, isDessert } from '../../src/domain/recipeTypes';
import { waitAhead, waitPhrase } from '../../src/domain/waitTime';
import type { Brief, GeneratedRecipe, GeneratedSet } from './schema';

/** A row ready for the recipe_bank table. */
export interface BankEntry {
  id: string;
  variant_of: string | null;
  variant: 'quick' | 'high-protein' | null;
  recipe: Recipe;
}

export interface SetResult {
  slug: string;
  entries: BankEntry[];
  /** Problems that rejected the main recipe. Empty when it was kept. */
  rejected: string[];
  /** Problems that dropped a version, or minor notes worth a look. */
  notes: string[];
}

/** The quick version's ceiling. */
export const QUICK_MAX_MINUTES = 20;
/** Desserts and bakes can serve up to this many (four dozen cookies). */
export const MAX_BATCH_SERVINGS = 48;
/** The high-protein version must beat the main recipe by this much per serving. */
const HP_MIN_RATIO = 1.25;
const HP_MIN_GRAMS = 8;
/** Tagged "high-protein" at this many grams per serving (the app's "High protein" filter uses the same number). */
export { HIGH_PROTEIN_GRAMS };

const MEAT = /\b(chicken|beef|steak|turkey|pork|ham|bacon|sausage|chorizo|pepperoni|salami|prosciutto|lamb|meatball|ground meat|hot dog)\b/;
const FISH = /\b(shrimp|prawn|salmon|tuna|fish|cod|tilapia|halibut|crab|lobster|scallop|clam|mussel|anchov|sardine)\w*/;
const ANIMAL = /\b(egg|milk|butter|cheese|cream|yogurt|honey|mayo|parmesan|mozzarella|cheddar|feta|ricotta|ghee)\b/;

const STAPLES = new Set([...DEFAULT_STAPLES, 'water', 'black pepper', 'kosher salt', 'sea salt', 'cooking spray'].map(normalizeName));

/** Problems with one recipe. Empty means it's fine. */
export function checkRecipe(r: GeneratedRecipe): string[] {
  const p: string[] = [];
  if (!r.title.trim()) p.push('no title');
  if (!(r.minutes > 0 && r.minutes <= 600)) p.push(`minutes ${r.minutes} is not realistic`);
  if (!(r.activeMinutes >= 0 && r.activeMinutes <= r.minutes)) p.push(`hands-on minutes ${r.activeMinutes} is more than total ${r.minutes}`);
  // A batch of cookies or muffins serves what it makes (24 cookies = 24 servings).
  const maxServings = r.tags.some((t) => t === 'dessert' || t === 'baking') ? MAX_BATCH_SERVINGS : 16;
  if (!(r.servings >= 1 && r.servings <= maxServings)) p.push(`servings ${r.servings} is not realistic`);
  if (r.ingredients.length < 2) p.push('fewer than 2 ingredients');
  if (r.steps.length < 1 || r.steps.some((s) => !s.trim())) p.push('missing or empty steps');
  const names = r.ingredients.map((i) => normalizeName(i.name));
  if (names.some((n) => !n)) p.push('an ingredient has no usable name');
  const dupes = names.filter((n, i) => n && names.indexOf(n) !== i);
  if (dupes.length) p.push(`ingredient listed twice: ${[...new Set(dupes)].join(', ')}`);
  if (r.ingredients.some((i) => /\d/.test(i.name))) p.push('an ingredient name has a quantity in it');

  // Nutrition: the calories should roughly match the macros (4/4/9 kcal per gram).
  const { kcal, protein, carbs, fat } = r.nutrition;
  if ([kcal, protein, carbs, fat].some((n) => !(n >= 0))) p.push('nutrition has a negative or missing number');
  else {
    const fromMacros = protein * 4 + carbs * 4 + fat * 9;
    if (kcal < 30 || kcal > 2000) p.push(`${kcal} kcal per serving is not realistic`);
    else if (Math.abs(fromMacros - kcal) > Math.max(60, kcal * 0.2)) {
      p.push(`calories (${kcal}) don't match the macros (${Math.round(fromMacros)} from protein/carbs/fat)`);
    }
  }

  // Every real (non-optional, non-staple) ingredient should show up in the steps,
  // or the cook won't know when to add it.
  if (r.kind === 'recipe') {
    const steps = r.steps.join(' ').toLowerCase();
    const missing = r.ingredients
      .filter((i) => !i.optional && !STAPLES.has(normalizeName(i.name)))
      .map((i) => normalizeName(i.name))
      .filter((n) => {
        const words = n.split(' ').filter((w) => w.length > 2);
        return !words.some((w) => steps.includes(w) || steps.includes(w.replace(/y$/, 'ie')));
      });
    if (missing.length > Math.max(1, Math.floor(r.ingredients.length / 4))) {
      p.push(`steps never mention: ${missing.join(', ')}`);
    }
  }

  if (r.mainProtein && !matchMainProtein(r)) {
    p.push(`main protein "${r.mainProtein}" isn't in the ingredients`);
  }
  return p;
}

/**
 * The ingredient the stated main protein refers to, or undefined if none does.
 * Models often name it a little differently from the ingredient list ("chicken
 * thigh" for "boneless skinless chicken thigh"), so close matches count, using
 * the same matching the app uses for the fridge. The ingredient's own name is
 * returned, so the stored main protein always appears in the ingredients.
 */
export function matchMainProtein(r: Pick<GeneratedRecipe, 'mainProtein' | 'ingredients'>): string | undefined {
  if (!r.mainProtein) return undefined;
  const want = normalizeName(r.mainProtein);
  const names = r.ingredients.map((i) => normalizeName(i.name)).filter(Boolean);
  if (names.includes(want)) return want;
  const close = names.find((n) => ingredientMatches(n, want) || ingredientMatches(want, n));
  if (close) return close;
  // "canned tuna" for "canned tuna in oil": every word of a two-word-or-longer name, in order.
  // (Not single words: "chicken" mustn't match "chicken broth".)
  const words = want.split(' ');
  if (words.length < 2) return undefined;
  return names.find((n) => ` ${n} `.includes(` ${want} `));
}

// Any heat at all. "heat-treated flour" is a store-bought ingredient, not cooking.
const HEAT = /\b(oven|bake[sd]?|baking|boil\w*|simmer\w*|saut[eé]\w*|fr(y|ies|ied|ying)|microwav\w*|grill\w*|broil\w*|toast(er|ed|ing)?|skillet|stove\w*|roast\w*|sear\w*|steam\w*|kettle|air fryer|slow cooker|instant pot|griddle|torch)\b|\bheat(?!-treated)\w*/;
// Cooking other than the microwave, for telling "microwave" dishes from ones that only reheat or melt in it.
const NOT_MICROWAVE = /\b(oven|bake[sd]?|baking|skillet|stove\w*|saucepan|pot over|air fryer|slow cooker|instant pot|griddle|grill\w*|broil\w*|toaster)\b/;
// Words that look like cooking but aren't: equipment and store-bought ingredients ("baking powder",
// "roasted peanuts", "hard-boiled eggs", "oven mitts"), and steps saying there's no heat ("no heat needed").
const NOT_COOKING =
  /\b(baking (sheet|powder|soda|pan|dish|tray|paper)s?|(fire-)?roasted (peanut|almond|cashew|pistachio|hazelnut|nut|red pepper|pepper|seaweed|sunflower)\w*|toasted (sesame|coconut|nut|almond|seaweed)\w*|hard-boiled|oven mitts?|less heat|nothing is (baked|cooked|heated)|no (heat|heating|baking|cooking|kettle|oven|stove)( is)?( needed| required)?|(do not|don't|never|instead of|without) (heat|bak|microwav|toast|cook)\w*( it)?)\b/g;
const CHILL = /\b(chill\w*|refrigerat\w*|fridge|freez\w*|set(s)? (up|firm)|firm up)\b/;
// Into the oven (or a toaster oven, or a bread machine): what "baking" promises.
const OVEN = /\b(oven|bake[sd]?|baking|bread machine)\b/;
const ovenBaked = (steps: string[]) => OVEN.test(steps.join(' ').toLowerCase().replace(NOT_COOKING, ' '));

/**
 * "no-cook", "no-bake" and "microwave", only when the steps bear them out.
 * The title counts as asking for one ("No-Cook …", "No-Bake …", "Microwave …"/"Mug …"), like a model tag.
 */
export function methodTags(r: GeneratedRecipe): string[] {
  const steps = r.steps.join(' ').toLowerCase().replace(NOT_COOKING, ' ');
  const title = r.title.toLowerCase();
  const asked = (tag: string, re: RegExp) => r.tags.includes(tag as never) || re.test(title);
  const out: string[] = [];
  if (asked('no-cook', /\bno-cook\b/) && !HEAT.test(steps)) out.push('no-cook');
  // Ice-cream machines freeze without heat, but a dessert that needs one isn't what "no-bake" promises.
  if (asked('no-bake', /\bno-bake\b/) && !HEAT.test(steps) && CHILL.test(steps) && !/\b(ninja creami|ice cream maker)\b/.test(steps)) out.push('no-bake');
  if (asked('microwave', /(^|\b(high-protein|minute)\s+)(microwave|mug)\b|\bmug cake\b|\bin the microwave\b/) && /\bmicrowav/.test(steps) && !NOT_MICROWAVE.test(steps))
    out.push('microwave');
  return out;
}

/** Tags the app relies on, worked out from the recipe itself (so they're never wrong). */
export function deriveTags(r: GeneratedRecipe, meal: Brief['meal'] | undefined): string[] {
  const tags = new Set<string>(r.tags);
  // The plan's meal is a tag too, except "dessert": that meal is desserts and baking,
  // and a focaccia or dinner rolls planned there aren't desserts. The recipe's own
  // "dessert" tag decides (the prompt asks for it on anything sweet).
  if (meal && meal !== 'dessert') tags.add(meal);
  const names = r.ingredients.filter((i) => !i.optional).map((i) => normalizeName(i.name));
  const meaty = names.some((n) => MEAT.test(n) || FISH.test(n));
  tags.delete('vegetarian');
  tags.delete('vegan');
  if (!meaty) {
    tags.add('vegetarian');
    if (!names.some((n) => ANIMAL.test(n))) tags.add('vegan');
  }
  if (names.some((n) => FISH.test(n))) tags.add('seafood');
  else tags.delete('seafood');
  if (r.nutrition.protein >= HIGH_PROTEIN_GRAMS) tags.add('high-protein');
  else tags.delete('high-protein');
  // Not quick when it needs a long wait the minutes leave out ("freeze 24 hours", "chill overnight").
  if (r.minutes <= QUICK_MAX_MINUTES && !waitAhead(r)) tags.add('quick');
  else tags.delete('quick');
  for (const t of methodTags(r)) tags.add(t);
  for (const t of ['no-cook', 'no-bake', 'microwave']) if (!methodTags(r).includes(t)) tags.delete(t);
  // "baking" only when something goes in the oven: a no-bake dessert never is.
  if (tags.has('no-bake') || !ovenBaked(r.steps)) tags.delete('baking');
  return [...tags].sort();
}

/**
 * Sweets say so in their tags. Whatever the app counts as a dessert (domain/recipeTypes,
 * mostly by its title) is tagged 'dessert', but never 'side': "Light & healthy" picks up
 * 'side', and a no-bake cheesecake isn't that. 'baking' is added for a bake by its title
 * (muffins, cookies, a crisp) that goes in the oven, not for any mention of one: "spoon the
 * curd into a baked tart shell" doesn't make lemon curd a bake. Older bank rows were tagged
 * 'side'; `retag --desserts` brings them in line.
 */
export function sweetTags(r: Recipe): string[] {
  if (!isDessert(r)) return r.tags;
  const tags = new Set(r.tags);
  tags.add('dessert');
  tags.delete('side');
  if (!tags.has('no-bake') && isBaking(r) && ovenBaked(r.steps)) tags.add('baking');
  return [...tags].sort();
}

function toRecipe(id: string, r: GeneratedRecipe, meal: Brief['meal'] | undefined): Recipe {
  const recipe: Recipe = {
    id,
    title: r.title.trim(),
    minutes: r.minutes,
    activeMinutes: r.activeMinutes,
    kind: r.kind,
    cuisine: r.cuisine.trim().toLowerCase() || undefined,
    tags: deriveTags(r, meal),
    servings: r.servings,
    mainProtein: matchMainProtein(r),
    ingredients: r.ingredients.map((i) => ({
      name: normalizeName(i.name),
      use: i.use,
      optional: i.optional,
      amount: i.amount.trim() || undefined,
    })),
    steps: r.steps.map((s) => s.trim()),
    nutrition: r.nutrition,
    source: 'bank',
  };
  return { ...recipe, tags: sweetTags(recipe) };
}

/** Check a whole set (main recipe + versions) and build its rows. */
export function validateSet(brief: Brief, set: GeneratedSet): SetResult {
  const slug = brief.slug;
  const notes: string[] = [];
  const rejected = checkRecipe(set.recipe);
  if (rejected.length) return { slug, entries: [], rejected, notes };

  const base = toRecipe(slug, set.recipe, brief.meal);
  const entries: BankEntry[] = [{ id: slug, variant_of: null, variant: null, recipe: base }];

  if (set.quick) {
    const q = set.quick;
    const p = checkRecipe(q);
    if (q.minutes > QUICK_MAX_MINUTES) p.push(`quick version takes ${q.minutes} min (limit ${QUICK_MAX_MINUTES})`);
    const qWait = waitAhead(q);
    if (qWait) p.push(`quick version still needs to ${waitPhrase(qWait)}`);
    if (q.minutes >= set.recipe.minutes) p.push(`quick version (${q.minutes} min) isn't quicker than the recipe (${set.recipe.minutes} min)`);
    if (p.length) notes.push(...p.map((x) => `quick version dropped: ${x}`));
    else {
      const id = `${slug}-quick`;
      entries.push({ id, variant_of: slug, variant: 'quick', recipe: { ...toRecipe(id, q, brief.meal), variantOf: slug, variant: 'quick' } });
    }
  } else if (set.recipe.minutes > QUICK_MAX_MINUTES && !waitAhead(set.recipe)) {
    notes.push('no quick version, though the recipe takes more than 20 min');
  }

  if (set.highProtein) {
    const h = set.highProtein;
    const p = checkRecipe(h);
    const need = Math.max(set.recipe.nutrition.protein * HP_MIN_RATIO, set.recipe.nutrition.protein + HP_MIN_GRAMS);
    if (h.nutrition.protein < need) {
      p.push(`high-protein version has ${h.nutrition.protein} g protein vs ${set.recipe.nutrition.protein} g (needs ${Math.ceil(need)} g)`);
    }
    if (h.servings !== set.recipe.servings) p.push('high-protein version changed the servings');
    if (p.length) notes.push(...p.map((x) => `high-protein version dropped: ${x}`));
    else {
      const id = `${slug}-high-protein`;
      entries.push({
        id,
        variant_of: slug,
        variant: 'high-protein',
        recipe: { ...toRecipe(id, h, brief.meal), variantOf: slug, variant: 'high-protein' },
      });
    }
  }

  return { slug, entries, rejected: [], notes };
}
