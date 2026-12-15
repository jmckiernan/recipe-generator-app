// "What kind of recipe are you in the mood for?" Types you can pick on Tonight
// and Week plan. Built-in tags are uneven, so each type also looks at the
// title and ingredients.

import type { Recipe } from './types';
import { t, type TKey } from '../i18n';
import { recipeMacros } from './nutrition';
import { isBabyFriendly } from './baby';

export type RecipeTypeId =
  | 'breakfast'
  | 'lunch'
  | 'dinner'
  | 'high-protein'
  | 'vegetarian'
  | 'healthy'
  | 'comfort'
  | 'baby-friendly'
  | 'soup'
  | 'salad'
  | 'pasta'
  | 'bowl'
  | 'handheld'
  | 'seafood'
  | 'dessert'
  | 'cookies'
  | 'cakes'
  | 'pies'
  | 'breads'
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
  /\b(chicken|beef|steak|turkey|pork|ham|bacon|sausage|chorizo|pepperoni|salami|prosciutto|lamb|meatball|ground meat|smoked meat|hot dog|pancetta|guanciale|lardons?|mortadella|soppressata|capicola|coppa|speck|bresaola|nduja|kielbasa|andouille|bratwurst|pastrami|brisket|spam|luncheon meat|lunch meat|deli meat|cold cuts|chicharrons?|chicharrones|pork rinds?|duck|veal|venison|bison|lard|suet|tallow|schmaltz|goat(?!(?:'s)? (?:cheese|milk|yogurt|butter|feta|kefir))|mutton|oxtails?|rabbit|goose|quail(?! eggs?)|cornish hens?|guinea fowl|tripe|gizzards?|livers?|\w*wurst|frankfurters?|wieners?|longaniza|lingui[cç]a|chouri[cç]o|morcilla|jam[oó]n|cecina|tocino|sucuk|sujuk|merguez|biltong|boerewors|pastirma|basturma|kabanos[y]?|lap cheong|salo)\b/;
/** Fish and shellfish in an ingredient name (not "oyster mushroom"). Shared with the generator's seafood tag. */
export const FISH =
  /\b(shrimp|prawn|salmon|tuna|fish|cod|tilapia|halibut|crab|lobster|scallop|clam|mussel|anchov|sardine|oyster(?! mushroom)|squid|calamari|octopus|crawfish|crayfish|langoustine|trout|mackerel|haddock|pollock|snapper|swordfish|mahi|catfish|herring|bonito|branzino|sea bass|flounder|lox|caviar|saltfish|stockfish|whitefish|monkfish|kingfish|rockfish|cuttlefish|bacalao|bacalhau|kipper|eel|sprat|hake|grouper|barramundi|bream|conch(?![ai])|cockle|whelk|abalone|sea urchin|belacan|bagoong|terasi|trassi|prahok|padaek|ngapi)\w*/;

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

// ---------- Desserts and baking ----------
//
// A recipe's own tags settle it first: 'dessert' is a dessert, and a 'lunch' or 'dinner'
// tag means a main dish. Untagged recipes (your own, imported ones, older bank rows) go
// by the title, once savory look-alikes are taken out: crab cakes, chicken pot pie,
// egg muffins and a tomato tart aren't desserts.

/** Savory dishes whose names sound like baking. Taken out of the title before the sweet words are read. */
const SAVORY_LOOKALIKES = new RegExp(
  [
    String.raw`\b(potato|crab|fish|rice|salmon|tuna|shrimp|lentil|quinoa|bean|chickpea|veggie|vegetable|savou?ry|risotto|cauliflower) ?cakes?\b`,
    String.raw`\b(zucchini|corn) cakes\b`,
    String.raw`\b(pot|shepherd'?s|cottage|tamale|meat|pork|fish|chicken|steak|beef|mince|pizza|savou?ry)( and \w+)? pies?\b`,
    String.raw`\begg (muffins?|bites?|cups?)\b`,
    String.raw`\benglish muffins?\b`,
    String.raw`\b(yorkshire|black|blood|corn) puddings?\b`,
    String.raw`\bbiscuits (and|&) gravy\b|\bgravy (and|&|over|on) biscuits\b`,
  ].join('|'),
  'g',
);

/** Words that make a dish savory, whatever else the title says ("tomato tart", "cheddar scones", "truffle fries"). */
const SAVORY =
  /\b(chicken|beef|pork|turkey|sausage|bacon|ham|prosciutto|lamb|steak|meat|salmon|tuna|crab|fish|shrimp|prawn|pizza|quiche|tomato(es)?|onions?|leeks?|mushrooms?|spinach|kale|broccoli|cheddar|parmesan|gruy[eè]re|feta|goat cheese|garlic|jalape[nñ]os?|green chiles?|rellenos?|chorizo|kimchi|pesto|savou?ry|herbs?|fries|risotto|pasta|noodles?|soup|curry|tacos?|burritos?|burgers?|stir[- ]fry)\b/;

/** Fruit crisps, crumbles and cobblers ("crisp" alone is just as often a description). */
const FRUIT_DESSERT =
  /\b(apple|pear|peach|berry|berries|blueberry|blackberry|raspberry|cherry|rhubarb|plum|strawberry|mango|fruit|nectarine|cranberry)( \w+)? (crisps?|crumbles?|cobblers?|buckles?)\b/;

const COOKIE_WORDS =
  /\b(cookies?|brownies?|blondies?|shortbread|biscotti|snickerdoodles?|macaroons?|macarons?|gingerbread (men|people|cookies?)|bars|whoopie pies?|meringues?|crinkles?|thumbprints?|rugelach)\b/;
const CAKE_WORDS = /\b(cakes?|cupcakes?|cheesecakes?|shortcakes?|tortes?|bundt|tres leches|roulade)\b/;
const PIE_WORDS = /\b(pies?|tarts?|tartlets?|galettes?|crumbles?|cobblers?|buckles?|turnovers?|strudel|baklava)\b/;
const BREAD_WORDS =
  /\b(muffins?|scones?|biscuits?|cornbread|focaccia|brioche|challah|babka|bagels|soft pretzels?|pretzel (rolls?|bites?)|popovers?|(dinner|cinnamon|crescent|yeast|sweet) rolls?|cinnamon buns?|sticky buns?|hot cross buns?|monkey bread|garlic knots?|sourdough( loaf| bread)?|(banana|zucchini|pumpkin|lemon|date|cranberry|apple|chocolate|sweet|gingerbread|cinnamon|raisin|soda|quick|yeast|sandwich|white|wheat|rye|oat|oatmeal|potato|beer|no-knead|artisan|honey|olive|cheese|corn|carrot|coconut|walnut|nut|blueberry|orange|poppy seed|tea|pita|naan|flat|garlic) bread(?! pudding)(?!crumbs))\b/;
/** "Lemon loaf", "Pound cake loaf"; not "turkey meat loaf". */
const LOAF = /\bloaf\b/;
/** Sweet breads count as dessert too; savory ones (focaccia, cornbread, garlic knots) are only baking. */
const SWEET_BREAD =
  /\b(muffins?|scones?|babka|(cinnamon|sweet) rolls?|cinnamon buns?|sticky buns?|hot cross buns?|monkey bread|(banana|zucchini|pumpkin|lemon|date|cranberry|apple|chocolate|sweet|gingerbread|cinnamon|raisin) bread|(lemon|banana|pumpkin|chocolate|zucchini|carrot|apple|orange|poppy seed|marble|pound cake|tea) loaf)\b/;
const SWEET_WORDS =
  /\b(desserts?|puddings?|custards?|flan|panna cotta|mousse|tiramisu|trifle|ice cream|gelato|sorbet|nice cream|frozen yogurt|froyo|popsicles?|ice pops?|fudge|truffles?|pavlova|[eé]clairs?|cream puffs?|profiteroles|churros?|donuts?|doughnuts?|cr[eè]me br[uû]l[eé]e|s'?mores|bark|energy (bites?|balls?)|protein balls?|cookie dough|sundaes?|cannoli|treats?|krispies?|caramels?|toffee|brittle|compote)\b/;

/** Sweets that aren't baked goods. Named after a bake, the bake is only the flavor ("cookies and cream ice cream"). */
const OTHER_SWEET_FORMS =
  /\b(ice cream|sorbet|frozen yogurt|nice cream|mousse|dip|truffles|puddings?|parfaits?|bark|shakes?|milkshakes?|smoothies?|lattes?|waffles?|pancakes?|overnight oats|oats|granola|fudge|cookie dough|popsicles?|ice pops?)\b/;

/** The title with savory look-alikes taken out, for the sweet-word tests. */
const bakeTitle = (r: Recipe) => text(r).replace(/[‐‑–]/g, '-').replace(SAVORY_LOOKALIKES, ' ');
/** A main dish by its tags (lunch or dinner): never a dessert or a bake. */
const isMainByTag = (r: Recipe) => has(r, 'lunch', 'dinner') && !has(r, 'dessert');

type BakeForm = 'cookies' | 'cakes' | 'pies' | 'breads';
const FORM_WORDS: [BakeForm | 'other', RegExp][] = [
  ['cookies', COOKIE_WORDS],
  ['cakes', CAKE_WORDS],
  ['pies', PIE_WORDS],
  ['pies', FRUIT_DESSERT],
  ['breads', BREAD_WORDS],
  ['breads', LOAF],
  ['other', OTHER_SWEET_FORMS],
];

/**
 * What a sweet or bake is, from its title: the last form word before any "with …"
 * wins, so "Key lime pie bars" are bars, "Brownie waffles" are waffles, and
 * "Strawberry cheesecake ice cream" is ice cream. Undefined: not a baked good.
 */
function bakeForm(r: Recipe): BakeForm | undefined {
  const title = r.title.toLowerCase().replace(/[‐‑–]/g, '-').replace(SAVORY_LOOKALIKES, ' ').split(/\s+with\s+/)[0];
  let best: { form: BakeForm | 'other'; at: number; len: number } | undefined;
  for (const [form, re] of FORM_WORDS) {
    for (const m of title.matchAll(new RegExp(re.source, 'g'))) {
      const at = m.index ?? 0;
      if (!best || at > best.at || (at === best.at && m[0].length > best.len)) best = { form, at, len: m[0].length };
    }
  }
  if (!best || best.form === 'other') return undefined;
  // "Lemon loaf" is a bake; "turkey meat loaf" isn't.
  if (best.form === 'breads' && LOAF.test(title) && SAVORY.test(title)) return undefined;
  return best.form;
}

/** The form of a sweet bake ("Lemon bars"), but not of a savory one ("Tomato tart"). Breads may be savory. */
function formIs(r: Recipe, form: BakeForm, tags: string[]): boolean {
  if (has(r, ...tags)) return true;
  if (isMainByTag(r)) return false;
  if (bakeForm(r) !== form) return false;
  return form === 'breads' || has(r, 'dessert') || !SAVORY.test(bakeTitle(r));
}

export const isCookieOrBar = (r: Recipe) => formIs(r, 'cookies', ['cookies', 'bars']);
export const isCake = (r: Recipe) => formIs(r, 'cakes', ['cake', 'cakes', 'cupcakes']);
export const isPieOrCrisp = (r: Recipe) => formIs(r, 'pies', ['pie', 'pies', 'tart', 'tarts']);
/** Breads, muffins and scones: savory ones too (focaccia, cheddar biscuits), but not a main dish. */
export const isBread = (r: Recipe) => formIs(r, 'breads', ['bread', 'breads', 'muffins']);

/** Cookies, cakes, pies and breads: the baking chips, the Baking collection and Week plan's weekly treat. */
export function isBaking(r: Recipe): boolean {
  return has(r, 'baking') || isCookieOrBar(r) || isCake(r) || isPieOrCrisp(r) || isBread(r);
}

/**
 * Desserts and sweet bakes: cakes, cookies, pies, ice cream, puddings, and the sweet
 * breads people bake as a treat (muffins, banana bread, cinnamon rolls).
 */
export function isDessert(r: Recipe): boolean {
  if (has(r, 'dessert', 'desserts', 'sweets', 'treat')) return true;
  if (isMainByTag(r)) return false;
  const t = bakeTitle(r);
  if (SAVORY.test(t)) return false;
  // The bank tags no-bake only on desserts and sweet snacks.
  if (isNoBake(r)) return true;
  return SWEET_WORDS.test(t) || SWEET_BREAD.test(t) || COOKIE_WORDS.test(t) || CAKE_WORDS.test(t) || PIE_WORDS.test(t) || FRUIT_DESSERT.test(t);
}

/** Sweet breakfasts: not desserts, but where a sweet leftover (banana bread, a muffin) fits. */
const SWEET_BREAKFAST = /\b(french toast|pancakes?|waffles?|cr[eê]pes?|overnight oats|porridge|oatmeal|granola|parfaits?)\b/;

/** Desserts plus sweet breakfasts (French toast, pancakes, oatmeal). */
export function isSweet(r: Recipe): boolean {
  if (isDessert(r)) return true;
  if (isMainByTag(r)) return false;
  const t = bakeTitle(r);
  return SWEET_BREAKFAST.test(t) && !SAVORY.test(t);
}

/** Sides, snacks, desserts and bakes: part of a meal, between meals or a treat, not the meal itself. */
export function isSide(r: Recipe): boolean {
  return has(r, 'side', 'snack', 'dessert') || isDessert(r) || isBaking(r);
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

/** The day's meals: what Week plan plans and cooks are set for. Dessert is a treat on top. */
export type DayMeal = 'breakfast' | 'lunch' | 'dinner';
export const DAY_MEALS: DayMeal[] = ['breakfast', 'lunch', 'dinner'];
/** Tonight's meal chips: the day's meals and dessert. */
export type MealId = DayMeal | 'dessert';
export const MEALS: MealId[] = [...DAY_MEALS, 'dessert'];

/** The meal for this time of day: breakfast before 11 am, lunch before 3 pm, then dinner. */
export function mealAt(when: Date = new Date()): DayMeal {
  const h = when.getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : 'dinner';
}

/** Does the recipe suit this meal? Breakfasts are for breakfast; your own untagged recipes also count for lunch and dinner. */
export function fitsMeal(r: Recipe, meal: MealId): boolean {
  return meal === 'breakfast' ? isBreakfast(r) : meal === 'lunch' ? isLunch(r) : meal === 'dessert' ? isDessert(r) : isDinner(r);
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

/** Main-meal dish forms (soup, pasta…): not offered for dessert. */
const SAVORY_MEALS: MealId[] = ['breakfast', 'lunch', 'dinner'];

export interface RecipeType {
  id: RecipeTypeId;
  label: string;
  group: Group;
  test: (r: Recipe) => boolean;
  /** The meals this chip is offered with (Tonight's meal switch, Week plan's dinners). Missing = every meal. */
  meals?: MealId[];
}

export const RECIPE_TYPES: RecipeType[] = [
  { id: 'breakfast', label: 'Breakfast', group: 'meal', test: isBreakfast },
  { id: 'lunch', label: 'Lunch', group: 'meal', test: isLunch },
  { id: 'dinner', label: 'Dinner', group: 'meal', test: isDinner },
  { id: 'dessert', label: 'Dessert', group: 'meal', test: isDessert },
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
  // For babies 6 months and up who already eat solids, and the rest of the family (domain/baby.ts).
  // Not offered with Dessert: the rules leave out sweets and desserts.
  { id: 'baby-friendly', label: 'Baby-friendly', group: 'diet', meals: SAVORY_MEALS, test: isBabyFriendly },
  { id: 'soup', label: 'Soup & stew', group: 'dish', meals: SAVORY_MEALS, test: (r) => has(r, 'soup', 'stew') || /\b(soup|stew|chili|chowder|bisque|ramen|pho)\b/.test(text(r)) },
  { id: 'salad', label: 'Salad', group: 'dish', meals: SAVORY_MEALS, test: (r) => has(r, 'salad') || /\bsalad\b/.test(text(r)) },
  {
    id: 'pasta',
    label: 'Pasta & noodles',
    group: 'dish',
    meals: SAVORY_MEALS,
    // Not "macaroons" and "macarons".
    test: (r) => has(r, 'pasta', 'noodles') || /\b(?!macaroons?\b|macarons?\b)(pasta|spaghetti|penne|mac|macaroni|noodle|lasagna|ramen|linguine|fettuccine|orzo)\w*/.test(`${text(r)} ${ings(r).join(' ')}`),
  },
  { id: 'bowl', label: 'Bowl', group: 'dish', meals: SAVORY_MEALS, test: (r) => has(r, 'bowl', 'stir-fry') || /\b(bowl|stir[- ]fry|fried rice)\b/.test(text(r)) },
  {
    id: 'handheld',
    label: 'Sandwich, wrap & taco',
    group: 'dish',
    meals: SAVORY_MEALS,
    test: (r) => has(r, 'sandwich', 'wrap', 'tacos', 'burger') || /\b(sandwich|wrap|taco|burrito|quesadilla|burger|melt|pita|sub)\w*/.test(text(r)),
  },
  { id: 'seafood', label: 'Seafood', group: 'dish', meals: SAVORY_MEALS, test: (r) => has(r, 'seafood') || ings(r).some((n) => FISH.test(n)) },
  { id: 'cookies', label: 'Cookies & bars', group: 'dish', meals: ['dessert'], test: isCookieOrBar },
  { id: 'cakes', label: 'Cakes & cupcakes', group: 'dish', meals: ['dessert'], test: isCake },
  { id: 'pies', label: 'Pies, tarts & crisps', group: 'dish', meals: ['dessert'], test: isPieOrCrisp },
  { id: 'breads', label: 'Breads & muffins', group: 'dish', meals: ['breakfast', 'dessert'], test: isBread },
  { id: 'no-cook', label: 'No-cook', group: 'method', test: isNoCook },
  { id: 'no-bake', label: 'No-bake', group: 'method', meals: ['dessert'], test: isNoBake },
  { id: 'microwave', label: 'Microwave', group: 'method', test: isMicrowaveMeal },
];

const BY_ID = new Map(RECIPE_TYPES.map((t) => [t.id, t]));

/** Is this chip offered with this meal? Every chip is when no meal is picked ("Any"). */
export function typeFitsMeal(id: RecipeTypeId, meal: MealId | undefined): boolean {
  const meals = BY_ID.get(id)?.meals;
  return !meal || !meals || meals.includes(meal);
}

/** The picks that still make sense after switching meal: soup goes when you switch to Dessert. */
export function typesForMeal(ids: RecipeTypeId[] | undefined, meal: MealId | undefined): RecipeTypeId[] {
  return (ids ?? []).filter((id) => typeFitsMeal(id, meal));
}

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
  const picked = ids.map((id) => BY_ID.get(id)).filter((t): t is RecipeType => !!t);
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
