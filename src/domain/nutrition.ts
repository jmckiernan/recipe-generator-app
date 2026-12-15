// Rough per-serving nutrition (feature: nutrition & macros).
// Each entry is what one serving gets when a recipe uses "all" of a typical unit.
// Good for comparing dishes and versions; not a medical-grade tracker.

import type { Goal, Recipe, RecipeIngredient, Style, UseAmount } from './types';
import { coreName, ingredientMatches, normalizeName, own } from './normalize';
import { memoString } from './memo';

export interface Macros {
  kcal: number;
  protein: number; // grams
  carbs: number;
  fat: number;
}

//                         kcal  P   C   F
// Meat, fish, eggs, beans and dairy are set from the recipe bank's worked-out nutrition
// (908 dishes): what a dish's main protein typically gives each serving. That keeps the
// estimate's "30 g or more" in line with the real numbers for recipes that have none.
const M: Record<string, [number, number, number, number]> = {
  butter: [100, 0, 0, 11], 'olive oil': [120, 0, 0, 14], 'vegetable oil': [120, 0, 0, 14],
  cream: [200, 1, 2, 21], 'heavy cream': [200, 1, 2, 21], 'greek yogurt': [100, 17, 6, 0],
  yogurt: [80, 5, 9, 2], 'sour cream': [120, 1, 2, 12], mayo: [180, 0, 0, 20], mayonnaise: [180, 0, 0, 20],
  cheese: [220, 14, 1, 18], cheddar: [220, 14, 1, 18], mozzarella: [170, 13, 1, 12],
  parmesan: [110, 10, 1, 7], 'cream cheese': [200, 4, 2, 20], 'cottage cheese': [110, 13, 4, 5],
  egg: [180, 16, 1, 12], 'egg white': [35, 7, 0, 0], milk: [120, 8, 12, 5],
  chicken: [190, 30, 0, 7], 'chicken thigh': [245, 29, 0, 14], 'chicken breast': [150, 28, 0, 3],
  turkey: [190, 30, 2, 6], 'ground turkey': [185, 22, 0, 10], 'ground beef': [265, 21, 0, 20],
  beef: [335, 30, 0, 23], steak: [320, 32, 0, 21], sausage: [400, 18, 2, 35],
  'chicken sausage': [220, 18, 3, 14], bacon: [220, 15, 0, 17], 'turkey bacon': [100, 10, 1, 6],
  shrimp: [110, 22, 1, 2], salmon: [275, 29, 0, 17], tofu: [120, 13, 3, 7],
  'black bean': [95, 6, 17, 0], chickpea: [210, 11, 35, 3], lentil: [165, 13, 29, 1],
  pasta: [400, 14, 80, 2], orzo: [400, 14, 80, 2], noodle: [380, 12, 76, 3], 'whole-wheat pasta': [360, 15, 74, 3], rice: [340, 7, 75, 1],
  'brown rice': [320, 7, 67, 3], 'cauliflower rice': [40, 3, 8, 0], quinoa: [300, 11, 54, 5],
  bread: [160, 6, 30, 2], 'whole-grain bread': [140, 7, 24, 2], tortilla: [210, 6, 35, 5],
  'low-carb tortilla': [90, 8, 18, 3], bun: [200, 7, 37, 3], potato: [220, 5, 50, 0],
  'sweet potato': [180, 4, 41, 0], avocado: [160, 2, 9, 15], granola: [200, 5, 30, 8],
  'peanut butter': [190, 8, 7, 16], honey: [60, 0, 17, 0], banana: [105, 1, 27, 0],
  orange: [60, 1, 15, 0], berry: [40, 1, 10, 0], tomato: [25, 1, 5, 0], onion: [30, 1, 7, 0],
  'bell pepper': [25, 1, 6, 0], spinach: [10, 1, 1, 0], lettuce: [10, 1, 2, 0], arugula: [5, 1, 1, 0],
  broccoli: [35, 3, 7, 0], cucumber: [10, 0, 2, 0], mushroom: [15, 2, 2, 0], carrot: [25, 1, 6, 0],
  salsa: [15, 1, 3, 0], dressing: [120, 0, 3, 12], flour: [110, 3, 23, 0], sugar: [50, 0, 13, 0],
  'soy sauce': [10, 1, 1, 0], pickle: [5, 0, 1, 0], tostada: [60, 1, 8, 3], lime: [10, 0, 3, 0],
  lemon: [10, 0, 3, 0], garlic: [5, 0, 1, 0],
  // Store-meal products, per serving of a whole package split across the meal.
  pesto: [220, 3, 3, 22], 'curry sauce': [110, 1, 9, 8], 'simmer sauce': [120, 2, 9, 8], 'satay sauce': [180, 5, 12, 13],
  marinara: [60, 2, 9, 2], 'orange chicken': [420, 22, 40, 18], 'fried rice': [280, 6, 52, 5], potsticker: [300, 12, 36, 12],
  mandu: [300, 12, 36, 12], gnocchi: [230, 3, 38, 7], 'pizza dough': [330, 10, 62, 4], naan: [260, 8, 44, 6],
  'carne asada': [330, 34, 4, 19], 'carne asada autentica': [330, 34, 4, 19], 'rotisserie chicken': [300, 40, 0, 15], 'italian sausage': [380, 17, 2, 33],
  // More protein foods, so pork, fish, beans and nuts aren't counted as "a vegetable".
  pork: [240, 27, 0, 14], 'pork tenderloin': [190, 34, 0, 5], 'pork chop': [250, 34, 0, 13], 'pork shoulder': [290, 26, 0, 20],
  'pork belly': [590, 11, 0, 60], 'ground pork': [250, 19, 0, 19], ham: [90, 12, 2, 4], lamb: [320, 27, 0, 23],
  'chicken wing': [345, 29, 0, 24], 'chicken drumstick': [230, 26, 0, 13], 'turkey breast': [135, 28, 0, 2],
  'turkey sausage': [200, 18, 2, 13], chorizo: [450, 24, 2, 38], pepperoni: [140, 6, 0, 13], prosciutto: [140, 14, 0, 9],
  salami: [200, 12, 1, 16], pancetta: [200, 12, 1, 16], bratwurst: [300, 13, 2, 26], meatball: [300, 20, 10, 20],
  cod: [120, 26, 0, 1], tilapia: [130, 26, 0, 2], halibut: [140, 28, 0, 3], haddock: [120, 26, 0, 1], catfish: [170, 24, 0, 8],
  trout: [170, 26, 0, 7], 'mahi-mahi': [120, 26, 0, 1], fish: [150, 26, 0, 5], 'white fish': [120, 26, 0, 1],
  tuna: [95, 20, 0, 1], 'tuna steak': [135, 30, 0, 2], sardine: [190, 22, 0, 11], 'smoked salmon': [100, 16, 0, 4],
  crab: [90, 18, 0, 2], 'imitation crab': [80, 7, 12, 0], scallop: [105, 18, 5, 1], mussel: [150, 20, 6, 4], clam: [130, 22, 5, 2],
  tempeh: [150, 14, 6, 8], seitan: [120, 24, 5, 1], edamame: [125, 11, 9, 5],
  bean: [95, 6, 17, 0], 'white bean': [95, 6, 17, 0], 'black-eyed pea': [100, 6, 18, 0], 'split pea': [170, 12, 30, 1], pea: [60, 4, 10, 0],
  paneer: [255, 16, 3, 20], halloumi: [330, 22, 2, 26], ricotta: [110, 8, 3, 7], feta: [150, 8, 2, 12], skyr: [100, 17, 6, 0],
  'monterey jack': [210, 13, 0, 17], pecorino: [110, 10, 1, 7],
  'protein powder': [120, 24, 3, 2], 'whey protein': [120, 24, 3, 2], 'egg yolk': [55, 3, 0, 5],
  peanut: [170, 7, 5, 14], almond: [170, 6, 6, 15], cashew: [160, 5, 9, 12], walnut: [185, 4, 4, 18], 'almond butter': [190, 7, 6, 17],
  tahini: [180, 5, 6, 16], hummus: [100, 4, 8, 6], oat: [150, 5, 27, 3], oatmeal: [150, 5, 27, 3], 'coconut milk': [220, 2, 3, 24],
  spaghetti: [400, 14, 80, 2], penne: [400, 14, 80, 2], rigatoni: [400, 14, 80, 2], linguine: [400, 14, 80, 2],
  fettuccine: [400, 14, 80, 2], macaroni: [400, 14, 80, 2], tortellini: [350, 15, 50, 10], ravioli: [350, 15, 45, 12],
  'chickpea pasta': [380, 22, 64, 6], 'lentil pasta': [380, 26, 60, 2], 'protein pasta': [400, 25, 70, 3],
  // Names that would otherwise borrow a protein food's numbers ("egg noodle" isn't egg, "bean sprout" isn't beans).
  'egg noodle': [380, 14, 72, 4], 'butter bean': [95, 6, 17, 0], 'bean sprout': [15, 2, 3, 0], 'vanilla bean': [5, 0, 1, 0],
  'coffee bean': [5, 0, 1, 0], 'green bean': [30, 2, 7, 0], 'string bean': [30, 2, 7, 0], 'wax bean': [30, 2, 7, 0],
  'steak sauce': [15, 0, 3, 0], 'peanut oil': [120, 0, 0, 14], 'clam juice': [5, 1, 0, 0], stock: [10, 1, 1, 0], broth: [10, 1, 1, 0],
  bouillon: [10, 1, 1, 0], 'bouillon cube': [10, 1, 1, 0], paste: [15, 1, 2, 0], wrapper: [90, 3, 18, 0],
  'silken tofu': [60, 5, 3, 3], kielbasa: [300, 13, 3, 26], 'hot dog': [180, 7, 2, 16], 'chuck roast': [335, 30, 0, 23],
  'stew meat': [335, 30, 0, 23], sirloin: [320, 32, 0, 21], rib: [330, 24, 0, 25],
};

