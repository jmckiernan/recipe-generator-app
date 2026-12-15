// Drinks: zero-proof drinks everywhere and, on the web, cocktails too. Off by
// default (Taste & settings → Drinks); the setting is kept on each device.
//
// Drinks are kept apart from food. state.tsx splits every recipe list with
// splitDrinks, so allRecipes (Tonight, the week plan, search, collections, meal
// prep...) never holds a drink. The Drinks screen and the recipe page show them.
//
// The phone app shows zero-proof drinks only, whatever the setting and wherever a
// drink came from: built in, imported, AI, or a household member's saved recipe.
// Cocktails live in src/data/cocktails.web.ts, which only the web build includes.
// The phone build gets src/data/cocktails.ts instead: no cocktails, and
// ALCOHOL_ALLOWED = false, so effectiveDrinks() turns "all" into "zero-proof".
//
// A drink counts as zero-proof only when it says so and nothing in it is, or
// stands in for, alcohol (hiddenAlcohol): no spirits, wine or beer, no bitters
// (about 45% alcohol), no "non-alcoholic" beer, wine or spirits (up to 0.5% in the
// US), and no cocktail name ("Virgin mojito").
//
// No nudges: nothing here reminds you about drinks, counts them or keeps totals.

import type { DrinkMethod, DrinksSetting, GlassId, InventoryItem, Profile, Recipe } from './types';
import { abvOf, alcoholIn, alcoholInTitle, barGeneric } from './bar';
import { itemFinder } from './inventory';
import { coreName } from './normalize';
import { classify, type GroupId } from './taxonomy';
import { isStapleCached, listKey, recipeViolates } from './recipeFacts';
import { displayAmount, type UnitSystem } from './units';
import { formatQty, parseNum } from './scale';
import { t, type TKey } from '../i18n';

const lower = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// ---- Which recipes are drinks ----

/** Tags that make a recipe a drink on their own. */
const DRINK_TAGS = new Set([
  'cocktail', 'cocktails', 'mocktail', 'mocktails', 'zero-proof', 'zero proof', 'mixed drink', 'mixed drinks',
  'coctel', 'cóctel', 'cocteles', 'cócteles', 'coctelería', 'cocteleria',
]);
/** Tags that say a drink has no alcohol. */
const ZERO_TAGS = new Set([
  'zero-proof', 'zero proof', 'mocktail', 'mocktails', 'non-alcoholic', 'nonalcoholic', 'alcohol-free', 'alcohol free', 'sin alcohol', 'virgin',
]);

/** Foods that make a recipe a dish, whatever else is in it ("Chicken marsala", "Penne alla vodka"). */
const SOLID: ReadonlySet<GroupId> = new Set<GroupId>([
  'poultry', 'beef_pork', 'sausages', 'seafood', 'deli', 'cheese', 'bread', 'tortillas', 'pastries', 'grains', 'baking',
  'dumplings', 'frozen_meals', 'frozen_sides', 'nuts', 'chips', 'leftovers',
]);

const ICE_WORD = String.raw`ice\b(?![- ]?cream)`;
/** Steps that mix a drink: "shake with ice", "strain into a glass", "top with soda". */
const MIXING = new RegExp(
  [
    String.raw`\b(?:shake|shaken|stir|stirred|muddle|build)\b[^.!?\n]{0,60}\b${ICE_WORD}`,
    String.raw`\b(?:over|with|on|fill(?:ed)? with) (?:crushed |cracked |fresh |plenty of |lots of )?${ICE_WORD}`,
    String.raw`\bon the rocks\b`,
    String.raw`\bstrain (?:it )?(?:in)?to (?:a|the|your|two|chilled)\b`,
    String.raw`\b(?:cocktail )?shaker\b`,
    String.raw`\btop (?:it )?(?:off |up )?with (?:\w+ )?(?:soda|club soda|sparkling|tonic|ginger beer|ginger ale|prosecco|champagne|cola|seltzer|lemonade)`,
    String.raw`\b(?:coupe|highball|rocks glass|collins glass|martini glass|margarita glass|wine glass|champagne flute|copper mug|julep cup)\b`,
  ].join('|'),
);

