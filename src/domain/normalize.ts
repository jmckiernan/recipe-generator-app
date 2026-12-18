// Ingredient name normalization so "Onions", "onion", and "red onion" can match.
// Spanish names ("cebollas", "pechuga de pollo") keep their Spanish for display and
// match through their English meaning (spanishFood.ts).

import { englishFood, spanishName } from './spanishFood';
import { aliasFood } from './foodAliases';
import { memoPair, memoString } from './memo';

const IRREGULAR: Record<string, string> = {
  tomatoes: 'tomato',
  potatoes: 'potato',
  leaves: 'leaf',
  loaves: 'loaf',
  knives: 'knife',
  berries: 'berry',
  cherries: 'cherry',
  anchovies: 'anchovy',
  chilies: 'chili',
  chillies: 'chili',
  eggs: 'egg',
  radishes: 'radish',
  peaches: 'peach',
  sandwiches: 'sandwich',
  halves: 'half',
};

/** Words that never get singularized (mass nouns or words ending in "s"). */
const KEEP = new Set([
  'hummus',
  'couscous',
  'asparagus',
  'swiss',
  'molasses',
  'grits',
  'brussels',
  'greens',
  'citrus',
  'hibiscus',
]);

/** Nouns ending in "-ie", so "cookies" → "cookie" rather than "cooky". */
const IE_NOUNS = new Set(['cookie', 'brownie', 'smoothie', 'veggie', 'hoagie', 'cutie', 'potpie', 'goodie', 'pierogie', 'sweetie']);

export const singularize = memoString(singularizeWord);