/** Typical numbers for anything not in the table (a vegetable, a spice). */
const OTHER: [number, number, number, number] = [40, 1, 6, 1];

const USE_FACTOR: Record<UseAmount, number> = { all: 1, half: 0.5, some: 0.35 };

const KEYS = Object.keys(M);
/** Each entry with the name matching sees ("egg white" matches as "egg"). */
let keyCores: [string, string][] | undefined;

/**
 * The table entry an ingredient uses: its own name, or one it ends with ("liquid egg
 * whites" → egg white, before the "white" is dropped), else the most specific entry it
 * matches ("bone-in chicken thigh" → chicken thigh, not chicken). Between two one-word
 * entries the last word wins, since "X Y" is a kind of Y ("turkey stock" is stock).
 * Undefined when nothing matches. Cached per name.
 */
export const macroKey = memoString((name: string): string | undefined => {
  const raw = normalizeName(name);
  if (own(M, raw)) return raw;
  let best: string | undefined;
  for (const k of KEYS) if (k.includes(' ') && raw.endsWith(` ${k}`) && k.length > (best?.length ?? 0)) best = k;
  if (best) return best;
  const n = coreName(name);
  if (own(M, n)) return n;
  const head = n.split(' ').pop();
  let bestRank = -1;
  keyCores ??= KEYS.map((k) => [k, coreName(k)]);
  for (const [k, core] of keyCores) {
    if (!ingredientMatches(n, k)) continue;
    const rank = core.split(' ').length * 2 + (core === head ? 1 : 0);
    if (rank > bestRank) {
      best = k;
      bestRank = rank;
    }
  }
  return best;
});

