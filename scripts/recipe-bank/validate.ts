// Check a generated recipe set and turn it into recipe_bank rows.
// A main recipe that fails is rejected (with reasons, so it can be retried);
// a version that fails is dropped and the main recipe is kept.

import { ingredientMatches, normalizeName } from '../../src/domain/normalize';
import type { Recipe, RecipeIngredient } from '../../src/domain/types';
import { DEFAULT_STAPLES } from '../../src/data/recipes';
import { FISH, HIGH_PROTEIN_GRAMS, MEAT, isBaking, isDessert } from '../../src/domain/recipeTypes';
import { waitAhead, waitPhrase } from '../../src/domain/waitTime';
import { freeFood, simpleIngredients } from '../../src/domain/simpleMeals';
import { hiddenAllergens } from '../../src/domain/packagedAllergens';
import type { Brief, GeneratedRecipe, GeneratedSet, SimpleSpec } from './schema';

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

// MEAT and FISH come from the app (src/domain/recipeTypes.ts), so the tags and the app agree.
/** Not vegetarian, though neither meat nor a fish dish: gelatin, and sauces made from fish. */
const NOT_VEGETARIAN = /\b(gelatin|marshmallows?|worcestershire|bonito|dashi|fish sauce|anchovy paste|oyster sauce|shrimp paste)\b/;
/** A fish or shellfish name that's only a seasoning (fish sauce, oyster sauce): not a seafood dish. */
const SEASONING = /\b(sauce|paste|powder|stock|broth|dashi|flakes?|seasoning|belacan|bagoong|terasi|trassi|prahok|padaek|ngapi)\b/;
const ANIMAL =
  /\b(eggs?|milk|butter|buttermilk|cheese|cream|yogurt|honey|mayo|mayonnaise|aioli|parmesan|pecorino|mozzarella|burrata|cheddar|feta|ricotta|ghee|mascarpone|paneer|halloumi|labneh|kefir|skyr|queso|cotija|crema|gruyere|brie|camembert|gouda|provolone|manchego|asiago|fontina|gorgonzola|havarti|boursin|whey|gelato|custard|meringue)\b/;

const STAPLES = new Set([...DEFAULT_STAPLES, 'water', 'black pepper', 'kosher salt', 'sea salt', 'cooking spray'].map(normalizeName));

/** Most servings a recipe may have: a batch of candy or cookies counts pieces, so it can serve more. */
const MAX_SERVINGS = 16;

/** Fewest calories per serving: a pickle or a light side can be very low. */
const MIN_KCAL = 30;
const MIN_KCAL_SIDE = 5;

