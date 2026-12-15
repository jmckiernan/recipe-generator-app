// Turn recipe-site ingredient lines into matchable ingredients:
//   "2 large yellow onions, thinly sliced"  → { name: 'onion', use: 'all' }
//   "1/2 cup heavy cream"                    → { name: 'heavy cream', use: 'some' }
//   "Salt and pepper, to taste"              → { name: 'salt', ..., optional: true }
//   "2 cups chicken or vegetable broth"      → { name: 'chicken broth', use: 'some' }
// Words that are part of the food stay ("hot sauce", "whole milk", "cream of tartar");
// words that only say how it's prepped or served go ("hot water", "whole eggs").

import type { RecipeIngredient, UseAmount } from './types';
import { normalizeName, own, singularize } from './normalize';

const UNICODE_FRACTIONS: Record<string, string> = {
  '½': ' 1/2', '⅓': ' 1/3', '⅔': ' 2/3', '¼': ' 1/4', '¾': ' 3/4', '⅛': ' 1/8', '⅕': ' 1/5',
};

/** Measured units mean "some of a package", not whole items. */
const MEASURE_UNITS =
  'cups?|c\\.|tablespoons?|tbsps?|tbs|T|teaspoons?|tsps?|t|ounces?|oz|fl\\.? ?oz|pounds?|lbs?|grams?|g|kilograms?|kg|ml|milliliters?|liters?|l|pinch(es)?|dash(es)?|handfuls?|splash(es)?|quarts?|pints?|sprigs?|drops?|drizzles?|sprinkles?|knobs?|squeezes?|dollops?|scoops?';
/** Packages: "2 cans", or "a 15 oz can" (its size, used whole). */
const PACKAGE_UNITS =
  'cans?|tins?|jars?|packages?|pkgs?|packs?|packets?|envelopes?|bags?|box(es)?|tubs?|cartons?|containers?|bottles?|pouch(es)?|tubes?|blocks?';
/** Count-like units: "2 cans", "3 cloves" — one recipe ingredient each. Not the "strip" in strip steak. */
const COUNT_UNITS = `${PACKAGE_UNITS}|bunch(es)?|heads?|cloves?|slices?|sticks?|pieces?|strips|strip(?= of )|sheets?|stalks?|fillets?|links?|loaves|loaf|ears?|leaves|rashers?|wedges?|thumbs?`;
/** A package size after the count: the "14-ounce" in "1 14-ounce can". */
const SIZE = /^\d+(\.\d+)?\s*-?\s*(ounces?|oz|pounds?|lbs?|grams?|g|kilograms?|kg|ml|liters?|l|inch(es)?|in|quarts?|qt)\b\.?\s*/;

/** "a pinch", "one can", "half an onion", "a couple of eggs". */
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, dozen: 12, half: 0.5, couple: 2, few: 3, several: 3,
};
// Not the number in a food's name: "five spice powder", "three bean salad".
const NUMBER_WORD = new RegExp(
  `^(?:(a|an)\\s+)?(?:(${Object.keys(NUMBER_WORDS).join('|')})\\s+(?!(?:spice|cheese|bean|layer|grain)\\b)(?:of\\s+)?)?(?:(?:a|an)\\s+)?`,
);

/** Words that only say how much, how big or how it's prepped: never part of the food's name. */
const PREP_WORDS = new Set([
  'chopped', 'diced', 'minced', 'sliced', 'thinly', 'thickly', 'finely', 'roughly', 'coarsely', 'grated',
  'shredded', 'peeled', 'seeded', 'deseeded', 'cubed', 'crushed', 'melted', 'softened', 'beaten', 'lightly',
  'divided', 'packed', 'firmly', 'rinsed', 'drained', 'trimmed', 'halved', 'quartered', 'julienned', 'toasted',
  'cooked', 'fully', 'uncooked', 'warm', 'room', 'temperature', 'boneless', 'skinless', 'extra-virgin', 'extra',
  'virgin', 'kosher', 'freshly', 'about', 'approximately', 'approx', 'heaping', 'heaped', 'level', 'scant',
  'rounded', 'generous', 'plus', 'more', 'bone-in', 'skin-on', 'long-grain', 'short-grain', 'all-purpose',
  'low-sodium', 'reduced-sodium', 'unsalted', 'salted', 'large', 'medium', 'small', 'big', 'fresh', 'good',
  'quality', 'homemade', 'store-bought', 'storebought', 'optional', 'to', 'taste', 'for', 'serving', 'garnish',
  'a', 'an',
]);