function lookup(name: string): [number, number, number, number] {
  const key = macroKey(name);
  return key ? M[key] : OTHER;
}

// ---- Protein foods, from the amount ----
// "All / half / some" says how much of your pack a recipe uses, not how much lands on
// each plate: "1 lb shrimp" for 2 and for 6 are both "all". When a recipe says how
// much ("1 lb", "1½ cups, shredded", "4 large") and how many it serves, meat, fish,
// eggs, beans, tofu and dairy are worked out from the amount instead.

type Per100 = [number, number, number, number];
interface Portion {
  /** kcal, protein, carbs, fat in 100 g as usually bought (raw meat, canned beans, dry lentils). */
  base: Per100;
  /** In 100 g cooked ("cooked chicken", "rotisserie", "canned lentils"). */
  cooked?: Per100;
  /** In 100 g dried ("dried black beans"). */
  dry?: Per100;
  /** Grams in a cup (a tablespoon is 1/16). */
  cup?: number;
  /** Grams in a cup once cooked, when that differs (rice, pasta). */
  cookedCup?: number;
  /** Grams in one: an egg, a breast, a fillet, a link, a slice, a scoop. */
  each?: number;
  /** Grams in a can, block or package. */
  pack?: number;
  /** Share of a can's weight left once drained ("2 cans (15 oz each), drained"). */
  drained?: number;
  /** Share of the weight that's eaten when it's bone-in. */
  bone?: number;
}

