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

/** Whole birds keep "whole" for matching (see matchName). */
const WHOLE_BIRD = /\bwhole (chicken|turkey|duck|hen)\b/;

/**
 * The core name, with brand names and other spellings read as the food recipes name
 * ("Boursin" → garlic and herb cheese spread, "mayo" → mayonnaise). For matching food
 * to recipes only: what a food is filed under, and how long it keeps, use coreName.
 */
export const matchName = memoString((name: string): string => {
  const english = englishFood(name);
  const alias = aliasFood(english ?? name);
  const core = alias ? coreName(alias) : coreName(name);
  // "Whole" is dropped as a descriptor ("whole milk" is milk), but a whole chicken isn't thighs.
  return WHOLE_BIRD.test(normalizeName(alias ?? english ?? name)) && !core.startsWith('whole ') ? `whole ${core}` : core;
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
  'crown', 'heart', 'leaf', 'pearl', 'sheet', 'shell', 'cube', 'paste', 'cheese', 'pasta',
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
};

/**
 * Eggs give a recipe its yolks ("egg white" is already "egg": "white" is a descriptor).
 * Only eggs as they are: hard-boiled, fried and liquid eggs count as eggs, not as yolks.
 */
const PART_OF: Record<string, string> = { 'egg yolk': 'egg' };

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
  const a = matchName(inventoryName);
  const b = matchName(recipeName);
  if (isFood(a, b) || own(PART_OF, b) === a) return true;
  const whole = wholeOf(b);
  return whole !== '' && isFood(a, whole);
});

/**
 * True when an ingredient is this food, or a kind, cut, part or form of it: "cheddar
 * cheese" is cheese, "chicken thighs" chicken and "garlic cloves" garlic. One way only:
 * garlic isn't "garlic cloves", though it covers them (ingredientMatches). A food named
 * with its kind word is the exception: "vanilla" is "vanilla extract" and the other way
 * round. For "is this ingredient one of these foods?", such as which swaps are listed for it.
 */
export const ingredientIs = memoPair((ingredientName: string, food: string): boolean => isFood(matchName(ingredientName), matchName(food)));

/**
 * True when an ingredient has this food in it, for dislikes: "lemon curd" has lemon and
 * "pork sausage" has pork, though neither stands in for it (ingredientMatches). A food
 * named after another one still doesn't have it: "peanut butter" has no butter.
 */
export const ingredientMentions = memoPair((ingredientName: string, food: string): boolean => {
  if (ingredientMatches(ingredientName, food) || ingredientMatches(food, ingredientName)) return true;
  const a = matchName(ingredientName);
  const b = matchName(food);
  return !compoundOf(a) && !compoundOf(b) && ` ${a} `.includes(` ${b} `);
});

/**
 * ingredientIs on matching names (matchName). Matches on the name, when one name's last
 * word is the other's head noun ("cheddar cheese" is cheese, "chicken thigh" chicken), or
 * on the name without its kind word ("cayenne" is "cayenne pepper").
 */
function isFood(a: string, b: string): boolean {
  if (a === b) return true;
  const ca = compoundOf(a);
  const cb = compoundOf(b);
  if (ca || cb) {
    // A compound is its own food whatever comes before it ("creamy peanut butter" is never
    // butter). It matches a more specific name for itself: "green bell pepper" covers
    // "bell pepper", and "peanut butter" covers "creamy peanut butter".
    return ca === cb && (a.endsWith(' ' + b) || b.endsWith(' ' + a));
  }
  const aw = a.split(' ');
  const bw = b.split(' ');
  // The recipe asks for the broader thing: "cheddar cheese" covers "cheese", and a cut or
  // part covers its food ("chicken thigh" covers "chicken"). The word anywhere else doesn't:
  // "lemon curd" isn't lemons, "corn tortillas" aren't corn, "chicken gyoza" isn't chicken.
  if (bw.length === 1) {
    const at = aw.lastIndexOf(bw[0]);
    const kinds = own(NAMED_WITH, bw[0]) ?? [];
    if (at >= 0 && aw.slice(at + 1).every((w) => PARTS.has(w) || kinds.includes(w))) return true;
  }
  // "green bell pepper" vs "bell pepper"; "aged cheddar cheese" vs "cheddar cheese".
  if (bw.length > 1 && a.endsWith(' ' + b)) return true;
  // Generic covers specific: fridge "rice" works for "long-grain rice", "cheese" for "goat cheese".
  if (aw.length === 1 && bw.length > 1 && bw[bw.length - 1] === aw[0]) return true;
  // The same food without its kind word: "cayenne" is "cayenne pepper", "vanilla" "vanilla extract".
  const plain = withoutKind(b);
  return plain !== '' && isFood(a, plain);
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
  flour: ['all-purpose', 'all', 'purpose', 'plain', 'unbleached', 'bleached', 'heat-treated', 'wheat'],
  vinegar: ['distilled'],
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