/** "Hot" that's only the temperature: hot water, hot broth, hot cooked rice. */
const SERVED_HOT =
  /^(?:cooked|steamed|boiled|brewed|melted|mashed|tap)\b|\b(?:water|broth|stock|milk|coffee|tea|rice|pasta|noodles?|quinoa|couscous|oatmeal|grits|potato(?:es)?)$/;

/** Dried foods that are a different food from fresh: dried cranberries, dried shrimp, dried chiles. */
const DRIED_FOOD =
  /\b(?:fruits?|apricots?|cranberr(?:y|ies)|cherr(?:y|ies)|figs?|mangos?|mangoes|blueberr(?:y|ies)|apples?|pineapples?|currants?|plums?|dates?|strawberr(?:y|ies)|bananas?|tomato(?:es)?|mushrooms?|shiitakes?|porcinis?|morels?|shrimps?|anchov(?:y|ies)|scallops?|bonito|chil(?:e|i|li)(?:e?s)?)$/;
/** "Ground" that's only the prep: ground pepper is pepper, ground almonds are almonds. */
const GROUND_AS_PREP =
  /^(?:\S+ )?(?:peppers?|peppercorns?)$|^(?:almonds?|cashews?|walnuts?|pecans?|hazelnuts?|pistachios?|peanuts?|macadamias?)$/;

/**
 * Words that describe the food in one line and name it in another. Each stays only when
 * the words after it make it part of the food: hot sauce but hot water, whole milk but
 * whole eggs, dried cranberries but dried oregano, cold brew but cold butter, ground
 * cinnamon but ground pepper, red onion but yellow onion (just an onion).
 */
const NAME_WORDS: Record<string, (after: string) => boolean> = {
  hot: (after) => !!after && !SERVED_HOT.test(after),
  cold: (after) => /^(?:brew|cuts?)\b/.test(after),
  whole: (after) => /^(?:milk|wheat|grains?|chickens?|turkeys?|ducks?|fish)\b/.test(after),
  dried: (after) => DRIED_FOOD.test(after),
  ground: (after) => !GROUND_AS_PREP.test(after),
  white: (after) => !/^onions?$/.test(after),
  yellow: (after) => !/^onions?$/.test(after),
};

/**
 * Names that swallow the words before them, so the fridge's "ground beef" counts for
 * "lean ground beef" and its "bell pepper" for "red bell pepper". Only at the end of a
 * name: "olive oil cooking spray" and "black bean sauce" stay whole.
 */
const ABSORBING = [
  'pickled red onion', 'pickled onion', 'ground beef', 'ground turkey', 'ground pork', 'ground chicken',
  'red pepper flake', 'green onion', 'red onion', 'sour cream', 'heavy cream', 'brown sugar', 'olive oil',
  'black pepper', 'black bean', 'bell pepper', 'sweet potato', 'cream cheese',
].map((p) => p.split(' '));
/** Words that make it a different food, so they're never swallowed: "vegan cream cheese". */
const NEVER_ABSORBED = new Set([
  'vegan', 'plant-based', 'dairy-free', 'non-dairy', 'nondairy', 'gluten-free', 'egg-free', 'eggless', 'fermented',
  'refried',
]);

/** Foods that come in kinds (singular): "chicken or vegetable broth" is chicken broth. */
const KIND_HEADS = new Set([
  'broth', 'stock', 'bouillon', 'juice', 'zest', 'oil', 'vinegar', 'wine', 'milk', 'cream', 'cheese', 'yogurt',
  'pasta', 'noodle', 'rice', 'bean', 'lentil', 'flour', 'sugar', 'salt', 'syrup', 'extract', 'sauce', 'paste',
  'powder', 'seed', 'leaf', 'pepper', 'chile', 'chili', 'squash', 'lettuce', 'tortilla', 'bun', 'roll', 'bread',
  'crumb', 'chip', 'chocolate', 'mustard', 'paprika', 'sausage', 'wood', 'pellet', 'chunk',
]);
/** Foods that stand alone before "or": "butter or olive oil" is butter, "water or broth" water. */
const STANDS_ALONE = new Set([
  'water', 'butter', 'ghee', 'lard', 'margarine', 'shortening', 'half-and-half', 'honey', 'molasses', 'beer',
  'ketchup', 'salsa', 'sriracha', 'mayo', 'mayonnaise', 'tofu',
]);
/** Words that only pick a kind: "fresh or frozen peas", "light or dark brown sugar". */
const KIND_WORDS = new Set([
  'red', 'white', 'yellow', 'green', 'black', 'brown', 'orange', 'purple', 'light', 'dark', 'sweet', 'smoked',
  'hot', 'mild', 'spicy', 'plain', 'regular', 'sweetened', 'unsweetened', 'low-fat', 'nonfat', 'fat-free',
  'full-fat', 'reduced-fat', 'canned', 'jarred', 'frozen', 'raw', 'roasted', 'dry', 'dried', 'whole', 'ground',
  'italian', 'curly', 'flat-leaf', 'greek',
]);