const COOKED_MEAT: Pick<Portion, 'cup'> = { cup: 140 };
const BEANS: Portion = { base: [125, 7.5, 22, 0.5], dry: [340, 22, 62, 1.5], cup: 170, pack: 250, drained: 0.6 };
const CHEESE: Portion = { base: [400, 25, 1.5, 33], cup: 113, each: 21 };
const YOGURT: Portion = { base: [70, 10, 4, 2], cup: 245, pack: 170 };

const PORTIONS: Record<string, Portion> = {
  'chicken breast': { base: [120, 22.5, 0, 2.6], cooked: [165, 31, 0, 3.6], each: 225, ...COOKED_MEAT },
  'chicken thigh': { base: [145, 19.5, 0, 7], cooked: [190, 25, 0, 9], each: 115, bone: 0.65, ...COOKED_MEAT },
  chicken: { base: [145, 21, 0, 6], cooked: [190, 29, 0, 7.5], bone: 0.6, ...COOKED_MEAT },
  'rotisserie chicken': { base: [190, 27, 0, 9], each: 500, ...COOKED_MEAT },
  'chicken drumstick': { base: [125, 13.5, 0, 7.5], each: 110 },
  'chicken wing': { base: [150, 13, 0, 10], each: 45 },
  turkey: { base: [130, 21, 0, 4], cooked: [150, 28.5, 0, 3], each: 28, ...COOKED_MEAT },
  'turkey breast': { base: [115, 23.5, 0, 1.5], cooked: [150, 30, 0, 2], each: 28, ...COOKED_MEAT },
  'ground turkey': { base: [150, 18.7, 0, 8.3] },
  'ground beef': { base: [215, 18.6, 0, 15] },
  beef: { base: [180, 20, 0, 11], cooked: [250, 28, 0, 15], ...COOKED_MEAT },
  'chuck roast': { base: [190, 19, 0, 12], cooked: [250, 28, 0, 15], ...COOKED_MEAT },
  'stew meat': { base: [180, 20, 0, 11] },
  sirloin: { base: [160, 21, 0, 8], each: 250 },
  rib: { base: [180, 10, 0, 15] },
  steak: { base: [180, 21, 0, 10], cooked: [240, 29, 0, 13], each: 250, ...COOKED_MEAT },
  pork: { base: [170, 20, 0, 10], cooked: [240, 27, 0, 14], ...COOKED_MEAT },
  'pork tenderloin': { base: [120, 21, 0, 3.5], each: 450 },
  'pork chop': { base: [145, 21, 0, 6], each: 170, bone: 0.8 },
  'pork shoulder': { base: [190, 17, 0, 13], cooked: [270, 25, 0, 18], ...COOKED_MEAT },
  'ground pork': { base: [263, 17, 0, 21] },
  ham: { base: [145, 21, 1.5, 6], each: 28, ...COOKED_MEAT },
  bacon: { base: [160, 12, 0.5, 12], each: 28 },
  'turkey bacon': { base: [226, 17, 2, 16], each: 14 },
  sausage: { base: [300, 14, 1, 27], each: 100 },
  'italian sausage': { base: [300, 14, 1, 27], each: 113 },
  kielbasa: { base: [300, 13, 3, 26] },
  'hot dog': { base: [290, 10, 4, 26], each: 50 },
  'chicken sausage': { base: [170, 14, 3, 11], each: 85 },
  'turkey sausage': { base: [170, 15, 2, 11], each: 85 },
  lamb: { base: [230, 19, 0, 17] },
  shrimp: { base: [85, 20, 0, 0.5], cooked: [99, 24, 0, 0.3], cup: 145, each: 15 },
  salmon: { base: [208, 20, 0, 13], each: 170 },
  cod: { base: [82, 18, 0, 0.7], each: 170 },
  tilapia: { base: [96, 20, 0, 1.7], each: 140 },
  halibut: { base: [111, 21, 0, 2], each: 170 },
  fish: { base: [90, 19, 0, 1.5], each: 170 },
  'white fish': { base: [85, 18.5, 0, 1], each: 170 },
  tuna: { base: [116, 26, 0, 1], cup: 160, pack: 120, drained: 0.8 },
  'tuna steak': { base: [109, 24, 0, 0.5], each: 170 },
  scallop: { base: [69, 12, 3, 0.5], each: 30 },
  egg: { base: [143, 12.6, 0.7, 9.5], each: 50, cup: 243 },
  'egg white': { base: [52, 11, 0.7, 0.2], each: 33, cup: 243 },
  tofu: { base: [110, 11, 2.5, 6.5], cup: 250, pack: 397 },
  'silken tofu': { base: [55, 5, 2.5, 2.7], pack: 340 },
  tempeh: { base: [192, 20, 7.6, 10.8], pack: 227 },
  edamame: { base: [121, 12, 9, 5], cup: 155 },
  bean: BEANS,
  'black bean': BEANS,
  'white bean': BEANS,
  'butter bean': BEANS,
  chickpea: { ...BEANS, base: [150, 8, 25, 2.5], dry: [378, 20.5, 63, 6] },
  lentil: { base: [352, 25, 63, 1], cooked: [116, 9, 20, 0.4], cup: 192, pack: 250 },
  'split pea': { base: [341, 24.5, 60, 1.2], cooked: [118, 8.3, 21, 0.4], cup: 196 },
  'greek yogurt': YOGURT,
  skyr: YOGURT,
  'cottage cheese': { base: [84, 11, 4.3, 2.3], cup: 225 },
  cheese: CHEESE,
  cheddar: CHEESE,
  'monterey jack': CHEESE,
  mozzarella: { base: [254, 24, 2.8, 16], cup: 113 },
  parmesan: { base: [392, 36, 3.2, 26], cup: 100 },
  pecorino: { base: [387, 32, 3.6, 27], cup: 100 },
  ricotta: { base: [138, 11.4, 5.1, 7.9], cup: 246 },
  feta: { base: [264, 14, 4, 21], cup: 150 },
  paneer: { base: [321, 21, 3.6, 25], pack: 200 },
  milk: { base: [50, 3.3, 4.8, 2], cup: 244 },
  // Pasta, rice and grains: dry unless the recipe says cooked.
  pasta: { base: [371, 13, 75, 1.5], cooked: [158, 5.8, 31, 0.9], cup: 100, cookedCup: 140, pack: 454 },
  'whole-wheat pasta': { base: [350, 15, 72, 2.5], cooked: [149, 6, 30, 1.7], cup: 100, cookedCup: 140, pack: 454 },
  'chickpea pasta': { base: [340, 21, 59, 6], cooked: [145, 9, 25, 2.5], cup: 100, cookedCup: 140, pack: 227 },
  'lentil pasta': { base: [350, 25, 60, 2], cooked: [150, 10.5, 25, 1], cup: 100, cookedCup: 140, pack: 227 },
  'protein pasta': { base: [350, 18, 66, 2], cooked: [150, 7.5, 28, 1], cup: 100, cookedCup: 140, pack: 411 },
  orzo: { base: [371, 13, 75, 1.5], cooked: [158, 5.8, 31, 0.9], cup: 175, cookedCup: 160, pack: 454 },
  'egg noodle': { base: [384, 14, 71, 4.4], cooked: [138, 4.5, 25, 2], cup: 40, cookedCup: 160, pack: 340 },
  noodle: { base: [370, 12, 75, 2], cooked: [140, 4.5, 28, 1], cup: 100, cookedCup: 140, pack: 340 },
  rice: { base: [365, 7, 80, 0.7], cooked: [130, 2.7, 28, 0.3], cup: 185, cookedCup: 158 },
  'brown rice': { base: [367, 7.5, 76, 2.7], cooked: [123, 2.7, 26, 1], cup: 190, cookedCup: 195 },
  quinoa: { base: [368, 14, 64, 6], cooked: [120, 4.4, 21, 1.9], cup: 170, cookedCup: 185 },
  oat: { base: [379, 13, 68, 6.5], cup: 80 },
  'protein powder': { base: [400, 78, 8, 6], each: 30 },
  'whey protein': { base: [400, 78, 8, 6], each: 30 },
  'peanut butter': { base: [588, 25, 20, 50], cup: 258 },
};

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
const NUM = String.raw`(\d+(?:\.\d+)?|\.\d+)`;
const WEIGHT_UNIT = String.raw`(lbs?|pounds?|oz|ounces?|kg|kilos?|kilograms?|g|grams?)`;
const GRAMS_IN: Record<string, number> = { l: 453.6, p: 453.6, o: 28.35, k: 1000, g: 1 };
const gramsOf = (n: string, unit: string) => Number(n) * GRAMS_IN[unit === 'kilo' || unit.startsWith('kilo') ? 'k' : unit[0]];