/** Ice. */
const ICE = /^(?:crushed |cracked |cubed |pebble |fresh )?ice(?: cubes?)?$/;
/** Ice and plain water are never something you need to have. */
const ICE_OR_WATER = /^(?:crushed |cracked |cubed |pebble |fresh )?ice(?: cubes?)?$|^(?:cold |hot |boiling |filtered |still )?water$/;

/** A recipe with alcohol, no dish foods, and steps that mix a drink: an imported cocktail. */
function looksLikeCocktail(r: Recipe): boolean {
  if (r.ingredients.length === 0 || r.ingredients.length > 14) return false;
  if (!r.ingredients.some((i) => abvOf(i.name) > 0)) return false;
  if (r.ingredients.some((i) => SOLID.has(classify(i.name)))) return false;
  return MIXING.test([r.title, ...r.steps].join('\n').toLowerCase());
}

const drinkCache = new WeakMap<Recipe, boolean>();

/**
 * Is this a drink? Built-in and bank recipes say so (a `drink` block). Imported,
 * AI and your own recipes also count when tagged as a cocktail or mocktail, or
 * when they look like a cocktail; a "Drinks" tag alone doesn't make a smoothie a drink.
 */
export function isDrink(r: Recipe): boolean {
  let v = drinkCache.get(r);
  if (v === undefined) {
    v =
      !!r.drink ||
      (r.source !== 'bank' && r.source !== 'builtin' && (r.tags.some((tag) => DRINK_TAGS.has(lower(tag))) || looksLikeCocktail(r)));
    drinkCache.set(r, v);
  }
  return v;
}

/** The drink says it has no alcohol (its `drink` block, or a mocktail / zero-proof tag). */
export function claimsZeroProof(r: Recipe): boolean {
  if (r.drink) return r.drink.zeroProof;
  return r.tags.some((tag) => ZERO_TAGS.has(lower(tag)));
}

/**
 * The first thing in a drink that is, or stands in for, alcohol: an ingredient,
 * a word in its name, steps or notes. Undefined when there's none.
 */