function toNumber(q: string): number {
  return q
    .trim()
    .split(/\s+/)
    .reduce((sum, part) => {
      if (part.includes('/')) {
        const [a, b] = part.split('/').map(Number);
        return sum + (b ? a / b : 0);
      }
      return sum + (Number(part) || 0);
    }, 0);
}

/** "A or B": A, made whole with B's food when A only names a kind of it ("olive or vegetable oil"). */
function firstChoice(text: string): string {
  const m = text.match(/^(.*?)\s+or\s+(.*)$/);
  if (!m) return text;
  const a = m[1];
  const b = firstChoice(m[2]);
  const bAll = b.split(' ');
  // "walnuts or pecans", "milk or 1/2 cup cream": A is a whole food.
  if (/^\d[\d/.]*\s/.test(b) || bAll.length < 2) return a;
  const content = (t: string) => t.split(' ').filter((w) => w && !PREP_WORDS.has(w));
  const aWords = content(a);
  const bWords = content(b);
  // "salted or unsalted butter": the butter. "fresh or frozen peas": the peas.
  if (!aWords.length) return PREP_WORDS.has(bAll[0]) ? b : `${a} ${bWords.slice(1).join(' ')}`;
  // B's food without the word that picks its kind ("vegetable" broth, "kosher" salt).
  const food = bWords.length > 1 ? bWords.slice(1) : bWords;
  const [w] = aWords;
  const kindOf =
    aWords.every((x) => KIND_WORDS.has(x)) ||
    (aWords.length === 1 &&
      food.some((x) => KIND_HEADS.has(singularize(x))) &&
      !STANDS_ALONE.has(w) &&
      !KIND_HEADS.has(w) &&
      singularize(w) === w);
  return kindOf ? `${a} ${food.join(' ')}` : a;
}

const endsWith = (words: string[], phrase: string[]): boolean =>
  phrase.length <= words.length &&
  phrase.every((p, i) => {
    const w = words[words.length - phrase.length + i];
    return w === p || (i === phrase.length - 1 && singularize(w) === p);
  });

/** The words of the food's name, without amounts, prep and serving notes. */
function nameWords(text: string): string[] {
  let words = text.split(' ').filter(Boolean);
  const absorbing = ABSORBING.find((p) => endsWith(words, p));
  if (absorbing) {
    const kept = words.slice(0, -absorbing.length).filter((w) => NEVER_ABSORBED.has(w));
    words = [...kept, ...words.slice(-absorbing.length)];
  }
  return words.filter((w, i) => {
    if (PREP_WORDS.has(w)) return false;
    const rule = own(NAME_WORDS, w);
    return !rule || rule(words.slice(i + 1).join(' '));
  });
}