/** Problems with one recipe. Empty means it's fine. */
export function checkRecipe(r: GeneratedRecipe, maxServings = MAX_SERVINGS, minKcal = MIN_KCAL): string[] {
  const p: string[] = [];
  if (!r.title.trim()) p.push('no title');
  if (!(r.minutes > 0 && r.minutes <= 600)) p.push(`minutes ${r.minutes} is not realistic`);
  if (!(r.activeMinutes >= 0 && r.activeMinutes <= r.minutes)) p.push(`hands-on minutes ${r.activeMinutes} is more than total ${r.minutes}`);
  // A batch of cookies or muffins serves what it makes (24 cookies = 24 servings).
  const most = r.tags.some((t) => t === 'dessert' || t === 'baking') ? Math.max(maxServings, MAX_BATCH_SERVINGS) : maxServings;
  if (!(r.servings >= 1 && r.servings <= most)) p.push(`servings ${r.servings} is not realistic`);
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
    if (kcal < minKcal || kcal > 2000) p.push(`${kcal} kcal per serving is not realistic`);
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
export function deriveTags(r: GeneratedRecipe, meal: Brief['meal'] | undefined, simple = false): string[] {
  const tags = new Set<string>(r.tags);
  // The plan's meal is a tag too, except "dessert": that meal is desserts and baking,
  // and a focaccia or dinner rolls planned there aren't desserts. The recipe's own
  // "dessert" tag decides (the prompt asks for it on anything sweet). A simple dish
  // planned as a dessert was picked by hand as one, so it keeps the tag.
  if (meal && (meal !== 'dessert' || simple)) tags.add(meal);
  const real = r.ingredients.filter((i) => !i.optional);
  const names = real.map((i) => normalizeName(i.name));
  // What packaged ingredients hide counts too: kimchi's fish sauce, puff pastry's butter.
  const hidden = real.flatMap((i) => allergenWords(i));
  const meaty =
    names.some((n) => MEAT.test(n) || FISH.test(n) || NOT_VEGETARIAN.test(n)) || hidden.some((w) => FISH.test(w));
  tags.delete('vegetarian');
  tags.delete('vegan');
  if (!meaty) {
    tags.add('vegetarian');
    if (!names.some((n) => ANIMAL.test(n)) && !hidden.some((w) => w === 'milk' || w === 'egg')) tags.add('vegan');
  }
  if (names.some((n) => FISH.test(n) && !SEASONING.test(n))) tags.add('seafood');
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

/** The model's own words for an allergen, in the words the app's allergy filter reads. */
const ALLERGEN_WORD: Record<string, string> = {
  dairy: 'milk',
  lactose: 'milk',
  gluten: 'wheat flour',
  wheat: 'wheat flour',
  eggs: 'egg',
  peanuts: 'peanut',
  soybean: 'soy',
  soybeans: 'soy',
  soya: 'soy',
  'sesame seed': 'sesame',
  'sesame seeds': 'sesame',
  shellfish: 'shrimp',
  'tree nut': 'almond',
  'tree nuts': 'almond',
};

/**
 * What an ingredient hides: the model's `contains` plus what the app knows about
 * the product (src/domain/packagedAllergens.ts), so a forgotten word still filters.
 */
export function allergenWords(i: Pick<GeneratedRecipe['ingredients'][number], 'name'> & { contains?: string[] }): string[] {
  const words = (i.contains ?? []).map((w) => w.toLowerCase().trim()).filter(Boolean);
  return [...new Set([...words.map((w) => ALLERGEN_WORD[w] ?? w), ...hiddenAllergens(i.name)])];
}

/** The brand tip the plan gives an ingredient, matched by name. */
function brandFor(spec: SimpleSpec | undefined, name: string): string | undefined {
  if (!spec?.brands) return undefined;
  for (const [planned, brand] of Object.entries(spec.brands)) {
    const p = normalizeName(planned);
    if (p === name || ingredientMatches(name, p) || ingredientMatches(p, name)) return brand.trim() || undefined;
  }
  return undefined;
}

/**
 * The amount without the ingredient's name at its end. The app shows "amount name", so
 * "1 cup kosher salt" for salt would read "1 cup kosher salt salt"; trimmed it reads right.
 * Kept as written when nothing that says how much would be left.
 */
export function tidyAmount(amount: string, name: string): string | undefined {
  const a = amount.trim();
  if (!a) return undefined;
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const left = a.replace(new RegExp(`(^|[\\s,]+)${esc}(e?s)?$`, 'i'), '').trim();
  if (!left) return undefined;
  return left !== a && /\d|[½⅓⅔¼¾⅛]|\b(a|an|one|some|pinch|dash|splash|handful|few)\b/i.test(left) ? left : a;
}

/** First words of planned titles that are names, so they keep their capital mid-title. */
const NAMED = new Set(
  'alabama bircher boursin brussels chinese coronation elvis french greek gruyere hong indian italian japanese korean marmite mexican nutella old oreo parmesan rotel southern spam spanish swiss syracuse thai yorkshire'.split(' '),
);

/** "High-protein" and the dish's planned title in sentence case: "High-protein salmon ochazuke", "High-protein Boursin pasta". */
export function highProteinTitle(dish: string): string {
  const t = dish.trim();
  const first = t.split(/[\s,-]/)[0].toLowerCase();
  return `High-protein ${NAMED.has(first) ? t : t.charAt(0).toLowerCase() + t.slice(1)}`;
}

function toRecipe(id: string, r: GeneratedRecipe, meal: Brief['meal'] | undefined, spec?: SimpleSpec, title = r.title.trim()): Recipe {
  const recipe: Recipe = {
    id,
    title,
    minutes: r.minutes,
    activeMinutes: r.activeMinutes,
    kind: r.kind,
    cuisine: r.cuisine.trim().toLowerCase() || undefined,
    tags: deriveTags(r, meal, !!spec),
    servings: r.servings,
    mainProtein: matchMainProtein(r),
    ingredients: r.ingredients.map((i): RecipeIngredient => {
      const name = normalizeName(i.name);
      const contains = allergenWords(i);
      const brand = brandFor(spec, name);
      return {
        name,
        use: i.use,
        optional: i.optional,
        amount: tidyAmount(i.amount, name),
        ...(contains.length ? { contains } : {}),
        ...(brand ? { brand } : {}),
      };
    }),
    steps: r.steps.map((s) => s.trim()),
    nutrition: r.nutrition,
    source: 'bank',
  };
  return { ...recipe, tags: sweetTags(recipe) };
}

const sameFood = (a: string, b: string) => a === b || ingredientMatches(a, b) || ingredientMatches(b, a);

/**
 * A simple dish must use exactly its planned ingredients (salt, pepper, oil and
 * water are free), and nothing optional but the garnish the plan offers.
 */
export function checkSimple(spec: SimpleSpec, r: GeneratedRecipe): string[] {
  const p: string[] = [];
  const planned = spec.ingredients.map(normalizeName);
  const used = simpleIngredients(r).map((i) => normalizeName(i.name));
  const extra = used.filter((u) => !planned.some((pl) => sameFood(u, pl)));
  const left = planned.filter((pl) => !used.some((u) => sameFood(u, pl)));
  if (extra.length) p.push(`adds ${extra.join(', ')}, which isn't one of its ${planned.length} ingredients`);
  if (left.length) p.push(`leaves out ${left.join(', ')}`);
  if (!extra.length && !left.length && used.length !== planned.length) p.push(`counts ${used.length} ingredients, not ${planned.length}`);
  const allowed = spec.optional ? normalizeName(spec.optional) : undefined;
  const optional = r.ingredients.filter((i) => i.optional && !freeFood(i.name)).map((i) => normalizeName(i.name));
  const unplanned = optional.filter((o) => !allowed || !sameFood(o, allowed));
  if (unplanned.length) p.push(`adds optional ${unplanned.join(', ')}`);
  return p;
}

/** A simple dish's high-protein version may use more of something, or swap one ingredient, but never add one. */
function checkSimpleVersion(main: GeneratedRecipe, version: GeneratedRecipe): string[] {
  const before = simpleIngredients(main).map((i) => normalizeName(i.name));
  const after = simpleIngredients(version).map((i) => normalizeName(i.name));
  const swapped = after.filter((a) => !before.some((b) => sameFood(a, b)));
  const p: string[] = [];
  if (after.length > before.length) p.push(`it has ${after.length} ingredients, the recipe ${before.length}`);
  if (swapped.length > 1) p.push(`it changes ${swapped.length} ingredients (${swapped.join(', ')})`);
  if (version.ingredients.some((i) => i.optional && !freeFood(i.name) && !main.ingredients.some((m) => m.optional && sameFood(normalizeName(m.name), normalizeName(i.name))))) {
    p.push('it adds an optional ingredient');
  }
  return p;
}

/** Check a whole set (main recipe + versions) and build its rows. */
export function validateSet(brief: Brief, set: GeneratedSet): SetResult {
  const slug = brief.slug;
  const notes: string[] = [];
  const spec = brief.simple;
  // Simple snacks and sweets may count pieces (24 squares of fudge), as their prompt allows.
  const maxServings = spec && (brief.meal === 'snack' || brief.meal === 'dessert') ? MAX_BATCH_SERVINGS : MAX_SERVINGS;
  const minKcal = spec && (brief.meal === 'side' || brief.meal === 'snack') ? MIN_KCAL_SIDE : MIN_KCAL;
  const rejected = [...checkRecipe(set.recipe, maxServings, minKcal), ...(spec ? checkSimple(spec, set.recipe) : [])];
  if (rejected.length) return { slug, entries: [], rejected, notes };

  // A simple dish keeps its planned title: the plan checked it against the library, and it's sentence case.
  const base = toRecipe(slug, set.recipe, brief.meal, spec, spec ? brief.title : undefined);
  const entries: BankEntry[] = [{ id: slug, variant_of: null, variant: null, recipe: base }];

  if (spec) {
    // Simple dishes are quick already; a version with other ingredients would break the count.
    if (set.quick) notes.push('quick version dropped: simple dishes have none');
  } else if (set.quick) {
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
    const p = checkRecipe(h, maxServings, minKcal);
    const need = Math.max(set.recipe.nutrition.protein * HP_MIN_RATIO, set.recipe.nutrition.protein + HP_MIN_GRAMS);
    if (h.nutrition.protein < need) {
      p.push(`high-protein version has ${h.nutrition.protein} g protein vs ${set.recipe.nutrition.protein} g (needs ${Math.ceil(need)} g)`);
    }
    if (h.servings !== set.recipe.servings) p.push('high-protein version changed the servings');
    if (spec) p.push(...checkSimpleVersion(set.recipe, h));
    if (p.length) notes.push(...p.map((x) => `high-protein version dropped: ${x}`));
    else {
      const id = `${slug}-high-protein`;
      entries.push({
        id,
        variant_of: slug,
        variant: 'high-protein',
        recipe: { ...toRecipe(id, h, brief.meal, spec, spec ? highProteinTitle(brief.title) : undefined), variantOf: slug, variant: 'high-protein' },
      });
    }
  }

  return { slug, entries, rejected: [], notes };
}