export function hiddenAlcohol(r: Recipe): string | undefined {
  for (const ing of r.ingredients) {
    for (const text of [ing.name, ing.product, ing.amount, ...(ing.contains ?? [])]) {
      const hit = text ? alcoholIn(text) : undefined;
      if (hit) return hit;
    }
  }
  const inTitle = alcoholInTitle(r.title);
  if (inTitle) return inTitle;
  const rest = [...r.steps, r.notes, r.why, r.drink?.garnish, ...(r.addOns ?? []).flatMap((a) => [a.name, a.note])];
  for (const text of rest) {
    const hit = text ? alcoholIn(text) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

const zeroCache = new WeakMap<Recipe, boolean>();

/** Zero-proof: says so, and hiddenAlcohol finds nothing. The only drinks the phone app shows. */
export function isZeroProof(r: Recipe): boolean {
  let v = zeroCache.get(r);
  if (v === undefined) zeroCache.set(r, (v = claimsZeroProof(r) && !hiddenAlcohol(r)));
  return v;
}

// ---- The setting ----

/**
 * The setting in effect. Missing = off. "all" needs a build that may show alcohol
 * (the web); anywhere else it means zero-proof only.
 */
export function effectiveDrinks(setting: DrinksSetting | undefined, alcoholAllowed: boolean): DrinksSetting {
  if (setting === 'all') return alcoholAllowed ? 'all' : 'zero-proof';
  return setting === 'zero-proof' ? 'zero-proof' : 'off';
}

/** Can this drink be shown under the setting in effect (from effectiveDrinks)? */
export function drinkVisible(r: Recipe, setting: DrinksSetting): boolean {
  if (setting === 'off') return false;
  return setting === 'all' || isZeroProof(r);
}

/** Food and drinks apart. Order is kept. */
export function splitDrinks(recipes: Recipe[]): { food: Recipe[]; drinks: Recipe[] } {
  const food: Recipe[] = [];
  const drinks: Recipe[] = [];
  for (const r of recipes) (isDrink(r) ? drinks : food).push(r);
  return { food, drinks };
}

/** The cocktails whose zero-proof version is this drink (web only: elsewhere there are no cocktails). */
export function cocktailsFor(drinkId: string, cocktails: Recipe[]): Recipe[] {
  return cocktails.filter((c) => c.drink?.zeroProofVersion === drinkId);
}

/** "en-US" → "US". Undefined when the locale names no region. */
export function regionOf(locale: string | undefined): string | undefined {
  const parts = (locale ?? '').replace(/_/g, '-').split('-');
  return parts.slice(1).find((p) => /^[A-Za-z]{2}$/.test(p))?.toUpperCase();
}

// ---- Amounts ----

const Q = String.raw`(?:\d+\s+\d+\/\d+|\d+\s*[½⅓⅔¼¾⅛⅜⅝⅞]|\d+\/\d+|[½⅓⅔¼¾⅛⅜⅝⅞]|\d+(?:\.\d+)?)`;
const UNIT = String.raw`fl\.?\s?oz\.?|fluid ounces?|ounces?|oz\.?|ml|millilit(?:er|re)s?|cl|centilit(?:er|re)s?|l|lit(?:er|re)s?|dash(?:es)?|drops?|bar ?spoons?|tsps?\.?|teaspoons?|tbsps?\.?|tablespoons?|cups?|splash(?:es)?|shots?|pints?|bottles?|cans?|parts?`;
const MEASURE = new RegExp(String.raw`^\s*(${Q})(?:\s*(?:-|–|to)\s*(${Q}))?\s*(${UNIT})(?![a-z])(.*)$`, 'i');

type BarUnit = 'oz' | 'ml' | 'cl' | 'l' | 'dash' | 'drop' | 'barspoon' | 'tsp' | 'tbsp' | 'cup' | 'splash' | 'shot' | 'pint' | 'bottle' | 'can' | 'part';

function unitOf(word: string): BarUnit {
  const w = word.toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
  if (/^(fl\.? ?oz|fluid ounces?|ounces?|oz)$/.test(w)) return 'oz';
  if (/^(ml|millilit)/.test(w)) return 'ml';
  if (/^(cl|centilit)/.test(w)) return 'cl';
  if (/^(l|lit)/.test(w)) return 'l';
  if (/^dash/.test(w)) return 'dash';
  if (/^drop/.test(w)) return 'drop';
  if (/^bar ?spoon/.test(w)) return 'barspoon';
  if (/^(tsp|teaspoon)/.test(w)) return 'tsp';
  if (/^(tbsp|tablespoon)/.test(w)) return 'tbsp';
  if (/^cup/.test(w)) return 'cup';
  if (/^splash/.test(w)) return 'splash';
  if (/^shot/.test(w)) return 'shot';
  if (/^pint/.test(w)) return 'pint';
  if (/^bottle/.test(w)) return 'bottle';
  if (/^can/.test(w)) return 'can';
  return 'part';
}

const num = (s: string) => parseNum(s.replace(/(\d)\s+(?=[½⅓⅔¼¾⅛⅜⅝⅞])/, '$1'));

/** Real millilitres in one of each unit, for working out strength. */
const ML: Partial<Record<BarUnit, number>> = {
  oz: 29.5735, ml: 1, cl: 10, l: 1000, dash: 0.8, drop: 0.05, barspoon: 5, tsp: 4.929, tbsp: 14.787, cup: 236.588, splash: 7.5, shot: 44.36, pint: 473.18, can: 355,
};

/** Millilitres in an amount ("¾ oz", "2 dashes", "1 cup"); a range counts as its middle. Undefined when it isn't a measure. */
export function amountMl(amount: string | undefined, name = ''): number | undefined {
  const m = amount?.match(MEASURE);
  if (!m) return undefined;
  const unit = unitOf(m[3]);
  const per = unit === 'bottle' ? (abvOf(name) >= 0.1 ? 750 : 355) : ML[unit];
  if (per === undefined) return undefined;
  const values = (m[2] ? [m[1], m[2]] : [m[1]]).map(num);
  if (values.some((v) => !Number.isFinite(v))) return undefined;
  return (values.reduce((a, b) => a + b, 0) / values.length) * per;
}

// ---- Strength ----

/** Grams of alcohol in a millilitre of pure alcohol. */
const ETHANOL_G_PER_ML = 0.789;
/** A US standard drink: 14 grams of alcohol. */
export const STANDARD_DRINK_G = 14;
/** Water from the ice, as a share of what goes in. Rough figures for a well-made drink. */
const DILUTION: Record<DrinkMethod, number> = { shake: 0.5, stir: 0.4, build: 0.2, blend: 0.6, hot: 0 };

export interface DrinkStrength {
  /** Grams of alcohol in one serving. */
  grams: number;
  /** US standard drinks (14 g of alcohol) in one serving. */
  standardDrinks: number;
  /** Alcohol by volume once mixed with ice, roughly (0.2 = 20%). */
  abv: number;
}

/** How strong one serving is. Undefined for a drink without alcohol, or one whose amounts can't be read. */
export function drinkStrength(r: Recipe): DrinkStrength | undefined {
  let alcoholMl = 0;
  let totalMl = 0;
  for (const ing of r.ingredients) {
    if (ing.optional) continue;
    const ml = amountMl(ing.amount, ing.name);
    if (ml === undefined) continue;
    // Ice blended into a drink is covered by the dilution figure.
    if (!ICE.test(lower(ing.name))) totalMl += ml;
    alcoholMl += ml * abvOf(ing.name);
  }
  if (alcoholMl <= 0 || totalMl <= 0) return undefined;
  const servings = Math.max(1, r.servings ?? 1);
  const grams = (alcoholMl * ETHANOL_G_PER_ML) / servings;
  const mixed = totalMl * (1 + DILUTION[r.drink?.method ?? 'build']);
  return { grams, standardDrinks: grams / STANDARD_DRINK_G, abv: alcoholMl / mixed };
}

/** 1.43 → "1.4", 2.04 → "2". */
export const oneDecimal = (n: number): string => String(Math.round(n * 10) / 10);

// ---- Bar measures ----

/**
 * Bartender millilitres: 1 oz = 30 ml, so ¾ oz is 22.5 ml. Cups, pints and litres
 * go through the kitchen converter instead, which knows ½ cup of sugar is 100 g.
 */
const BAR_ML: Partial<Record<BarUnit, number>> = { oz: 30, ml: 1, cl: 10, shot: 45 };

const quarter = (v: number) => Math.max(0.25, Math.round(v * 4) / 4);
function metricMl(ml: number): number {
  if (ml < 100) return Math.max(2.5, Math.round(ml / 2.5) * 2.5);
  if (ml < 500) return Math.round(ml / 5) * 5;
  return Math.round(ml / 25) * 25;
}

const unitWord = (key: 'cup' | 'dash' | 'drop' | 'barspoon' | 'splash', n: number) => t(`drinks.units.${key}`, { count: n > 1 ? 2 : 1 });

/** Liquid amounts in bar units: ounces in quarters (cups from 8 oz), or millilitres (litres from 1000). */
function barVolume(ml: number[], system: UnitSystem): string {
  if (system === 'metric') {
    if (Math.max(...ml) >= 1000) return `${ml.map((v) => String(Math.round(v / 100) / 10)).join('–')} L`;
    return `${ml.map((v) => String(metricMl(v))).join('–')} ml`;
  }
  const oz = ml.map((v) => v / 30);
  if (Math.max(...oz) >= 8) {
    const cups = oz.map((v) => quarter(v / 8));
    return `${cups.map(formatQty).join('–')} ${unitWord('cup', cups[cups.length - 1])}`;
  }
  return `${oz.map((v) => formatQty(quarter(v))).join('–')} oz`;
}

/**
 * An amount as it reads at the bar, scaled by `factor`: "¾ oz" in US units or
 * "22.5 ml" in metric (1 oz = 30 ml), dashes and barspoons as counts. Other
 * amounts ("8 leaves", "1 tsp", "½ cup sugar", "1 bottle") go through the kitchen converter.
 */
export function barAmount(amount: string | undefined, food: string, factor: number, system: UnitSystem): string {
  if (!amount) return '';
  const m = amount.match(MEASURE);
  if (!m) return displayAmount(amount, food, factor, system);
  const unit = unitOf(m[3]);
  const values = (m[2] ? [m[1], m[2]] : [m[1]]).map((v) => num(v) * factor);
  if (values.some((v) => !Number.isFinite(v))) return amount;
  const rest = m[4] ?? '';
  const perMl = BAR_ML[unit];
  if (perMl !== undefined) return `${barVolume(values.map((v) => v * perMl), system)}${rest}`;
  switch (unit) {
    case 'dash':
    case 'drop': {
      const n = values.map((v) => Math.max(1, Math.round(v)));
      return `${n.join('–')} ${unitWord(unit, n[n.length - 1])}${rest}`;
    }
    case 'barspoon':
    case 'splash': {
      const n = values.map((v) => Math.max(0.5, Math.round(v * 2) / 2));
      return `${n.map(formatQty).join('–')} ${unitWord(unit, n[n.length - 1])}${rest}`;
    }
    default:
      // Spoons, cups, bottles, cans and parts: the kitchen converter scales and words them.
      return displayAmount(amount, food, factor, system);
  }
}

/**
 * An ingredient's amount in two parts: the measure, shown before the name, and the
 * rest, shown after it. "1 oz, fresh" → ["1 oz", ", fresh"]; "for the rim" → [undefined, ", for the rim"].
 */
export function splitAmount(amount: string | undefined): [string | undefined, string] {
  if (!amount?.trim()) return [undefined, ''];
  if (!/^\s*[\d½⅓⅔¼¾⅛⅜⅝⅞]/.test(amount)) return [undefined, `, ${amount.trim()}`];
  const i = amount.indexOf(', ');
  return i > 0 ? [amount.slice(0, i), amount.slice(i)] : [amount, ''];
}

// ---- What you can make ----

/** Names that mean the same bottle or mixer. */
const SAME: string[][] = [
  ['soda water', 'club soda', 'sparkling water', 'seltzer', 'seltzer water', 'sparkling mineral water', 'mineral water', 'carbonated water'],
  ['tonic water', 'tonic'],
  ['sparkling wine', 'prosecco', 'champagne', 'cava', 'crémant', 'cremant'],
  ['agave syrup', 'agave nectar', 'agave'],
  ['heavy cream', 'whipping cream', 'heavy whipping cream'],
  ['espresso', 'espresso coffee', 'strong coffee'],
];

/** What you can make yourself: any one list of ingredients works. */
const MAKE_FROM: [RegExp, (m: RegExpMatchArray) => string[][]][] = [
  [/^(?:simple|plain|rich simple|sugar) syrup$/, () => [['sugar']]],
  [/^(?:demerara|brown sugar|turbinado|raw sugar) syrup$/, () => [['demerara sugar'], ['brown sugar'], ['turbinado sugar'], ['sugar']]],
  [/^honey syrup$/, () => [['honey']]],
  [/^honey[- ]ginger syrup$/, () => [['honey', 'ginger']]],
  [/^ginger syrup$/, () => [['ginger', 'sugar']]],
  [/^(raspberry|strawberry|blackberry|blueberry) syrup$/, (m) => [[m[1], 'sugar']]],
  [/^grenadine$/, () => [['pomegranate juice', 'sugar']]],
  [/^(?:fresh )?(lime|lemon|orange|grapefruit|blood orange) juice$/, (m) => [[m[1]]]],
];

/**
 * "Do I have this?" for drinks. Like the food matcher, plus what a bar needs:
 * brand names, either way round ("Cointreau" is orange liqueur, and a recipe's
 * "triple sec" is too), mixers that are the same thing (club soda, seltzer), and
 * what you can make (simple syrup from sugar, lime juice from limes). Plain water,
 * ice and your staples always count as had; staples never cover a mixer ("water"
 * isn't tonic water).
 */
export function drinkHave(
  inventory: InventoryItem[],
  staples: string[],
  today: Date = new Date(),
): (name: string) => boolean {
  // Each bottle also answers to the generic name of its brand.
  const aliases = inventory.flatMap((i) => {
    const g = barGeneric(i.name);
    return g && g !== lower(i.name) ? [{ ...i, name: g, group: undefined }] : [];
  });
  const find = itemFinder([...inventory, ...aliases], today);
  const key = listKey(staples);
  const direct = (n: string) => (!/\S\s+water$/.test(lower(n)) && isStapleCached(n, staples, key)) || !!find(n);
  const memo = new Map<string, boolean>();
  return (name) => {
    const n = lower(name);
    let v = memo.get(n);
    if (v !== undefined) return v;
    const generic = barGeneric(n);
    v =
      ICE_OR_WATER.test(n) ||
      direct(n) ||
      (!!generic && generic !== n && direct(generic)) ||
      (SAME.find((s) => s.includes(n)) ?? []).some((other) => other !== n && direct(other)) ||
      MAKE_FROM.some(([re, make]) => {
        const m = n.match(re);
        return !!m && make(m).some((all) => all.every(direct));
      });
    memo.set(n, v);
    return v;
  };
}

export interface DrinkMatch {
  recipe: Recipe;
  have: string[];
  missing: string[];
}

export interface DrinkShelf {
  /** Everything's here. */
  makeNow: DrinkMatch[];
  /** One thing short. */
  oneAway: DrinkMatch[];
  /** The one thing to buy that opens up the most drinks, most first. Never alcohol: the app doesn't nudge anyone to buy it. */
  unlocks: { ingredient: string; drinks: Recipe[] }[];
  /** Every drink, by title. */
  all: Recipe[];
}

/** What you can make now, what's one thing away, and what to buy. Drinks with an allergen are left out of everything. */
export function drinkShelf(
  drinks: Recipe[],
  inventory: InventoryItem[],
  profile: Pick<Profile, 'staples' | 'allergies'>,
  today: Date = new Date(),
): DrinkShelf {
  const has = drinkHave(inventory, profile.staples, today);
  const allergyKey = listKey(profile.allergies);
  const makeNow: DrinkMatch[] = [];
  const oneAway: DrinkMatch[] = [];
  const unlock = new Map<string, { ingredient: string; drinks: Recipe[] }>();
  const all: Recipe[] = [];
  for (const recipe of drinks) {
    if (recipeViolates(recipe, profile.allergies, allergyKey)) continue;
    all.push(recipe);
    const needed = [...new Set(recipe.ingredients.filter((i) => !i.optional).map((i) => i.name))];
    const have = needed.filter(has);
    const missing = needed.filter((n) => !has(n));
    if (missing.length === 0) makeNow.push({ recipe, have, missing });
    else if (missing.length === 1 && needed.length > 1) {
      oneAway.push({ recipe, have, missing });
      if (alcoholIn(missing[0])) continue;
      const k = coreName(missing[0]);
      const entry = unlock.get(k) ?? { ingredient: missing[0], drinks: [] };
      entry.drinks.push(recipe);
      unlock.set(k, entry);
    }
  }
  const byTitle = (a: DrinkMatch, b: DrinkMatch) => a.recipe.title.localeCompare(b.recipe.title);
  return {
    makeNow: makeNow.sort(byTitle),
    oneAway: oneAway.sort(byTitle),
    unlocks: [...unlock.values()].sort((a, b) => b.drinks.length - a.drinks.length || a.ingredient.localeCompare(b.ingredient)),
    all: all.sort((a, b) => a.title.localeCompare(b.title)),
  };
}

// ---- Labels ----

const camel = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

/** "Tall glass" / "Vaso alto". */
export const glassLabel = (g: GlassId): string => t(`drinks.glass.${camel(g)}` as TKey);
/** "Shaken" / "Agitado". */
export const methodLabel = (m: DrinkMethod): string => t(`drinks.method.${m}` as TKey);