/** "1½ cups" → "1.5 cups", "1 1/2" → "1.5", "1–2 lb" → "1.5 lb", "15-oz" → "15 oz". */
function plainAmount(s: string): string {
  return s
    .toLowerCase()
    .replace(/(\d)?\s*([½¼¾⅓⅔⅛⅜⅝⅞])/g, (_, d: string | undefined, f: string) => String((d ? Number(d) : 0) + FRACTIONS[f]))
    .replace(/(\d+)\s+(\d+)\/(\d+)/g, (_, w: string, n: string, d: string) => String(Number(w) + Number(n) / Number(d)))
    .replace(/(\d+)\/(\d+)/g, (_, n: string, d: string) => String(Number(n) / Number(d)))
    .replace(new RegExp(`${NUM}\\s*(?:-|–|to)\\s*${NUM}`, 'g'), (_, a: string, b: string) => String((Number(a) + Number(b)) / 2))
    .replace(/(\d)-(?=[a-z])/g, '$1 ')
    .replace(/^(a|an|one)\s/, '1 ');
}

const CONTAINER = String.raw`(?:cans?|tins?|blocks?|packages?|pkgs?|packets?|jars?|boxes|box|bags?|containers?|cartons?|tubs?|fillets?|steaks?|links?|chops?)`;
const DRY = /\b(dried|dry|uncooked)\b/;
const COOKED = /\b(cooked|rotisserie|roasted|grilled|leftover|shredded|pulled|canned|cans?)\b/;
const BONE_IN = /\b(bone-in|bone in|with bones?|whole chicken)\b/;
const VAGUE = new RegExp(`^${NUM}\\s*(?:handfuls?|pinch(?:es)?|dash(?:es)?|splash(?:es)?|few|couple|bunch(?:es)?|bit|little|sprinkle|drizzle)\\b`);