function singularizeWord(word: string): string {
  const w = word.toLowerCase();
  if (KEEP.has(w)) return w;
  const irregular = own(IRREGULAR, w);
  if (irregular) return irregular;
  if (w.endsWith('ies') && IE_NOUNS.has(w.slice(0, -1))) return w.slice(0, -1);
  if (w.endsWith('ies') && w.length > 4) return w.slice(0, -3) + 'y';
  if (/(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
  return w;
}

const CHIPS = 'chips?|crisps?';

/**
 * Foods with "and" in their names: each is one food, though "milk and eggs" is two. Some
 * are one food only before the right word: "salt and vinegar chips", but "salt and pepper"
 * on its own is two foods, and so are "bread and butter" and "sour cream and onions".
 */
const AND_FOODS: [name: string, before?: string][] = [
  ['half and half'],
  ['mac and cheese'],
  ['macaroni and cheese'],
  ['sweet and sour'],
  ['salt and vinegar', CHIPS],
  ['salt and pepper', CHIPS],
  ['sour cream and onion', `${CHIPS}|dips?`],
  ['cheddar and sour cream', CHIPS],
  ['cookies and cream', 'ice cream|bars?'],
  ['bread and butter', 'pickles?'],
];

/** The "and", however it's written: "and", "&", "'n'", "-and-", or run together ("halfandhalf"). */
const AND = String.raw`[\s-]*(?:and|&|['’]?n['’]?)[\s-]*`;

const andFoods = AND_FOODS.map(([name, before]) => {
  const [first, second] = name.split(' and ').map((part) => part.split(' ').join(String.raw`[\s-]*`));
  // A word or two may come before the word it needs ("salt and vinegar kettle chips"), but
  // not another food ("salt and pepper and chips").
  const next = before ? String.raw`(?=[\s-]+(?:(?!(?:and|y)\b)[\w'’]+[\s-]+){0,2}(?:${before})\b)` : '';
  return { name, held: name.replace(/ /g, ''), spelled: String.raw`\b${first}${AND}${second}\b${next}` };
});

/** Any of AND_FOODS, however it's written. One group per food. */
const AND_FOOD = new RegExp(andFoods.map((f) => `(${f.spelled})`).join('|'), 'gi');
/** Any of AND_FOODS, however it's written or held as one word ("macandcheese"). */
const AND_FOOD_OR_HELD = new RegExp(andFoods.map((f) => `(${f.spelled}|\\b${f.held}\\b)`).join('|'), 'gi');

/** The food a match of AND_FOOD or AND_FOOD_OR_HELD found: replace() passes its groups, then the offset and text. */
const matched = (args: unknown[]) => andFoods[args.slice(1, -2).findIndex((g) => g !== undefined)];

/**
 * Foods with "and" in their names run together into one word ("mac and cheese" →
 * "macandcheese"), for readers that split foods on "and" or read a leading "half" as how
 * much is left ("half a bag of spinach"): neither looks inside a word. normalizeName (or
 * nameAndFoods) gives each food its name back.
 */
export function holdAndFoods(text: string): string {
  return text.replace(AND_FOOD, (...args) => matched(args).held);
}

/**
 * Foods with "and" in their names, however they're written or held as one word, by their one
 * name: "Mac & Cheese", "mac-and-cheese" and "mac 'n' cheese" are "mac and cheese".
 */
export function nameAndFoods(text: string): string {
  return text.replace(AND_FOOD_OR_HELD, (...args) => matched(args).name);
}

/**
 * Words that only say how a food is kept, with no food in them: "frozen", "flash frozen",
 * "previously frozen", "congelados". Said after a food they go with it ("chicken thighs,
 * frozen"); on their own they name nothing.
 */
export const KEPT_ONLY = /^(?:(?:(?:previously|never|not|non)[\s-])?(?:(?:flash|fresh|quick|deep)\s+)?frozen|(?:(?:previamente|nunca|no)\s)?congelad[oa]s?)$/;

/** "frozen" written after the food, punctuation gone: "peas frozen", "shrimp - frozen", "salmon flash frozen". */
const FROZEN_AFTER = /^(.*?\S)(?:\s+-)?\s+((?:flash|fresh|quick|deep)\s+)?frozen$/;

/**
 * "frozen" before the food, as in "frozen peas": "peas (frozen)", "shrimp - frozen" and "chicken
 * thighs, frozen" are frozen peas, frozen shrimp and frozen chicken thighs. The food is then
 * the last word, so it's singular like any other name and counts for recipes ("chicken
 * thighs frozen" didn't count for chicken thighs). Food sold thawed is left as written
 * ("salmon, previously frozen"). Takes a lowercase name with its punctuation gone.
 */
export function frozenFirst(name: string): string {
  const m = FROZEN_AFTER.exec(name);
  if (!m || /\b(?:previously|never|not|non)$/.test(m[1])) return name;
  // Said twice ("frozen peas, frozen"): once is enough.
  if (/\bfrozen\b/.test(m[1])) return m[1];
  return `${m[2] ?? ''}frozen ${m[1]}`;
}

/** Lowercase, singular, Spanish kept as Spanish. Cached: the bank repeats the same names. */
export const normalizeName = memoString(normalizeNameNow);

/**
 * A name written only in another alphabet ("حليب", "молоко", "牛奶"), which folding to a–z
 * would empty: kept as written, in lower case. '' when the text has a–z letters (those are
 * read as usual) or no letters at all ("12", "🥚").
 */
export function otherAlphabetName(text: string): string {
  const kept = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return /\p{L}/u.test(kept) && !/[a-z]/.test(kept.normalize('NFD')) ? kept : '';
}

function normalizeNameNow(raw: string): string {
  // Spanish food: its Spanish name, singular, as the user would write it ("Limones" → "limón").
  const es = spanishName(raw);
  if (es) return es;
  // One food, one name: "Half & Half" and "half-and-half" are "half and half", "Mac & Cheese" is "mac and cheese".
  const cleaned = nameAndFoods(raw.toLowerCase())
    // Accents and apostrophes fold instead of splitting the word: "Gruyère" → "gruyere" and
    // "za'atar" → "zaatar", not "gruy re" and "za atar" (which is also what the app shows).
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return otherAlphabetName(raw);
  // "chicken thighs (frozen)" → "frozen chicken thigh", like "frozen chicken thighs".
  const words = frozenFirst(cleaned).split(' ');
  words[words.length - 1] = singularize(words[words.length - 1]);
  return words.join(' ');
}

/** Descriptors stripped when matching, so "red onion" satisfies "onion". */
const DESCRIPTORS = new Set([
  'red',
  'white',
  'yellow',
  'fresh',
  'large',
  'small',
  'baby',
  'sliced',
  'shredded',
  'chopped',
  'boneless',
  'skinless',
  'organic',
  'whole',
  'low-fat',
  'sharp',
  'mild',
  'deli',
  'leftover',
]);

/** The name matching works on (English, singular, descriptors stripped). Cached. */
export const coreName = memoString(coreNameNow);

function coreNameNow(name: string): string {
  // Spanish names match as the English food they mean ("pimientos rojos" → "bell pepper").
  const english = englishFood(name);
  if (english) name = english;
  const words = normalizeName(name)
    .split(' ')
    .filter((w) => !DESCRIPTORS.has(w));
  return words.join(' ') || normalizeName(name);
}

/** A count in figures, which may touch its unit ("2g"): "2", "1/2", "1 1/2", "½", "2-3". */
const NUM = String.raw`(?:\d+(?:[.,]\d+)?|\d+\/\d+|[½⅓⅔¼¾⅛])`;
const NUM_COUNT = String.raw`${NUM}(?:\s*(?:\d+\/\d+|[½⅓⅔¼¾⅛]))?(?:\s*(?:-|–|to)\s*${NUM})?\s*`;
/** A count in words, apart from its unit: "a", "an", "one", "a few", "a couple of". */
const WORD_COUNT = String.raw`(?:an?|one|two|three|four|(?:a\s+)?(?:few|couple(?:\s+of)?)|unas?|un)\s+`;
/** A count, with the package's size if it says one: "1 (14 oz) can". */
const COUNT = String.raw`(?:${NUM_COUNT}|${WORD_COUNT})(?:\([^)]*\)\s*)?`;
/**
 * Amounts that never start a food's name, so they go even with no count: "pinch paprika", "tsp salt".
 * Except two foods: pound cake, and gram flour (chickpea flour, not wheat).
 */
const VAGUE_UNIT = String.raw`pinch(?:es)?|dash(?:es)?(?!\s+seasoning\b)|splash(?:es)?|handfuls?|sprinkles?|drizzles?|squeezes?|knobs?|dollops?|scoops?|smidgens?|teaspoons?|tsps?|tablespoons?|tbsps?|tbs|cups|ounces?|oz|pound(?!\s+cakes?\b)|pounds|lbs?|gram(?!\s+flour\b)|grams|kilograms?|kg|milliliters?|millilitres?|liters?|litres?|fl\.?\s*oz|sprigs?|pizcas?|chorritos?|puñados?|cucharadas?|cucharaditas?|tazas?`;
/** Units that also start foods' names ("cup noodles", "can" never, "cloves" the spice), so they go only after a count or before "of". */
const COUNT_UNIT = String.raw`cups?|g|ml|l|cloves?|cans?|jars?|bunch(?:es)?|heads?|slices?|sticks?|pieces?|stalks?|bags?|packages?|boxes?|box`;
const LEADING_AMOUNT = new RegExp(
  String.raw`^\s*((?:${COUNT})?(?:${VAGUE_UNIT})\.?(?:\s+(?:of|de))?|${COUNT}(?:${COUNT_UNIT})\.?(?:\s+(?:of|de))?|(?:${COUNT_UNIT})\s+(?:of|de))\s+(?=\S)`,
  'i',
);
/** How it's used, said after the food: "paprika, to taste", "parsley for garnish", "salt (optional)". */
const SAID_AFTER_FOOD =
  /\s*[,(]?\s*\b(?:to taste|as needed|if needed|for (?:garnish|garnishing|serving|dusting|sprinkling|topping|drizzling|the pan)|optional|al gusto|(?:or|plus) more(?: to taste| as needed)?)\b\)?\s*$/i;

/**
 * An amount written into an ingredient's name, taken out: "pinch paprika" is paprika (a
 * pinch), "2 cloves garlic" garlic (2 cloves) and "salt, to taste" salt. The amount is ''
 * when the name has none. A name that's only an amount ("a pinch") is left as written.
 */
export function splitAmount(written: string): { name: string; amount: string } {
  let name = written.trim();
  let amount = '';
  const lead = LEADING_AMOUNT.exec(name);
  if (lead) {
    amount = lead[1].replace(/\s+(?:of|de)$/i, '').trim();
    name = name.slice(lead[0].length);
  }
  for (let after = SAID_AFTER_FOOD.exec(name); after && after.index > 0; after = SAID_AFTER_FOOD.exec(name)) {
    name = name.slice(0, after.index).replace(/[\s,(]+$/, '');
  }
  return name ? { name, amount } : { name: written.trim(), amount: '' };
}

/** Whole birds keep "whole" for matching (see matchName). */
const WHOLE_BIRD = /\bwhole (chicken|turkey|duck|hen)\b/;

/**
 * The core name, with brand names and other spellings read as the food recipes name
 * ("Boursin" → garlic and herb cheese spread, "mayo" → mayonnaise). For matching food
 * to recipes only: what a food is filed under, and how long it keeps, use coreName.
 */
export const matchName = memoString((written: string): string => {
  // "a pinch of paprika" and "paprika, to taste" are paprika.
  const name = splitAmount(written).name;
  const english = englishFood(name);
  const alias = aliasFood(english ?? name);
  const core = matchCore(alias ?? english ?? name);
  // "Whole" is dropped as a descriptor ("whole milk" is milk), but a whole chicken isn't thighs.
  return WHOLE_BIRD.test(normalizeName(alias ?? english ?? name)) && !core.startsWith('whole ') ? `whole ${core}` : core;
});

/**
 * Two-word spellings written as one word, so they're one word wherever they're read:
 * "whole wheat" and "whole-wheat", "semisweet" and "semi-sweet", "long grain" and
 * "long-grain". "Whole milk" before another food is how it's made ("whole milk yogurt");
 * on its own it's milk.
 */
const JOINED: [RegExp, string][] = [
  [/\bwhole (wheat|grain)\b/g, 'whole-$1'],
  [/\bwhole milk\b(?= [a-z])/g, 'whole-milk'],
  [/\b(full|low|reduced|non|no) fat\b/g, '$1-fat'],
  [/\b(gluten|dairy|sugar|lactose|fat|sodium) free\b/g, '$1-free'],
  [/\bpart skim\b/g, 'part-skim'],
  [/\bsemi ?sweet\b/g, 'semi-sweet'],
  [/\b(long|short|medium) grain\b/g, '$1-grain'],
  [/\bold fashioned\b/g, 'old-fashioned'],
  [/\bextra (virgin|sharp|large|firm|lean|thick)\b/g, 'extra-$1'],
  [/\ball purpose\b/g, 'all-purpose'],
  [/\b(low|reduced) sodium\b/g, '$1-sodium'],
  [/\bno salt added\b/g, 'no-salt-added'],
  [/\bready to (eat|cook|serve|use)\b/g, 'ready-to-$1'],
  [/\b(thick|thin|center) (cut|sliced)\b/g, '$1-$2'],
  [/\bfully cooked\b/g, 'fully-cooked'],
  [/\bpre[ -]?cooked\b/g, 'precooked'],
  [/\b(freeze|sun) dried\b/g, '$1-dried'],
  [/\bflat leaf\b/g, 'flat-leaf'],
  [/\blow moisture\b/g, 'low-moisture'],
  [/\b(dry|fire|honey|oven) roasted\b/g, '$1-roasted'],
  [/\b(hard|soft) boiled\b/g, '$1-boiled'],
  [/\bbone in\b/g, 'bone-in'],
  [/\bskin on\b/g, 'skin-on'],
  [/\bcage free\b/g, 'cage-free'],
  [/\bfree range\b/g, 'free-range'],
  [/\bgrass fed\b/g, 'grass-fed'],
  [/\bpasture raised\b/g, 'pasture-raised'],
  [/\broom temperature\b/g, 'room-temperature'],
  [/\bstore bought\b/g, 'store-bought'],
  [/\bplant based\b/g, 'plant-based'],
  [/\bhigh protein\b/g, 'high-protein'],
  [/\blow carb\b/g, 'low-carb'],
  [/\bsteel cut\b/g, 'steel-cut'],
  [/\bquick cooking\b/g, 'quick-cooking'],
  [/\bblack eyed\b/g, 'black-eyed'],
  [/\bwild caught\b/g, 'wild-caught'],
  [/\bfarm raised\b/g, 'farm-raised'],
  [/\bno stir\b/g, 'no-stir'],
  [/\btri colou?r\b/g, 'tri-color'],
  [/\bvine ripened\b/g, 'vine-ripened'],
  [/\b(oil|water) packed\b/g, '$1-packed'],
];

/**
 * Other names for a food, read anywhere in a name: "canned garbanzo beans" are
 * chickpeas and "SunButter" is sunflower seed butter. Brand names that are the whole
 * name are in foodAliases.ts.
 */
const SAME_FOOD: [RegExp, string][] = [
  [/\bgarbanzo(?: beans?)?\b/g, 'chickpea'],
  [/\b(?:ham)?burger bun\b/g, 'hamburger bun'],
  [/\bsun ?butter\b/g, 'sunflower seed butter'],
  [/\beverything but the bagel(?: seasoning)?\b/g, 'everything bagel seasoning'],
  [/\bcrushed red pepper(?: flakes?)?$/g, 'red pepper flake'],
  [/\bred chil(?:i|e|li) flakes?$/g, 'red pepper flake'],
  [/\b(?:dry|dried|powdered) mustard$|\bmustard powder$/g, 'ground mustard'],
  [/\b(parsley|oregano|basil|chive|dill|cilantro|rosemary|thyme|mint) flakes?$/g, 'dried $1'],
  [/\bbread crumb\b/g, 'breadcrumb'],
  [/\bcheese blend$/g, 'cheese'],
  [/\brice wine vinegar$/g, 'rice vinegar'],
  [/\bpumpkin puree$/g, 'pumpkin'],
  [/\btomato(?:es)? on the vine$/g, 'vine tomato'],
  [/\b(?:beaten|flattened) rice$/g, 'poha'],
  // Broth and stock are used the same way: chicken stock does for chicken broth.
  [/\b(chicken|beef|vegetable|veggie|turkey|bone) stock$/g, '$1 broth'],
  [/^stock$/g, 'broth'],
  [/\bchile powder$/g, 'chili powder'],
  [/\bbbq\b/g, 'barbecue'],
  [/\bginger root$/g, 'ginger'],
  [/\bbacon (?:slice|strip|rasher)$/g, 'bacon'],
  // "Juice of 1 lemon" (the number's gone by now) is lemon juice; "lemon, juiced" too.
  [/^(?:the )?(juice|zest) of (?:(?:an?|one|half|two|three|a half) )?(lemon|lime|orange)$/g, '$2 $1'],
  [/\b(lemon|lime|orange) juiced$/g, '$1 juice'],
  [/\b(lemon|lime|orange) zested$/g, '$1 zest'],
];

/** "Chickpeas, canned", "shrimp cooked": how it's kept or made, said after the food. Read as said before it. */
export const SAID_AFTER: ReadonlySet<string> = new Set([
  'cooked', 'uncooked', 'raw', 'thawed', 'defrosted', 'canned', 'drained', 'rinsed', 'peeled', 'deveined', 'chopped',
  'diced', 'minced', 'sliced', 'shredded', 'grated', 'softened', 'melted', 'cubed', 'halved', 'quartered', 'trimmed',
  'cleaned', 'crumbled', 'toasted', 'roasted', 'cold', 'chilled', 'warm', 'divided', 'optional', 'packed', 'sifted',
  'beaten', 'ready-to-eat', 'precooked', 'fully-cooked', 'shelled', 'pitted', 'seeded', 'julienned', 'smashed', 'crushed',
]);

/** Words saying how much fat it has: "whole milk yogurt" and "nonfat yogurt" are both yogurt. */
const FAT_WORDS = new Set([
  'nonfat', 'non-fat', 'no-fat', 'fat-free', 'low-fat', 'lowfat', 'reduced-fat', 'full-fat', 'part-skim', 'whole-milk', 'skim',
]);

/** The word a color names a different food before: red wine isn't white wine, white pepper isn't black pepper. */
const COLOR_SENSITIVE = new Set([
  'pepper', 'peppercorn', 'bean', 'wine', 'vinegar', 'chocolate', 'miso', 'mustard', 'chili', 'chile', 'lentil', 'fish',
  'curry', 'cabbage', 'squash', 'asparagus', 'rice',
]);

/** Fresh mozzarella (soft balls) isn't the low-moisture kind for shredding. */
const FRESH_SENSITIVE = new Set(['mozzarella']);

/** The name ingredient matching compares: matchName before brand names and birds. */
const matchCore = memoString((name: string): string => {
  let n = normalizeName(name);
  // "Buffalo sauce with avocado oil" is buffalo sauce, with avocado oil in it; "tuna in olive oil" is tuna.
  n = n.replace(/^(.+?) (with .+)$/, '$2 $1');
  const packed = / in (?:[a-z-]+ ){0,3}(?:oil|water|syrup|juice|brine|sauce|broth|vinegar)$/.exec(n);
  if (packed && packed.index > 0 && !packed[0].includes('adobo')) n = n.slice(0, packed.index);
  for (const [re, joined] of JOINED) n = n.replace(re, joined);
  let words = n.split(' ');
  // "Jumbo shrimp, cooked" → "cooked jumbo shrimp", so the food is the last word. Only when
  // there is a food word to bring last: "canned sliced" alone stays as it is.
  if (words.some((w) => !SAID_AFTER.has(w))) {
    while (SAID_AFTER.has(words[words.length - 1])) words.unshift(words.pop()!);
  }
  words[words.length - 1] = singularize(words[words.length - 1]);
  n = words.join(' ');
  for (const [re, same] of SAME_FOOD) n = n.replace(re, same);
  words = n.split(' ');
  const kept = words.filter((w, i) => {
    if (FAT_WORDS.has(w)) return i === words.length - 1;
    if (!DESCRIPTORS.has(w)) return true;
    // Egg whites are part of the egg, not eggs (PART_OF): a carton of them won't do for eggs.
    if (w === 'white' && words[i - 1] === 'egg') return true;
    const next = words[i + 1] ?? '';
    if ((w === 'red' || w === 'white' || w === 'yellow') && COLOR_SENSITIVE.has(next)) return true;
    // Deli turkey is cooked, sliced turkey: a recipe asking for it takes roast turkey breast, not raw.
    return w === 'deli' || (w === 'fresh' && FRESH_SENSITIVE.has(next));
  });
  return kept.join(' ') || n;
});

/**
 * Multi-word ingredients that are a different food from their last word.
 * "peanut butter" is not butter; "garlic powder" is not fresh garlic.
 */
const COMPOUNDS = new Set([
  'green onion',
  'green bean',
  'green pepper',
  'bell pepper',
  'sweet potato',
  'peanut butter',
  'almond butter',
  'garlic powder',
  'onion powder',
  'chili powder',
  'sour cream',
  'ice cream',
  'cream cheese',
  // Not cream: "cream of tartar" is for baking, "cream of wheat" is a cereal.
  'cream of tartar',
  'cream of coconut',
  'cream of wheat',
  'coconut milk',
  'almond milk',
  'oat milk',
  'soy sauce',
  'hot sauce',
  'fish sauce',
  'chicken broth',
  'chicken stock',
  'beef broth',
  'pepper flake', // "red" is stripped as a descriptor
  // Lighter swaps are different foods from the generic word, so "rice" never counts as cauliflower rice.
  'cauliflower rice',
  'whole-wheat pasta',
  'whole-wheat flour',
  'wild rice',
  // High-protein swaps, so plain pasta in the fridge doesn't count as chickpea pasta.
  'chickpea pasta',
  'lentil pasta',
  'protein pasta',
  'whole-grain bread',
  'low-carb tortilla',
  'turkey bacon',
  'chicken sausage',
  'ground turkey',
  'rice vinegar',
  'tomato paste',
  'tomato sauce',
  // Store-meal products that are a dish, not the plain ingredient.
  'orange chicken',
  'fried rice',
  // Products named after a pantry food: milk in the fridge isn't condensed milk, honey
  // isn't hot honey, and sesame oil doesn't stand in for cooking oil.
  'condensed milk',
  'evaporated milk',
  'coconut cream',
  'powdered sugar',
  'confectioners sugar',
  'icing sugar',
  'brown sugar',
  'cinnamon sugar',
  'self-rising flour',
  'almond flour',
  'coconut flour',
  'chickpea flour',
  'rice flour',
  'glutinous rice flour',
  'sweet rice flour',
  'glutinous rice',
  'tapioca flour',
  'buckwheat flour',
  'oat flour',
  'hot honey',
  'honey mustard',
  'cookie butter',
  'cashew butter',
  'apple butter',
  'butter bean',
  'cottage cheese',
  'pimento cheese',
  'sesame oil',
  'chili oil',
  'truffle oil',
  // Named after a food they're made from or grow on: shrimp paste isn't shrimp, lime leaves aren't limes.
  'shrimp paste',
  'chili paste',
  'pepper paste',
  'bean paste',
  'almond paste',
  'lime leaf',
  'banana leaf',
  'grape leaf',
  'chicken heart',
  // Not the plain food: cream from the can, frozen yogurt, and peas sold in their pods or dried.
  'whipped cream',
  'frozen yogurt',
  'snap pea',
  'snow pea',
  'split pea',
  'black-eyed pea',
]);

/** The compound a name is or ends with ("creamy peanut butter" → "peanut butter"), or "". */
const compoundOf = memoString((name: string): string => {
  const words = name.split(' ');
  for (let i = 0; i < words.length - 1; i++) {
    const tail = words.slice(i).join(' ');
    if (COMPOUNDS.has(tail)) return tail;
  }
  return '';
});

/**
 * Words naming a cut, part or form of a food, so the food covers a recipe that asks for
 * it plainly: "chicken thighs" and "pork chops" are chicken and pork, "garlic cloves" and
 * "garlic paste" garlic, "cheddar cheese" cheddar and "penne pasta" penne. A food named
 * after another one is a compound instead ("cream cheese", "shrimp paste", "lime leaves").
 */
const PARTS = new Set([
  'thigh', 'breast', 'wing', 'drumstick', 'leg', 'quarter', 'tender', 'tenderloin', 'cutlet', 'loin', 'chop',
  'shoulder', 'belly', 'rib', 'spare', 'back', 'short', 'shank', 'fillet', 'filet', 'steak', 'meat',
  'clove', 'bulb', 'head', 'stalk', 'sprig', 'floret', 'kernel', 'wedge', 'slice', 'chunk', 'piece',
  'crown', 'heart', 'leaf', 'pearl', 'sheet', 'shell', 'cube', 'paste', 'cheese', 'pasta', 'half', 'spear',
]);

/** Cuts of meat: "chicken thighs" are chicken, but not a whole chicken (MEAT_CUTS ⊂ PARTS). */
const MEAT_CUTS = new Set([
  'thigh', 'breast', 'wing', 'drumstick', 'leg', 'quarter', 'tender', 'tenderloin', 'cutlet', 'loin', 'chop',
  'shoulder', 'belly', 'rib', 'spare', 'back', 'short', 'shank', 'fillet', 'filet', 'steak', 'meat',
]);

/**
 * A table's own entry for a name, or undefined. Never one that every object has: a food
 * typed as "constructor" or "__proto__" is a name the table doesn't list, like any other.
 */
export function own<T>(table: Readonly<Record<string, T>>, name: string): T | undefined {
  return Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined;
}

/**
 * Foods often named with their kind, where the kind word alone names many other foods:
 * "cayenne pepper" is cayenne and "romaine lettuce" romaine, but "banana peppers" aren't
 * bananas and "butter lettuce" isn't butter. Either name is the same food, so each covers
 * the other: "vanilla" in My Food covers "vanilla extract" (withoutKind).
 */
const NAMED_WITH: Record<string, readonly string[]> = {
  cayenne: ['pepper'], jalapeno: ['pepper'], serrano: ['pepper'], habanero: ['pepper'], poblano: ['pepper'],
  shishito: ['pepper'], padron: ['pepper'], fresno: ['pepper'], aleppo: ['pepper'], chipotle: ['pepper'],
  romaine: ['lettuce'], iceberg: ['lettuce'],
  udon: ['noodle'], soba: ['noodle'], ramen: ['noodle'],
  saltine: ['cracker'], graham: ['cracker'],
  panko: ['breadcrumb'],
  pita: ['bread'], naan: ['bread'], sourdough: ['bread'], brioche: ['bread', 'bun', 'loaf'], ciabatta: ['bread', 'roll', 'loaf'],
  marinara: ['sauce'], alfredo: ['sauce'], hoisin: ['sauce'], teriyaki: ['sauce'], worcestershire: ['sauce'], sriracha: ['sauce'],
  ranch: ['dressing'],
  vanilla: ['extract', 'bean'],
  pecorino: ['romano'],
};

/**
 * Shapes and forms a bare name doesn't promise, so they stay one way: "brioche" in My Food
 * may be a loaf, not buns, and "vanilla" is the extract, not beans. Brioche buns and
 * vanilla beans still count as brioche and vanilla.
 */
const ONE_WAY_KINDS = new Set(['bun', 'roll', 'bean']);

/** The kind words a food is named with both ways: "cayenne" → pepper, "brioche" → bread and loaf. */
const twoWayKinds = (food: string): readonly string[] => (own(NAMED_WITH, food) ?? []).filter((k) => !ONE_WAY_KINDS.has(k));

/** A name without the kind word it's named with ("cayenne pepper" → "cayenne", "pita bread" → "pita"), or "". */
function withoutKind(name: string): string {
  const words = name.split(' ');
  if (words.length < 2 || compoundOf(name)) return '';
  return twoWayKinds(words[words.length - 2]).includes(words[words.length - 1]) ? words.slice(0, -1).join(' ') : '';
}

/**
 * The parts and forms a whole food gives, so the whole covers a recipe that names one
 * (PARTS is the other way round): garlic gives cloves and heads, a lemon its juice,
 * zest, wedges and slices, herbs their leaves and sprigs, celery its stalks and
 * broccoli its florets; parmesan is "parmesan cheese" and penne "penne pasta". Keyed by
 * the whole food's last word, so "meyer lemon" and "monterey jack" count too. Whatever
 * covers the whole covers its parts: "grated parmesan" covers "parmesan cheese".
 * - Meat cuts are left out: "chicken" in My Food doesn't say which cut you have, so it
 *   doesn't promise thighs (thighs still count as chicken).
 * - So are products made from a food ("garlic powder", "lemon curd", "potato chips"),
 *   and parts sold as a product of their own (canned "artichoke hearts").
 */
const each = (foods: string, parts: readonly string[]) => Object.fromEntries(foods.split(' ').map((f) => [f, parts]));
const GIVES: Record<string, readonly string[]> = {
  garlic: ['clove', 'head', 'bulb'],
  ...each('lemon lime orange grapefruit tangerine clementine mandarin yuzu', ['juice', 'zest', 'wedge', 'slice']),
  ...each('basil mint sage thyme rosemary parsley cilantro dill oregano tarragon marjoram chervil perilla shiso', ['leaf', 'sprig']),
  // Named cheeses, not cheese words that name another food: "goat cheese" isn't goat, "cream cheese" isn't cream.
  ...each(
    'parmesan cheddar mozzarella feta brie gouda swiss provolone ricotta cotija halloumi gruyere manchego asiago romano pecorino fontina havarti muenster colby jack gorgonzola roquefort stilton camembert mascarpone burrata paneer emmental emmentaler jarlsberg edam taleggio raclette comte oaxaca neufchatel chevre',
    ['cheese'],
  ),
  ...each('penne rotini ditalini fusilli farfalle rigatoni spaghetti linguine fettuccine macaroni orzo ziti orecchiette cavatappi bucatini pappardelle tagliatelle gemelli campanelle', ['pasta']),
  celery: ['stalk', 'rib', 'heart'],
  lemongrass: ['stalk'],
  broccoli: ['floret', 'crown'],
  cauliflower: ['floret'],
  ...each('lettuce romaine', ['leaf', 'heart']),
  ...each('cabbage spinach kale', ['leaf']),
  fennel: ['bulb'],
  corn: ['kernel'],
  pickle: ['slice', 'chip', 'spear'],
  ...each('walnut pecan', ['half', 'piece']),
};

/**
 * Eggs give a recipe its yolks ("egg white" is already "egg": "white" is a descriptor).
 * Only eggs as they are: hard-boiled, fried and liquid eggs count as eggs, not as yolks.
 */
const PART_OF: Record<string, string> = { 'egg yolk': 'egg', 'egg white': 'egg' };

/** The part PART_OF names, with whatever's said before it: "liquid egg white" is an egg white. */
function partOf(name: string): string | undefined {
  for (const part of Object.keys(PART_OF)) if (name === part || name.endsWith(` ${part}`)) return PART_OF[part];
  return undefined;
}

/**
 * Citrus juice does what the fruit is mostly there for: a recipe's lemon or lime is usually
 * squeezed, so bottled lemon juice covers "lemon" (not its zest, wedges or slices, which name
 * themselves). Not oranges, which recipes mostly mean to eat.
 */
const JUICE_FOR_FRUIT = /^(?:[a-z-]+ )*(lemon|lime) juice$/;

/** True when what you have is lemon or lime juice and the recipe asks for the fruit itself. */
export function juiceForFruit(inventoryName: string, recipeName: string): boolean {
  return JUICE_FOR_FRUIT.exec(matchName(inventoryName))?.[1] === matchName(recipeName);
}

/** The whole food a part comes from, by matching name ("garlic clove" → "garlic", "lemon juice" → "lemon"), or "". */
function wholeOf(name: string): string {
  const words = name.split(' ');
  if (words.length < 2 || compoundOf(name)) return '';
  return own(GIVES, words[words.length - 2])?.includes(words[words.length - 1]) ? words.slice(0, -1).join(' ') : '';
}

/**
 * The whole food a recipe's part or form of it comes from, or the food it names with its
 * kind word: "garlic cloves" → "garlic", "fresh lemon juice" → "lemon", "parmesan cheese"
 * → "parmesan", "cayenne pepper" → "cayenne"; "" for anything else.
 */
export const wholeFood = memoString((name: string): string => {
  const m = matchName(name);
  return wholeOf(m) || withoutKind(m);
});

/**
 * True when something you have covers a recipe ingredient: the same food, a kind, cut,
 * part or form of it (ingredientIs: "chicken thighs" cover "chicken", "vanilla" covers
 * "vanilla extract"), or the whole food a part comes from ("garlic" covers "garlic
 * cloves", "lemons" cover "lemon juice", eggs cover "egg yolks").
 */
export const ingredientMatches = memoPair((inventoryName: string, recipeName: string): boolean => {
  if (freshForDried(inventoryName, recipeName)) return false;
  const a = matchName(inventoryName);
  const b = matchName(recipeName);
  if (isFood(a, b) || partOf(b) === a) return true;
  if (juiceForFruit(inventoryName, recipeName)) return true;
  const whole = wholeOf(b);
  if (whole !== '' && isFood(a, whole)) return true;
  return plainKindOf(a, b);
});

/**
 * A staple's everyday kind (STAPLE_KINDS) named in the recipe: olive oil in My Food covers
 * "extra-virgin olive oil", flour "all-purpose flour" and sugar "granulated sugar", as they
 * do when they're staples (stapleCovers).
 */
function plainKindOf(have: string, want: string): boolean {
  const words = have.split(' ');
  const last = words[words.length - 1];
  const named = want.split(' ');
  if (!named.includes(last) || compoundOf(want) !== compoundOf(have)) return false;
  const kinds = [...(own(STAPLE_KINDS, have) ?? []), ...(own(STAPLE_KINDS, last) ?? []), 'pure'];
  return named.every((w) => words.includes(w) || kinds.includes(w)) && named.length > words.length;
}

/** "Fresh" in a recipe, not "fresh ground" or "freshly": the herb, not the jar. */
export const SAYS_FRESH = /\bfresh\b(?! (?:ground|cracked|grated))/;
/** A dried form: "dried oregano", "ground ginger", "parsley flakes", "garlic powder". */
export const SAYS_DRIED = /\b(?:dried|dry|ground|powder|powdered|flakes?|dehydrated|freeze[- ]dried)\b/;

/**
 * True when the recipe wants it fresh and yours is dried, or the other way round: dried
 * oregano isn't fresh oregano, ground ginger isn't fresh ginger, and fresh basil isn't
 * the jar a recipe's "dried basil" means.
 */
function freshForDried(inventoryName: string, recipeName: string): boolean {
  const have = (englishFood(inventoryName) ?? inventoryName).toLowerCase();
  const want = (englishFood(recipeName) ?? recipeName).toLowerCase();
  if (SAYS_FRESH.test(want) && SAYS_DRIED.test(have) && !SAYS_FRESH.test(have)) return true;
  return /\b(?:dried|dry)\b/.test(want) && SAYS_FRESH.test(have);
}

/**
 * True when an ingredient is this food, or a kind, cut, part or form of it: "cheddar
 * cheese" is cheese, "chicken thighs" chicken and "garlic cloves" garlic. One way only:
 * garlic isn't "garlic cloves", though it covers them (ingredientMatches). A food named
 * with its kind word is the exception: "vanilla" is "vanilla extract" and the other way
 * round. For "is this ingredient one of these foods?", such as which swaps are listed for it.
 */
export const ingredientIs = memoPair((ingredientName: string, food: string): boolean => isFood(matchName(ingredientName), matchName(food)));

/**
 * True when a plain food covers any kind of it, for leftovers that stand in for one:
 * leftover chili's beans are black beans or pinto beans alike, and a leftover loaf is
 * "day-old french bread". Looser than ingredientMatches, where rice in My Food covers
 * jasmine rice but not wild rice or brown rice's look-alikes.
 */
export const coversAnyKind = memoPair((food: string, ingredientName: string): boolean => {
  if (ingredientMatches(food, ingredientName)) return true;
  const a = matchName(food)
    .split(' ')
    .filter((w) => !COOKED_ASKS.has(w))
    .join(' ');
  const b = matchName(ingredientName);
  const cb = compoundOf(b);
  return a !== '' && a === (cb || b.split(' ').pop()) && compoundOf(a) === cb;
});

/**
 * True when the name is this food however it was made or prepared, for allergies and
 * dislikes: "precooked octopus" is octopus and "powdered peanut butter" peanut butter,
 * though neither stands in for it in a recipe (ingredientMatches). What it is still
 * counts: "peanut butter" isn't butter, nor "chickpea pasta" chickpeas.
 */
export const isFormOf = memoPair((name: string, food: string): boolean => {
  if (ingredientMatches(name, food)) return true;
  const words = matchName(name).split(' ');
  const plain = words.filter((w, i) => i === words.length - 1 || !MADE_HOW.has(w)).join(' ');
  return plain !== '' && plain !== words.join(' ') && ingredientMatches(plain, food);
});

/**
 * True when an ingredient has this food in it, for dislikes: "lemon curd" has lemon and
 * "pork sausage" has pork, though neither stands in for it (ingredientMatches). A food
 * named after another one still doesn't have it: "peanut butter" has no butter.
 */
export const ingredientMentions = memoPair((ingredientName: string, food: string): boolean => {
  if (isFormOf(ingredientName, food) || ingredientMatches(food, ingredientName)) return true;
  const a = matchName(ingredientName);
  const b = matchName(food);
  return !compoundOf(a) && !compoundOf(b) && ` ${a} `.includes(` ${b} `);
});

/**
 * ingredientIs on matching names (matchName): the recipe's food (b) found in the name you
 * have (a), followed by nothing or a part of it ("cheddar cheese" is cheddar, "chicken
 * thigh" chicken), and its other words there too or allowed by its kind (modsCover). Or
 * a named cheese or pasta shape for "cheese" or "pasta", or the name without its kind word
 * ("cayenne" is "cayenne pepper").
 */
function isFood(a: string, b: string): boolean {
  if (a === b) return true;
  const ca = compoundOf(a);
  const cb = compoundOf(b);
  if (ca || cb) {
    // A compound is its own food whatever comes before it ("creamy peanut butter" is never
    // butter). It matches a more specific name for itself: "green bell pepper" covers
    // "bell pepper", and "peanut butter" covers "creamy peanut butter".
    if (ca !== cb) return false;
    return modsCover(wordsBefore(a, ca), wordsBefore(b, cb), cb, false);
  }
  const aw = a.split(' ');
  const bw = b.split(' ');
  const head = bw[bw.length - 1];
  // The food's word, then nothing or a part of it. The word anywhere else isn't the food:
  // "lemon curd" isn't lemons, "corn tortillas" aren't corn, "chicken gyoza" isn't chicken.
  const at = aw.lastIndexOf(head);
  const kinds = own(NAMED_WITH, head) ?? [];
  const rest = at >= 0 ? aw.slice(at + 1) : [];
  // A part of another food isn't this one: garlic cloves aren't cloves (the spice), unless
  // the recipe names that food too. Named cheeses and pasta shapes are cheese and pasta.
  const before = at > 0 ? aw[at - 1] : '';
  const partOfOther = before !== '' && !!own(GIVES, before)?.includes(head) && head !== 'cheese' && head !== 'pasta' && !bw.includes(before);
  if (at >= 0 && !partOfOther && rest.every((w) => PARTS.has(w) || kinds.includes(w))) {
    if (modsCover(aw.slice(0, at), bw.slice(0, -1), head, rest.some((w) => MEAT_CUTS.has(w)))) return true;
  }
  // "Cheese" and "pasta" plainly: a named cheese or pasta shape covers them ("parmesan", "penne").
  // Smoked gouda is cheese; baked ziti and chickpea penne aren't the pasta a recipe cooks.
  if ((head === 'cheese' || head === 'pasta') && asked(bw.slice(0, -1), head).length === 0 && own(GIVES, aw[aw.length - 1])?.includes(head)) {
    if (!aw.slice(0, -1).some((w) => OTHER_BASE.has(w) || COOKED_FORMS.has(w) || BREADED.has(w))) return true;
  }
  // The same food without its kind word: "cayenne" is "cayenne pepper", "vanilla" "vanilla extract".
  const plain = withoutKind(b);
  return plain !== '' && isFood(a, plain);
}

/** The words of a name before the compound it ends with ("creamy peanut butter" → ["creamy"]). */
function wordsBefore(name: string, compound: string): string[] {
  return name.slice(0, name.length - compound.length).split(' ').filter(Boolean);
}

/**
 * Words that say how a food is prepared, sized, packed or raised, not which food it is:
 * "minced garlic" is garlic, "jumbo shrimp" shrimp and "canned pinto beans" pinto beans.
 */
const ANY_OF_IT = new Set([
  // Prepared
  'softened', 'melted', 'cold', 'chilled', 'warm', 'room-temperature', 'cubed', 'diced', 'minced', 'grated', 'crushed',
  'smashed', 'peeled', 'deveined', 'trimmed', 'cleaned', 'rinsed', 'drained', 'halved', 'quartered', 'pitted', 'seeded',
  'cored', 'stemmed', 'hulled', 'shelled', 'thawed', 'defrosted', 'ready-to-eat', 'ready-to-cook', 'ready-to-use',
  'uncooked', 'raw', 'frozen', 'julienned', 'matchstick', 'spiralized', 'crumbled', 'torn', 'sifted', 'packed', 'divided',
  'finely', 'thinly', 'roughly', 'coarsely', 'freshly', 'lightly', 'loosely', 'firmly', 'cut', 'into', 'inch', 'beaten',
  'whisked', 'squeezed', 'juiced', 'zested', 'scrubbed', 'washed', 'butterflied', 'deboned', 'chopped', 'sliced', 'shredded',
  'pre-sliced', 'presliced', 'pre-cut', 'precut', 'pre-chopped', 'pre-shredded', 'pre-washed', 'prewashed', 'pre-diced', 'pre-minced',
  // Size
  'large', 'small', 'medium', 'jumbo', 'extra-large', 'mini', 'big', 'little', 'petite', 'bite-size', 'bite-sized', 'thin',
  'thick', 'thin-cut', 'thin-sliced', 'thick-sliced', 'colossal', 'giant', 'baby',
  // Ripeness
  'ripe', 'overripe', 'very', 'slightly', 'firm',
  // Packed or bought
  'canned', 'tinned', 'jarred', 'bottled', 'boxed', 'bagged', 'store-bought', 'refrigerated', 'packaged', 'can', 'jar',
  'homemade', 'organic', 'quality', 'good', 'good-quality', 'high-quality', 'best', 'premium', 'imported', 'real', 'pure',
  'authentic', 'oil-packed', 'water-packed', 'pasteurized', 'blanched',
  // Raised or caught
  'wild', 'wild-caught', 'farm-raised', 'farmed', 'free-range', 'cage-free', 'pasture-raised', 'grass-fed', 'grass-finished',
  'hormone-free', 'antibiotic-free', 'all-natural', 'non-gmo', 'local',
  // Salt and fat
  'unsalted', 'salted', 'low-sodium', 'reduced-sodium', 'no-salt-added', 'sodium-free', 'lean', 'extra-lean',
  // Words that name no food
  'style', 'type', 'brand', 'variety', 'kind', 'and', 'or', 'of', 'for', 'the', 'a', 'an', 'to', 'from', 'about',
  'optional', 'more', 'plus', 'additional', 'your', 'favorite', 'any', 'some', 'with',
]);

/** A recipe asking for it cooked: whatever you have, raw or cooked, will do. */
const COOKED_ASKS = new Set(['cooked', 'precooked', 'fully-cooked', 'leftover', 'deli', 'microwave']);

/** Already cooked: covers a recipe that asks for it cooked, not one that cooks it ("rotisserie chicken"). */
const COOKED_FORMS = new Set([
  'cooked', 'precooked', 'fully-cooked', 'rotisserie', 'roasted', 'grilled', 'baked', 'hard-boiled', 'soft-boiled',
  'boiled', 'poached', 'scrambled', 'deviled', 'mashed', 'braised', 'pulled', 'steamed', 'sauteed', 'seared', 'blackened',
  'barbecued', 'bbq', 'leftover', 'deli',
]);

/** Made into another product: fried shallots aren't shallots, smoked paprika isn't paprika. */
const PRODUCT = new Set([
  'smoked', 'cold-smoked', 'hot-smoked', 'candied', 'fried', 'crispy', 'pickled', 'preserved', 'cured', 'powdered',
  'whipped', 'instant', 'quick', 'quick-cooking', 'minute', 'microwave', 'microwavable', 'puffed', 'freeze-dried',
  'dehydrated', 'sun-dried', 'maraschino', 'breaded', 'battered', 'marinated', 'glazed', 'stuffed', 'flavored', 'frosted',
  'chocolate-covered', 'yogurt-covered', 'honey-roasted', 'seasoned', 'spiced', 'toasted', 'refried', 'creamed', 'silken',
]);

/** Coated and cooked: fried mozzarella sticks aren't mozzarella for a recipe. */
const BREADED = new Set(['fried', 'breaded', 'battered', 'stuffed', 'crispy']);

/** How a food was made, kept or prepared, not which food it is (isFormOf). */
const MADE_HOW = new Set([
  ...ANY_OF_IT, ...COOKED_ASKS, ...COOKED_FORMS, ...PRODUCT, ...SAID_AFTER,
  'dried', 'dry', 'ground', 'fresh', 'raw', 'frozen', 'canned',
]);

/** Meat a recipe names bare ("turkey" in a sandwich): cooked or raw, it's the meat. */
const MEATS = new Set(['chicken', 'turkey', 'beef', 'pork', 'shrimp', 'salmon', 'lamb', 'duck', 'crab', 'lobster', 'fish', 'steak', 'bacon']);

/** Foods sold cooked, whatever their label says: deli ham, baked ham and smoked ham are all ham. */
const COOKED_ANYWAY = new Set(['ham', 'salami', 'pepperoni', 'prosciutto', 'bologna', 'pastrami', 'mortadella']);

/** Made from something else: chickpea spaghetti isn't spaghetti, coconut sugar isn't sugar. */
const OTHER_BASE = new Set([
  'chickpea', 'lentil', 'protein', 'high-protein', 'cauliflower', 'zucchini',
  'konjac', 'shirataki', 'low-carb', 'keto', 'brown-rice', 'black-bean', 'edamame', 'veggie', 'rice', 'coconut', 'almond',
  'oat', 'soy', 'cashew', 'tapioca', 'quinoa',
]);

/** "Plain" and its kin in a recipe: a flavored one won't do ("plain yogurt", "unsweetened almond milk"). */
const PLAIN_ASKS = new Set(['plain', 'unsweetened', 'unflavored', 'original', 'natural', 'regular', 'classic', 'simple', 'neutral']);

/** Words a plain food may still have: plain Greek yogurt is plain yogurt. */
const PLAIN_OK = new Set([
  ...PLAIN_ASKS, 'greek', 'icelandic', 'strained', 'cultured', 'lactose-free', 'ultra-filtered', 'vegan', 'dairy-free',
  'plant-based', 'gluten-free', 'probiotic',
]);

/**
 * Flavors, which make a food not plain: guava yogurt, chocolate milk, garlic butter,
 * Spanish-style rice. Other words, such as brands ("Total Greek yogurt"), leave it plain.
 */
const FLAVORS = new Set([
  'vanilla', 'chocolate', 'honey', 'strawberry', 'blueberry', 'raspberry', 'blackberry', 'berry', 'cherry', 'peach', 'mango',
  'pineapple', 'guava', 'passion', 'fruit', 'lemon', 'lime', 'orange', 'key', 'apple', 'pear', 'plum', 'apricot', 'fig',
  'pomegranate', 'cranberry', 'grape', 'watermelon', 'melon', 'kiwi', 'papaya', 'lychee', 'acai', 'banana', 'coconut',
  'caramel', 'toffee', 'mocha', 'espresso', 'coffee', 'cinnamon', 'maple', 'pumpkin', 'spice', 'gingerbread', 'peppermint',
  'mint', 'cookie', 'cake', 'birthday', 'fudge', 'marshmallow', 'peanut', 'hazelnut', 'pistachio', 'chai', 'matcha', 'tea',
  'rose', 'lavender', 'garlic', 'onion', 'chive', 'herb', 'dill', 'cucumber', 'jalapeno', 'salsa', 'everything', 'bagel',
  'salmon', 'bacon', 'truffle', 'parmesan', 'pesto', 'tomato', 'basil', 'cilantro', 'saffron', 'turmeric', 'curry',
  'swirl', 'italian', 'spanish', 'mexican', 'cajun', 'thai', 'asian', 'teriyaki', 'bbq', 'buffalo', 'ranch', 'cheddar',
  'cheese', 'chipotle', 'sriracha', 'spicy', 'hot', 'chicken', 'beef', 'mushroom', 'broccoli', 'pilaf', 'yellow', 'dulce',
  'sweetened',
]);

/** Foods a recipe means plain when it names them bare: "yogurt" isn't guava yogurt, "milk" isn't chocolate milk. */
const PLAIN_BY_DEFAULT = new Set([
  'yogurt', 'milk', 'almond milk', 'oat milk', 'soy milk', 'cashew milk', 'coconut milk', 'kefir', 'cream cheese', 'butter',
  'breadcrumb', 'cottage cheese', 'sour cream', 'tofu', 'rice',
]);

/** Spices whose recipes say "ground" or not for the same jar: ground cumin is cumin. */
const SPICES = new Set([
  'cumin', 'coriander', 'cinnamon', 'nutmeg', 'clove', 'allspice', 'cardamom', 'paprika', 'pepper', 'peppercorn', 'cayenne',
  'fennel', 'sumac', 'flaxseed', 'flax', 'coffee', 'espresso', 'mace', 'anise', 'caraway', 'fenugreek', 'juniper',
]);

/** Foods bought dried, so "dried" changes nothing: dried oregano, dried pinto beans, dried pasta. */
const DRIED_OK = new Set([
  // Not parsley, basil, cilantro, mint, dill or chives: bare, a recipe means them fresh.
  ...SPICES, 'oregano', 'thyme', 'rosemary', 'sage', 'tarragon', 'marjoram', 'leaf', 'savory', 'lavender', 'bean', 'lentil', 'chickpea', 'split pea', 'black-eyed pea', 'pasta', 'noodle',
  'rice', 'oat', 'quinoa', 'couscous', 'polenta', 'cornmeal', 'yeast', 'barley', 'farro', 'bulgur',
  ...Object.keys(GIVES).filter((k) => GIVES[k].includes('pasta')),
]);

/** Nuts and seeds: roasted, salted and slivered are the same nut. */
const NUTS = new Set(['peanut', 'almond', 'cashew', 'walnut', 'pecan', 'pistachio', 'hazelnut', 'macadamia', 'nut', 'seed', 'pepita', 'filbert']);
const NUT_KINDS = ['raw', 'roasted', 'salted', 'unsalted', 'dry-roasted', 'toasted', 'blanched', 'slivered', 'shelled', 'whole'];

/**
 * Everyday kinds of a food that the plain food covers: "rice" in My Food works for
 * jasmine rice and "peanut butter" for creamy. Not the other way round: basmati rice
 * isn't jasmine rice. Keyed by the food (its last word or compound, or the two words
 * that name it, as in "chocolate chip").
 */
const EVERYDAY: Record<string, readonly string[]> = {
  rice: ['long-grain', 'jasmine', 'basmati', 'white', 'brown'],
  pickle: ['dill', 'kosher'],
  mustard: ['yellow', 'american', 'prepared'],
  cabbage: ['green'],
  lentil: ['brown', 'green'],
  egg: ['brown', 'liquid', 'hard-boiled', 'soft-boiled', 'boiled', 'poached', 'fried', 'scrambled'],
  banana: ['sweet'],
  cream: ['heavy', 'whipping', 'double'],
  pea: ['green', 'sweet', 'english', 'garden', 'petite'],
  corn: ['sweet', 'super', 'bicolor'],
  bacon: ['smoked', 'thick-cut', 'regular', 'center-cut', 'applewood', 'hickory', 'applewood-smoked', 'hickory-smoked', 'uncured'],
  ham: ['smoked', 'spiral', 'uncured', 'honey'],
  breadcrumb: ['dry', 'dried', 'plain', 'unseasoned', 'fine'],
  paprika: ['sweet', 'hungarian', 'regular'],
  'peanut butter': ['creamy', 'smooth', 'crunchy', 'chunky', 'natural', 'no-stir'],
  'almond butter': ['creamy', 'smooth', 'crunchy', 'natural'],
  'coconut milk': ['light', 'canned'],
  'sesame oil': ['toasted', 'dark'],
  'cream cheese': ['whipped', 'block', 'brick', 'soft'],
  'whipped cream': ['aerosol', 'sweetened'],
  'curry powder': ['mild', 'madras'],
  wine: ['dry'],
  // A loaf does for "day-old french bread" in bread pudding or French toast.
  bread: ['sandwich', 'white', 'soft', 'crusty', 'rustic', 'country', 'loaf', 'french', 'italian', 'day-old', 'stale'],
  bun: ['hamburger', 'sandwich'],
  tortilla: ['flour'],
  pasta: ['short', 'long', 'dry', 'dried'],
  oat: ['rolled', 'old-fashioned'],
  'maple syrup': ['dark', 'amber', 'grade'],
  honey: ['raw', 'clover', 'wildflower', 'orange', 'blossom'],
  'corn syrup': ['light'],
  'soy sauce': ['light', 'lite', 'all-purpose'],
  'sour cream': ['light'],
  butter: ['sweet', 'cream', 'cultured', 'european', 'irish', 'whipped'],
  chicken: ['whole'],
  pepper: ['black', 'cracked', 'coarse'],
};

/**
 * Kinds that stand in for each other: russet for Yukon Gold potatoes, canola oil for
 * vegetable oil. Having one of them still counts as having the plain food.
 */
const SWAPPABLE: Record<string, readonly string[]> = {
  'bell pepper': ['green', 'orange', 'mixed', 'tri-color'],
  apple: ['granny', 'smith', 'honeycrisp', 'gala', 'fuji', 'red', 'green', 'tart', 'crisp', 'baking', 'eating', 'pink', 'lady', 'braeburn', 'golden', 'delicious', 'mcintosh', 'jazz', 'envy', 'cosmic', 'ambrosia', 'jonagold'],
  potato: ['russet', 'yukon', 'gold', 'golden', 'new', 'waxy', 'idaho', 'baking', 'boiling'],
  onion: ['sweet', 'spanish', 'vidalia', 'brown', 'walla'],
  tomato: ['roma', 'plum', 'beefsteak', 'vine', 'vine-ripened', 'heirloom', 'round', 'hothouse', 'slicing'],
  mushroom: ['cremini', 'crimini', 'button', 'bella', 'brown', 'portobello', 'portabella', 'chestnut'],
  cucumber: ['english', 'persian', 'kirby', 'seedless', 'hothouse', 'mini', 'garden'],
  cheddar: ['aged', 'extra-sharp', 'medium', 'old', 'vintage', 'irish', 'english'],
  mozzarella: ['low-moisture'],
  parsley: ['flat-leaf', 'curly', 'italian'],
  basil: ['sweet', 'genovese', 'italian'],
  oil: ['neutral', 'vegetable', 'canola', 'cooking', 'sunflower', 'safflower', 'grapeseed', 'corn'],
  grape: ['seedless', 'red', 'green', 'black'],
  pear: ['bosc', 'anjou', 'danjou', 'bartlett', 'red', 'green'],
  cornmeal: ['fine', 'medium', 'coarse', 'stone-ground'],
  semolina: ['fine', 'coarse'],
  'brown sugar': ['light', 'dark'],
  'chocolate chip': ['semi-sweet', 'bittersweet', 'dark'],
  tofu: ['firm', 'extra-firm', 'super-firm'],
  salmon: ['atlantic', 'sockeye', 'king', 'coho', 'pink', 'chinook', 'norwegian'],
  shrimp: ['argentine', 'pink', 'tiger', 'gulf', 'white'],
};

/** Kinds that are also another kind: basmati and jasmine rice are long-grain, cannellini beans white beans. */
const IMPLIES: Record<string, Record<string, readonly string[]>> = {
  rice: { basmati: ['long-grain', 'white'], jasmine: ['long-grain', 'white'], arborio: ['short-grain', 'white'], sushi: ['short-grain', 'white'], carnaroli: ['short-grain', 'white'], calrose: ['medium-grain', 'white'] },
  tomato: { grape: ['cherry'], cherry: ['grape'], vine: ['vine-ripened'] },
  bean: { cannellini: ['white'], navy: ['white'], northern: ['white'] },
  oat: { 'old-fashioned': ['rolled'], rolled: ['old-fashioned'] },
};

/** The keys a food's kinds are listed under: its last word or compound, and the two words that name it. */
function kindKeys(head: string, mods: string[]): string[] {
  return mods.length ? [head, `${mods[mods.length - 1]} ${head}`] : [head];
}

/** The words a name has, hyphenated or not ("semi-sweet", "semisweet", "semi" and "sweet"), and the kinds they are. */
function wordsOf(words: readonly string[], implies: Record<string, readonly string[]>[] = []): Set<string> {
  const out = new Set<string>();
  for (const w of words) {
    out.add(w);
    out.add(w.replace(/-/g, ''));
    for (const p of w.split('-')) out.add(p);
    for (const i of implies) for (const k of own(i, w) ?? []) out.add(k);
  }
  return out;
}

const hasWord = (set: Set<string>, w: string) => set.has(w) || set.has(w.replace(/-/g, '')) || (w.includes('-') && w.split('-').every((p) => set.has(p)));

/** The words of a recipe's name that say which food it is, before its last word or compound. */
function asked(mods: readonly string[], head: string): string[] {
  const keys = kindKeys(head, [...mods]);
  const dryOk = keys.some((k) => DRIED_OK.has(k));
  const spice = keys.some((k) => SPICES.has(k));
  return mods.filter(
    (w) => !ANY_OF_IT.has(w) && !COOKED_ASKS.has(w) && !PLAIN_ASKS.has(w) && !(w === 'dried' && dryOk) && !(w === 'ground' && spice),
  );
}

/**
 * True when the words before the food in the name you have (aMods) cover the recipe's
 * (bMods): every word the recipe needs is there ("plain yogurt" in "plain whole milk
 * yogurt"), none of yours makes it another product ("smoked paprika", "fried shallots"),
 * and a plain food covers the recipe's everyday kinds ("rice" covers "jasmine rice"). A
 * cut of meat (cut) is that cut: chicken thighs aren't a whole chicken.
 */
function modsCover(aMods: string[], bMods: string[], head: string, cut: boolean): boolean {
  const keys = kindKeys(head, bMods);
  const everyday = keys.flatMap((k) => own(EVERYDAY, k) ?? []);
  const swappable = keys.flatMap((k) => own(SWAPPABLE, k) ?? []);
  const nut = keys.some((k) => NUTS.has(k));
  if (nut) everyday.push(...NUT_KINDS);
  const dryOk = keys.some((k) => DRIED_OK.has(k));
  const spice = keys.some((k) => SPICES.has(k));
  const mine = wordsOf(aMods, keys.map((k) => own(IMPLIES, k)).filter((i) => i !== undefined));
  const theirs = wordsOf(bMods);
  const needed = asked(bMods, head);
  const kindOf = (w: string) => everyday.includes(w) || swappable.includes(w);
  // Plain asked for, said or meant: a flavor or other word of yours makes it another food.
  const plain =
    bMods.some((w) => PLAIN_ASKS.has(w)) || (keys.some((k) => PLAIN_BY_DEFAULT.has(k)) && needed.every((w) => PLAIN_OK.has(w) || kindOf(w)));
  const plainWord = (w: string) =>
    ANY_OF_IT.has(w) || PLAIN_OK.has(w) || kindOf(w) || hasWord(theirs, w) || (w === 'dried' && dryOk) || (w === 'ground' && spice);
  const flavor = (w: string) => FLAVORS.has(w) || w.split('-').some((p) => FLAVORS.has(p));
  if (plain && aMods.some((w) => !plainWord(w) && flavor(w))) return false;
  const cooked = bMods.some((w) => COOKED_ASKS.has(w));
  const otherProduct = (w: string) => {
    // An everyday kind isn't another product (smoked bacon), unless it's cooked: hard-boiled eggs aren't eggs to cook.
    if (hasWord(theirs, w) || swappable.includes(w) || (everyday.includes(w) && !COOKED_FORMS.has(w))) return false;
    if (nut && NUT_KINDS.includes(w)) return false;
    if (w === 'dried') return !dryOk;
    if (w === 'ground') return !spice;
    if (COOKED_FORMS.has(w)) return !cooked && !keys.some((k) => COOKED_ANYWAY.has(k)) && !(MEATS.has(head) && needed.length === 0);
    return PRODUCT.has(w) || OTHER_BASE.has(w);
  };
  // Only said of the food itself: "roasted garlic marinara" is marinara, "roasted turkey breast" isn't raw turkey.
  if (aMods.some((w, i) => otherProduct(w) && aMods.slice(i + 1).every((x) => hasWord(theirs, x) || ANY_OF_IT.has(x)))) return false;
  const missing = needed.filter((w) => !hasWord(mine, w));
  if (missing.length === 0) return true;
  // The plain food covers its everyday kinds, if yours is plain too (or a kind that swaps in).
  if (cut || !missing.every(kindOf)) return false;
  const anyKind = (w: string) =>
    ANY_OF_IT.has(w) || PLAIN_ASKS.has(w) || swappable.includes(w) || hasWord(theirs, w) || (plain && PLAIN_OK.has(w)) ||
    (w === 'dried' && dryOk) || (w === 'ground' && spice) || (nut && NUT_KINDS.includes(w));
  return aMods.every(anyKind);
}

/**
 * Words that leave a staple the same food: how it's prepared or measured ("butter,
 * softened", "flour for dusting"), the part used ("garlic cloves", "lemon juice"), and
 * forms anyone with the staple has ("ground cumin", "frozen diced onion"). STAPLE_KINDS
 * adds each staple's everyday kinds ("unsalted butter", "kosher salt"). Any other word
 * makes it another food: "peanut butter", "almond flour", "flour tortillas", "shishito
 * peppers", "brown sugar" and "Dijon mustard" aren't the butter, flour, pepper, sugar
 * and mustard you always have.
 */
const STAPLE_SAME = new Set([
  'softened', 'melted', 'cold', 'chilled', 'warm', 'room', 'temperature', 'room-temperature',
  'cubed', 'diced', 'minced', 'grated', 'crushed', 'smashed', 'peeled', 'beaten', 'sifted', 'packed', 'divided',
  'finely', 'thinly', 'roughly', 'coarsely', 'freshly', 'squeezed', 'juiced', 'zested', 'cut', 'into', 'cube', 'piece',
  'ground', 'dried', 'frozen', 'jarred', 'cooked', 'pure', 'light', 'low-sodium', 'reduced-sodium', 'low', 'reduced', 'sodium',
  'clove', 'juice', 'zest',
  'for', 'dusting', 'greasing', 'frying', 'brushing', 'drizzling', 'serving', 'garnish', 'the', 'pan',
  'to', 'taste', 'plus', 'more', 'as', 'needed', 'about', 'optional', 'a', 'pinch', 'dash', 'splash', 'of', 'at',
]);
const STAPLE_KINDS: Record<string, readonly string[]> = {
  salt: ['kosher', 'sea', 'flaky', 'coarse', 'fine', 'table', 'iodized'],
  pepper: ['black', 'cracked', 'coarse'],
  butter: ['unsalted', 'salted', 'sweet', 'cultured'],
  sugar: ['granulated', 'cane', 'caster', 'superfine'],
  // Not whole-wheat flour: it bakes differently.
  flour: ['all-purpose', 'all', 'purpose', 'plain', 'unbleached', 'bleached', 'heat-treated'],
  vinegar: ['distilled', 'white'],
  // Pasta water comes from the pot, not the store.
  water: ['hot', 'boiling', 'ice', 'iced', 'lukewarm', 'tap', 'filtered', 'cool', 'reserved', 'pasta', 'cooking', 'starchy'],
  oil: ['extra-virgin', 'extra', 'virgin'],
  'soy sauce': ['lite', 'regular'],
  egg: ['yolk', 'hard-boiled', 'soft-boiled', 'boiled', 'poached', 'fried', 'scrambled', 'liquid'],
  rice: ['long-grain', 'jasmine', 'basmati', 'day-old', 'uncooked'],
  pasta: ['short', 'long', 'dry', 'medium', 'shell', 'elbow', 'penne', 'rotini', 'ditalini', 'fusilli', 'farfalle', 'rigatoni', 'spaghetti', 'linguine', 'angel', 'hair', 'macaroni'],
  garlic: ['paste', 'head', 'bulb'],
  onion: ['sweet', 'spanish', 'vidalia'],
  honey: ['raw', 'clover', 'wildflower'],
  paprika: ['sweet', 'hungarian'],
};

/**
 * True when a staple you always have covers a recipe's ingredient: the same food, a
 * plain kind of it ("unsalted butter" for butter), its name with its kind word ("vanilla
 * extract" for vanilla) or a broader ask ("oil" for olive oil).
 * Stricter than ingredientMatches, which lets "flour" in My Food stand in for any flour.
 */
export function stapleCovers(staple: string, recipeName: string): boolean {
  const s = matchName(staple);
  const r = matchName(recipeName);
  const words = s.split(' ');
  const named = r.split(' ');
  // Never a food named after the staple ("peanut butter", "brown sugar"), and it names the
  // staple's food, not just a word of it: olive oil isn't olives ("vanilla" for vanilla extract is).
  if (compoundOf(r) !== compoundOf(s)) return false;
  if (!named.includes(words[words.length - 1]) && !ingredientMatches(staple, recipeName)) return false;
  const kinds = [...(own(STAPLE_KINDS, s) ?? []), ...(own(STAPLE_KINDS, words[words.length - 1]) ?? []), ...twoWayKinds(words[words.length - 1])];
  return named.every((w) => words.includes(w) || STAPLE_SAME.has(w) || kinds.includes(w));
}

/** True when your staples cover a recipe's ingredient. "Salt and pepper" needs both; "flaky salt or parsley" either. */
export function staplesCover(staples: string[], recipeName: string): boolean {
  if (staples.some((s) => stapleCovers(s, recipeName))) return true;
  const either = recipeName.split(/\s+or\s+/i);
  if (either.length > 1) return either.some((part) => staplesCover(staples, part));
  const both = recipeName.split(/\s+(?:and|&)\s+/i);
  return both.length > 1 && both.every((part) => staplesCover(staples, part));
}