export function parseIngredientLine(raw: string): RecipeIngredient | null {
  let s = raw;
  for (const [k, v] of Object.entries(UNICODE_FRACTIONS)) s = s.split(k).join(v);
  s = s.toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return null;

  const optional = /\b(optional|to taste|for garnish|for serving|if desired)\b/.test(s);
  // One name for one food: "half and half", "sun dried tomatoes", "crushed red pepper"
  // (the flakes), "ground red pepper" (cayenne), "black peppercorns" (pepper you grind).
  s = s
    .replace(/\bhalf\s*(?:and|&|n)\s*half\b/g, 'half-and-half')
    .replace(/\bsun dried\b/g, 'sun-dried')
    .replace(/\bcrushed red peppers?\b(?! flakes?)/g, 'red pepper flakes')
    .replace(/\bground red pepper\b/g, 'cayenne pepper')
    .replace(/\bblack peppercorns?\b/g, 'black pepper')
    .replace(/\band\s*\/\s*or\b/g, 'or')
    .replace(/\s*&\s*/g, ' and ');
  // Drop parentheticals ("(14-ounce)") and anything after a comma (prep notes).
  s = s.replace(/\([^)]*\)/g, ' ').split(',')[0].replace(/\s+/g, ' ').trim();
  // "Juice of 1 lemon", "zest and juice of 1 lime": the fruit.
  s = s.replace(/^(?:the\s+)?(?:(?:finely\s+)?(?:grated\s+)?(?:zest|juice|peel)(?:\s+and\s+(?:finely\s+)?(?:grated\s+)?(?:zest|juice))?\s+(?:of|from)\s+)/, '');
  s = s.replace(/^(?:about|approximately|approx\.?|around|roughly|~)\s*/, '').replace(/^the\s+/, '');

  // Quantity: "2", "1 1/2", "1/2", "2-3", "1.5", or words: "a", "one", "half an".
  let amount: number | undefined;
  const words = s.match(NUMBER_WORD);
  if (words?.[0]) {
    amount = words[2] ? NUMBER_WORDS[words[2]] : 1;
    s = s.slice(words[0].length);
  }
  // Digits after "a" are the amount ("a 1/2 cup"), unless they're a package size ("a 14-ounce can").
  const qty = s.match(/^((\d+\s+)?\d+\/\d+|\d+(\.\d+)?)(\s*(-|to|or)\s*\d+(\.\d+)?|\s+or\s+more)?\s*-?\s*/);
  if (qty && (amount === undefined || !SIZE.test(s))) {
    amount = toNumber(qty[1]);
    s = s.slice(qty[0].length).replace(/^(?:of\s+)?(?:an?\s+)/, '');
  }
  // Sizes: "14-ounce", or "inch" and "thumb-sized" before "piece of ginger".
  s = s
    .replace(SIZE, '')
    .replace(/^(?:inch(?:es)?\b|cm\b|[a-z]+-sized)\s*/, '')
    .replace(/^(?:(?:heaping|heaped|scant|level|rounded|generous|good|large|small|medium|big)\s+)+/, '');
  // Serving notes and examples: "oil for frying", "berries such as raspberries", "salt to taste".
  s = s.replace(
    /\s+(?:such as|like|e\.g\.|i\.e\.|preferably|ideally|for|to taste|to serve|as needed|if (?:desired|needed|you like)|or (?:more|less|so|as needed|to taste)|plus (?:more|extra)|at room temperature)(?:\s.*)?$/,
    '',
  );

  let measured = false;
  let bigByWeight = false;
  const unit = (units: string) => {
    const m = s.match(new RegExp(`^(${units})\\b\\.?\\s*(of\\s+(?:the\\s+)?)?`));
    // "Sprinkles" and "2 cloves" are the food when nothing follows; "1 cup of the sauce" is sauce.
    return m && m[0].length < s.length ? m : null;
  };
  const measure = unit(MEASURE_UNITS);
  if (measure) {
    measured = true;
    // "1½ lb chicken" is a whole package, not "some" — weights over ~¾ lb use it all.
    const u = measure[1];
    const n = amount ?? 1;
    bigByWeight =
      (/^(pounds?|lbs?)$/.test(u) && n >= 0.75) ||
      (/^(ounces?|oz)$/.test(u) && n >= 12) ||
      (/^(grams?|g)$/.test(u) && n >= 340) ||
      /^(kilograms?|kg)$/.test(u);
    s = s.slice(measure[0].length);
    // "1 cup plus 2 tablespoons flour"
    s = s.replace(new RegExp(`^plus\\s+[\\d/. ]+\\s*(${MEASURE_UNITS})\\b\\.?\\s*(of\\s+)?`), '');
  }
  // "2 cans", or "15 oz can" (the size of one can, used whole).
  const count = unit(measured ? PACKAGE_UNITS : COUNT_UNITS);
  if (count) {
    s = s.slice(count[0].length);
    if (measured) measured = bigByWeight = false;
  }

  // "1/2 tsp each salt and pepper": the first of the foods listed.
  const each = /^each\s+|\s+each$/.test(s);
  s = s.replace(/^each\s+(?:of\s+)?|\s+each$/g, '');
  if (each) s = s.split(/\s+(?:and|or)\s+/)[0];
  // "Salt and pepper", "butter and oil", "1 onion and 2 carrots": the first food.
  s = s.replace(/\s+and\s+(?:(?=\d).*|(?:\S+\s+){0,3}peppers?|(?:\S+\s+)?oils?|(?:\S+\s+)?salt)$/, '');
  s = firstChoice(s);

  const text = s.replace(/[^a-z\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  // The hyphens only kept "half and half" whole; the app spells it with spaces (swaps, aisles).
  const name = normalizeName(nameWords(text).join(' ').replace(/\bhalf-and-half\b/g, 'half and half'));
  if (!name || name.length < 2) return null;

  let use: UseAmount = 'all';
  if (measured) use = bigByWeight ? 'all' : 'some';
  else if (amount !== undefined && amount < 1) use = amount <= 0.3 ? 'some' : 'half';
  return { name, use, ...(optional ? { optional: true } : {}) };
}

export function parseIngredientLines(lines: string[]): RecipeIngredient[] {
  const out: RecipeIngredient[] = [];
  for (const l of lines) {
    const ing = parseIngredientLine(l);
    if (!ing) continue;
    if (out.some((o) => o.name === ing.name)) continue;
    out.push(ing);
  }
  return out;
}