/**
 * Grams of a protein food in a recipe, from its amount ("1 lb", "2 (6 oz) fillets",
 * "1½ cups, shredded", "4 large"). Undefined when the amount doesn't say.
 */
export function portionGrams(p: Portion, amount: string, cooked = false): number | undefined {
  const a = plainAmount(amount);
  const lead = a.match(new RegExp(`^${NUM}`));
  const count = lead ? Number(lead[1]) : 1;
  const weight = a.match(new RegExp(`${NUM}\\s*${WEIGHT_UNIT}\\b`));
  if (weight) {
    const w = gramsOf(weight[1], weight[2]);
    // "4 fillets (6 oz each)", "2 (5 oz) cans", "½ can (15 oz)": a weight for each.
    // "2 chicken breasts (about 1½ lb)": the weight of them all.
    const before = a.slice(0, weight.index);
    const each = /\beach\b/.test(a.slice(weight.index)) || new RegExp(`^${NUM}\\s*${CONTAINER}?\\s*\\(\\s*$`).test(before);
    const total = each && lead && weight.index !== 0 ? count * w : w;
    // A can's label weight counts the liquid.
    return p.drained && /\b(cans?|tins?|canned)\b/.test(a) ? total * p.drained : total;
  }
  const unit = a.match(new RegExp(`^${NUM}?\\s*(cups?|c\\b|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|cans?|tins?|blocks?|packages?|pkgs?|packets?|containers?|tubs?|scoops?|slices?)`));
  if (unit) {
    const u = unit[2];
    const n = unit[1] ? Number(unit[1]) : 1;
    const cup = (cooked && p.cookedCup) || p.cup;
    if (/^c/.test(u) && !/^can/.test(u)) return cup && n * cup;
    if (/^(tablespoon|tbs)/.test(u)) return cup && (n * cup) / 16;
    if (/^(teaspoon|tsp)/.test(u)) return cup && (n * cup) / 48;
    if (/^(scoop|slice)/.test(u)) return p.each && n * p.each;
    return p.pack && n * p.pack;
  }
  // "A handful", "a few": no count of whole things to go by.
  if (!lead || VAGUE.test(a)) return undefined;
  return p.each && count * p.each * (/\bsmall\b/.test(a) ? 0.75 : /\b(jumbo|extra[- ]large)\b/.test(a) ? 1.2 : 1);
}

/** One serving's macros of a protein food, from its amount and the recipe's servings; undefined when they don't say. */
function portionMacros(name: string, amount: string | undefined, servings: number | undefined): Per100 | undefined {
  if (!amount || !servings || servings <= 0) return undefined;
  const key = macroKey(name);
  const p = key ? PORTIONS[key] : undefined;
  if (!p) return undefined;
  const said = `${name} ${amount}`.toLowerCase();
  const state = DRY.test(said) && p.dry ? 'dry' : COOKED.test(said) && p.cooked ? 'cooked' : 'base';
  const grams = portionGrams(p, amount, state === 'cooked');
  if (!grams) return undefined;
  const each = (grams * (p.bone && BONE_IN.test(said) ? p.bone : 1)) / servings;
  if (each < 1 || each > 700) return undefined; // Misread amount: fall back to the rough guess.
  const per = state === 'dry' ? p.dry! : state === 'cooked' ? p.cooked! : p.base;
  return per.map((v) => (v * each) / 100) as Per100;
}

/** What one serving gets from an ingredient: from its amount for protein foods, else the rough table. */
function servingMacros(i: RecipeIngredient, servings: number | undefined): Per100 {
  const w = i.optional ? 0.5 : 1;
  const exact = portionMacros(i.name, i.amount, servings);
  if (exact) return exact.map((v) => v * w) as Per100;
  const u = USE_FACTOR[i.use] * w;
  return lookup(i.name).map((v) => v * u) as Per100;
}

/** What one serving gets from one ingredient, as the estimate counts it. */
export function ingredientServing(i: RecipeIngredient, servings: number | undefined): Macros {
  const [k, p, c, f] = servingMacros(i, servings);
  return { kcal: Math.round(k / 10) * 10, protein: Math.round(p), carbs: Math.round(c), fat: Math.round(f) };
}

const NICE: [number, string][] = [[0, ''], [0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾'], [1, '']];

/** 1.5 → "1½", 0.25 → "¼", 3 → "3", 2.4 → "2.4": how recipes write amounts. */
export function niceNumber(x: number): string {
  const whole = Math.floor(x);
  const frac = x - whole;
  let best = NICE[0];
  for (const n of NICE) if (Math.abs(frac - n[0]) < Math.abs(frac - best[0])) best = n;
  if (Math.abs(frac - best[0]) > 0.07) return String(Math.round(x * 10) / 10);
  const w = best[0] === 1 ? whole + 1 : whole;
  return best[1] ? (w ? `${w}${best[1]}` : best[1]) : String(w);
}

const NUMBER_TOKEN = /(\d+\s+\d+\/\d+|\d+\/\d+|\d*\s?[½¼¾⅓⅔⅛]|\d+(?:\.\d+)?)/;
const numberValue = (tok: string): number => Number(plainAmount(tok)) || 0;
/** Words after which a parenthesis gives the weight of each: "1 can (15 oz)", "2 (6 oz) fillets". */
const PER_ITEM = /(^\s*$|\b(cans?|tins?|blocks?|packages?|pkgs?|jars?|boxes|box|bags?|containers?|fillets?|breasts?|thighs?|chops?|links?|steaks?)\s*$)/;
const PLURAL: Record<string, string> = { can: 'cans', block: 'blocks', package: 'packages', fillet: 'fillets', breast: 'breasts', thigh: 'thighs', chop: 'chops', link: 'links', steak: 'steaks', cup: 'cups', scoop: 'scoops', slice: 'slices', jar: 'jars', bag: 'bags' };

/**
 * An amount times a factor, written the way recipes write it: "1 lb" × 1.5 → "1½ lb",
 * "4 large" → "6 large", "1 can (15 oz)" → "1½ cans (15 oz)", "2 lb (about 6 thighs)"
 * → "3 lb (about 9 thighs)". Counts of whole things round up. Undefined when it has no number.
 */
export function scaleAmount(amount: string, factor: number): string | undefined {
  const m = amount.match(NUMBER_TOKEN);
  if (!m || m.index === undefined) return undefined;
  const before = amount.slice(0, m.index);
  let rest = amount.slice(m.index + m[0].length);
  const value = numberValue(m[0]) * factor;
  if (!value) return undefined;
  // "3 large" eggs or "2 fillets": whole things. Cups, pounds and the like can be fractions.
  const measured = /^\s*(-|\s)?(cups?|c\b|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|lbs?|pounds?|oz|ounces?|kg|kilos?|g\b|grams?|ml|l\b|liters?|cans?|tins?|blocks?|packages?|jars?|bags?|scoops?|quarts?|pints?)/i.test(rest);
  const scaled = measured ? niceNumber(value) : String(Math.ceil(value - 0.05));
  // Each parenthesis: a per-item weight stays ("(15 oz)" after "can", "(8 oz each)"), a total scales ("(about 6 thighs)").
  rest = rest.replace(/\(([^)]*)\)/g, (whole, inner: string, offset: number) => {
    const lead = rest.slice(0, offset);
    if (/\beach\b/.test(inner) || (!/^\s*(about|around|roughly|~)/.test(inner) && PER_ITEM.test(lead))) return whole;
    return `(${inner.replace(new RegExp(NUMBER_TOKEN.source, 'g'), (tok) => niceNumber(numberValue(tok) * factor))})`;
  });
  if (numberValue(m[0]) <= 1 && value > 1) rest = rest.replace(/^(\s*(?:\([^)]*\)\s*)?)([a-z]+)\b/i, (w, sp: string, word: string) => (own(PLURAL, word.toLowerCase()) ? `${sp}${own(PLURAL, word.toLowerCase())}` : w));
  return `${before}${scaled}${rest}`;
}

export function estimateMacros(recipe: Recipe): Macros {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const i of recipe.ingredients) {
    const [k, p, c, f] = servingMacros(i, recipe.servings);
    t.kcal += k;
    t.protein += p;
    t.carbs += c;
    t.fat += f;
  }
  return {
    kcal: Math.round(t.kcal / 10) * 10,
    protein: Math.round(t.protein),
    carbs: Math.round(t.carbs),
    fat: Math.round(t.fat),
  };
}

/** Per-serving macros: the nutrition the recipe came with (bank recipes) when present, else the estimate. */
export function recipeMacros(recipe: Recipe): Macros {
  const n = recipe.nutrition;
  if (!n) return estimateMacros(recipe);
  return { kcal: Math.round(n.kcal), protein: Math.round(n.protein), carbs: Math.round(n.carbs), fat: Math.round(n.fat) };
}

/** Per-serving macros of one extra serving of an ingredient ("double the chicken"). */
export function ingredientMacros(name: string, use: UseAmount): Macros {
  const [k, p, c, f] = lookup(name);
  const w = USE_FACTOR[use];
  return { kcal: Math.round((k * w) / 10) * 10, protein: Math.round(p * w), carbs: Math.round(c * w), fat: Math.round(f * w) };
}

export function addMacros(a: Macros, b: Macros): Macros {
  return { kcal: a.kcal + b.kcal, protein: a.protein + b.protein, carbs: a.carbs + b.carbs, fat: a.fat + b.fat };
}

/** Your goal picks the default recipe version. */
export function defaultStyle(goal: Goal | undefined): Style {
  return goal === 'cut' ? 'lighter' : goal === 'bulk' ? 'hearty' : 'classic';
}

/**
 * Use real nutrition when a site published it (schema.org NutritionInformation),
 * e.g. "320 calories" / "24 g".
 */
export function parseNutritionValue(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : undefined;
  if (typeof v !== 'string') return undefined;
  const m = v.replace(',', '').match(/\d+(\.\d+)?/);
  return m ? Math.round(Number(m[0])) : undefined;
}

/**
 * Nutrition a recipe came with (a site's, the AI's), when it's believable: all four
 * numbers, in range, and the calories roughly what the protein, carbs and fat add up
 * to. Otherwise undefined, and the app estimates from the ingredients instead.
 */
export function saneNutrition(n: { kcal?: unknown; protein?: unknown; carbs?: unknown; fat?: unknown } | undefined): Macros | undefined {
  if (!n) return undefined;
  const kcal = parseNutritionValue(n.kcal);
  const protein = parseNutritionValue(n.protein);
  const carbs = parseNutritionValue(n.carbs);
  const fat = parseNutritionValue(n.fat);
  if (kcal === undefined || protein === undefined || carbs === undefined || fat === undefined) return undefined;
  if (kcal < 20 || kcal > 3000 || protein > 250 || carbs > 500 || fat > 300) return undefined;
  const fromMacros = 4 * protein + 4 * carbs + 9 * fat;
  if (Math.abs(fromMacros - kcal) > Math.max(150, kcal * 0.35)) return undefined;
  return { kcal, protein, carbs, fat };
}
