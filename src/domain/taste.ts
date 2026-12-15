// Lightweight preference learning: explicit likes/dislikes + star ratings
// become per-ingredient and per-tag scores. No ML model needed for v1.

import type { Profile, Rating, Recipe, RecipeMark } from './types';
import { coreName, ingredientMatches, ingredientMentions, matchName, normalizeName, own } from './normalize';
import { memoString } from './memo';
import { hiddenAllergens } from './packagedAllergens';
import type { TablePrefs } from './household';
import { joinList, t as tr, type TKey } from '../i18n';

/**
 * "If you like X, you'll probably like Y." Used to suggest adjacent ingredients
 * (feature #11: likes onions → try shallots) and to explain why.
 */
export const ADJACENT: Record<string, { name: string; why: string }[]> = {
  onion: [
    { name: 'shallot', why: 'milder and sweeter than onion, great raw in dressings' },
    { name: 'leek', why: 'onion flavor that turns silky and mellow when cooked' },
  ],
  garlic: [{ name: 'shallot', why: 'similar savory depth with less bite' }],
  spinach: [
    { name: 'swiss chard', why: 'same quick-wilting greens with a bit more body' },
    { name: 'arugula', why: 'peppery leafy green that works raw or wilted' },
  ],
  lettuce: [{ name: 'arugula', why: 'adds a peppery kick to the salads you already make' }],
  cheddar: [
    { name: 'gruyere', why: 'nutty, melts even better than cheddar' },
    { name: 'gouda', why: 'creamy and mild with similar melt' },
  ],
  potato: [{ name: 'sweet potato', why: 'same comfort with more sweetness and fiber' }],
  chicken: [{ name: 'turkey', why: 'lean and mild, swaps 1:1 in most chicken dishes' }],
  beef: [{ name: 'lamb', why: 'richer red meat for when you want to switch it up' }],
  basil: [{ name: 'mint', why: 'bright herb that plays the same role in fresh dishes' }],
  lemon: [{ name: 'lime', why: 'same acidity with a more tropical edge' }],
  pasta: [{ name: 'gnocchi', why: 'pillowy pasta alternative that pan-fries crisp' }],
  rice: [{ name: 'quinoa', why: 'similar base with more protein' }],
  bacon: [{ name: 'pancetta', why: 'Italian cured pork with that same savory crunch' }],
  salsa: [{ name: 'pico de gallo', why: 'fresh version of the salsa you like' }],
};

export interface TasteModel {
  ingredient: Map<string, number>;
  tag: Map<string, number>;
  /** Dislikes and spice preferences of whoever you're cooking for (ranking only). */
  table?: TablePrefs;
}

/** Ratings: 3 stars is neutral, 5 = +2, 1 = -2. Explicit likes are worth +3. */
export function buildTaste(profile: Profile, ratings: Rating[]): TasteModel {
  const ingredient = new Map<string, number>();
  const tag = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string, v: number) =>
    m.set(k, (m.get(k) ?? 0) + v);

  for (const l of profile.likes) {
    bump(ingredient, coreName(l), 3);
    bump(tag, l.toLowerCase(), 3);
  }
  for (const d of profile.dislikes) {
    bump(ingredient, coreName(d), -5);
    bump(tag, d.toLowerCase(), -5);
  }
  for (const r of ratings) {
    const delta = r.stars - 3;
    for (const i of r.ingredients) bump(ingredient, coreName(i), delta * 0.5);
    for (const t of r.tags) bump(tag, t.toLowerCase(), delta);
  }
  return { ingredient, tag, table: profile.cookingForPrefs };
}

/** A like counts as much as a 4½-star rating. */
export const LIKE_STARS = 4.5;

/**
 * Ratings plus your likes, for anything that learns your taste. A liked recipe
 * adds its own signal on top of any star rating. Bookmarks don't count: wanting
 * to try something isn't the same as liking it.
 */
export function withLikes(ratings: Rating[], marks: RecipeMark[]): Rating[] {
  const likes = marks
    .filter((m) => m.liked)
    .map((m) => ({ recipeId: m.recipeId, stars: LIKE_STARS, tags: m.tags, ingredients: m.ingredients }));
  return likes.length ? [...ratings, ...likes] : ratings;
}

export function tasteScore(recipe: Recipe, taste: TasteModel): number {
  let s = 0;
  for (const ing of recipe.ingredients) s += taste.ingredient.get(coreName(ing.name)) ?? 0;
  for (const t of recipe.tags) s += taste.tag.get(t.toLowerCase()) ?? 0;
  if (recipe.cuisine) s += taste.tag.get(recipe.cuisine.toLowerCase()) ?? 0;
  if (taste.table) s -= tablePenalty(recipe, taste.table);
  return s;
}

// ---------- Who's at the table: dislikes and "prefers mild" (ranking, never filtering) ----------

/** One person disliking one food costs about as much as your own dislike. */
export const DISLIKE_PENALTY = 4;
/** A spicy recipe, per person who prefers mild. */
export const SPICY_PENALTY = 4;

const SPICY_TAGS = ['spicy', 'hot', 'extra spicy', 'fiery'];
const SPICY_WORDS = [
  'chili', 'chile', 'chilli', 'jalapeno', 'jalapeño', 'habanero', 'serrano', 'cayenne', 'chipotle', 'sriracha',
  'hot sauce', 'red pepper flake', 'chili flake', 'gochujang', 'gochugaru', 'harissa', 'sambal', 'scotch bonnet',
  'thai chili', 'bird eye', 'ghost pepper', 'buffalo sauce', 'wasabi', 'chili oil', 'chili crisp', 'cajun seasoning',
];
const SPICY_RES = SPICY_WORDS.map((w) => new RegExp(`\\b${w}`));
const SPICY_TITLE = /\b(spicy|fiery|hot wings?|diablo|vindaloo|nashville hot)\b/i;
/** Labels that name a hot ingredient but say it's mild. */
const NOT_SPICY = ['chile relleno mild', 'mild chili'];

/** True for recipes that are likely spicy: a spicy tag, or a hot ingredient like chili or jalapeño. */
export function isSpicy(recipe: Recipe): boolean {
  if (recipe.tags.some((t) => SPICY_TAGS.includes(t.toLowerCase()))) return true;
  if (SPICY_TITLE.test(recipe.title)) return true;
  return recipe.ingredients.some((ing) => {
    const n = [ing.name, ...(ing.contains ?? [])].join(' ').toLowerCase();
    if (NOT_SPICY.some((w) => n.includes(w))) return false;
    return SPICY_RES.some((re) => re.test(n));
  });
}

/** True if the recipe has this food (ingredient, what a product contains, or a tag). */
export function recipeHasFood(recipe: Recipe, food: string): boolean {
  const f = food.toLowerCase().trim();
  if (!f) return false;
  if (recipe.tags.some((t) => t.toLowerCase() === f)) return true;
  return recipe.ingredients.some((ing) =>
    [ing.name, ...(ing.contains ?? [])].some((n) => ingredientMentions(n, f) || coreName(n) === coreName(f)),
  );
}

/** How much less a recipe should rank for the people at the table. 0 = nobody minds. */
export function tablePenalty(recipe: Recipe, prefs: TablePrefs | undefined): number {
  if (!prefs) return 0;
  const disliked = prefs.dislikes.filter((d) => recipeHasFood(recipe, d.food)).length;
  const spicy = prefs.mild.length > 0 && isSpicy(recipe) ? prefs.mild.length : 0;
  return disliked * DISLIKE_PENALTY + spicy * SPICY_PENALTY;
}

/** "Sam doesn't like mushrooms", "Spicy: Mia prefers mild". Empty when nobody minds. */
export function tableNotes(recipe: Recipe, prefs: TablePrefs | undefined): string[] {
  if (!prefs) return [];
  const byPerson = new Map<string, string[]>();
  for (const d of prefs.dislikes) {
    if (!recipeHasFood(recipe, d.food)) continue;
    byPerson.set(d.who, [...(byPerson.get(d.who) ?? []), d.food]);
  }
  const notes = [...byPerson].map(([who, foods]) => tr('tonight.table.doesntLike', { who, foods: listFoods(foods) }));
  if (prefs.mild.length && isSpicy(recipe)) {
    const names = prefs.mild.map((n) => (n === 'you' ? tr('tonight.table.you') : n));
    const key = names.length > 1 ? 'tonight.table.mildMany' : prefs.mild[0] === 'you' ? 'tonight.table.mildYou' : 'tonight.table.mildOne';
    notes.push(tr(key, { names: listFoods(names) }));
  }
  return notes;
}

function listFoods(xs: string[]): string {
  return joinList(xs);
}

/** "If you like onion, try shallot": the why, in the app's language. */
const ADJACENT_WHY: Record<string, TKey> = {
  'onion>shallot': 'tonight.adjacent.onionShallot',
  'onion>leek': 'tonight.adjacent.onionLeek',
  'garlic>shallot': 'tonight.adjacent.garlicShallot',
  'spinach>swiss chard': 'tonight.adjacent.spinachSwissChard',
  'spinach>arugula': 'tonight.adjacent.spinachArugula',
  'lettuce>arugula': 'tonight.adjacent.lettuceArugula',
  'cheddar>gruyere': 'tonight.adjacent.cheddarGruyere',
  'cheddar>gouda': 'tonight.adjacent.cheddarGouda',
  'potato>sweet potato': 'tonight.adjacent.potatoSweetPotato',
  'chicken>turkey': 'tonight.adjacent.chickenTurkey',
  'beef>lamb': 'tonight.adjacent.beefLamb',
  'basil>mint': 'tonight.adjacent.basilMint',
  'lemon>lime': 'tonight.adjacent.lemonLime',
  'pasta>gnocchi': 'tonight.adjacent.pastaGnocchi',
  'rice>quinoa': 'tonight.adjacent.riceQuinoa',
  'bacon>pancetta': 'tonight.adjacent.baconPancetta',
  'salsa>pico de gallo': 'tonight.adjacent.salsaPicoDeGallo',
};

/** Ingredients the user likes, mapped to adjacent ones they haven't tried. */
export function adjacentSuggestions(
  taste: TasteModel,
  alreadyKnown: string[],
): { name: string; because: string; why: string }[] {
  const out: { name: string; because: string; why: string }[] = [];
  const liked = [...taste.ingredient.entries()]
    .filter(([, v]) => v >= 2)
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k);
  for (const l of liked) {
    for (const adj of ADJACENT[l] ?? []) {
      if (alreadyKnown.some((k) => ingredientMatches(k, adj.name))) continue;
      if (out.some((o) => o.name === adj.name)) continue;
      const whyKey = ADJACENT_WHY[`${l}>${adj.name}`];
      out.push({ name: adj.name, because: l, why: whyKey ? tr(whyKey) : adj.why });
    }
  }
  return out;
}

/** True if a single ingredient conflicts with any allergy (groups expanded). */
export function isAllergen(ingredient: string, allergies: string[]): boolean {
  return violatesAllergies(
    { id: '', title: '', minutes: 0, kind: 'assembly', tags: [], steps: [], ingredients: [{ name: ingredient, use: 'some' }] },
    allergies,
  );
}

/** Hard allergy check. Never treat allergies as a preference. */
export function violatesAllergies(recipe: Recipe, allergies: string[]): boolean {
  if (allergies.length === 0) return false;
  const hasAllergen = allergenCheck(allergies);
  // Packaged products also list what they contain ("pesto" → pine nut, parmesan), and
  // common ones are known by name even when a recipe doesn't say (domain/packagedAllergens).
  return recipe.ingredients.some(
    (ing) => hasAllergen(ing.name) || (ing.contains ?? []).some(hasAllergen) || hiddenAllergens(ing.name).some(hasAllergen),
  );
}

/**
 * "Does this food name conflict with these allergies?", remembered per set of allergies
 * and per name: every screen checks every recipe in the bank, and recipes share ingredients.
 */
function allergenCheck(allergies: string[]): (name: string) => boolean {
  const key = JSON.stringify(allergies);
  let check = allergenChecks.get(key);
  if (!check) {
    const terms = allergies.map((a) => a.toLowerCase().trim()).filter(Boolean);
    const groupList = (group: string) => ({ words: ALLERGEN_GROUPS[group].map((w) => allergenWord(w, true)), free: FREE_FROM[group] });
    const lists = terms.flatMap((a) => {
      // An allergy group ("dairy"; in Spanish "lácteos") stands for its words.
      const group = own(ALLERGEN_GROUPS, a) ? a : own(SPANISH_ALLERGEN_GROUPS, fold(a));
      if (group) return [groupList(group)];
      // Anything else for itself, and for the groups it names another way ("tree nut", "lactose").
      return [{ words: [allergenWord(a, false)], free: undefined }, ...typedGroups(a).map(groupList)];
    });
    check = memoString((name: string) => {
      const n = name.toLowerCase();
      if (terms.includes(n)) return true;
      // The English, brand-resolved name too: "ajonjolí" is sesame seed, Nutella a hazelnut spread.
      // A free-from label on either name holds ("vegan butter").
      const en = matchName(name);
      const names = en === n ? [n] : [n, en];
      const folded = names.map(fold);
      return lists.some(
        ({ words, free }) =>
          !folded.some((f) => free?.test(f)) && words.some((w) => names.some((x, i) => hasAllergenWord(x, folded[i], w))),
      );
    });
    if (allergenChecks.size >= 50) allergenChecks.clear();
    allergenChecks.set(key, check);
  }
  return check;
}

const allergenChecks = new Map<string, (name: string) => boolean>();

interface AllergenWord {
  word: string;
  /** Without accents, as names are compared. */
  folded: string;
  /**
   * Foods that never hold it, also under the name it stands for ("crema" is cream), and for
   * an allergy group the same food made without it (MADE_WITHOUT).
   */
  safe: RegExp | undefined;
  /** For a food you type in the plural, its singular as a whole word (singularOf). */
  singular?: RegExp;
}

const allergenWord = (word: string, inGroup: boolean): AllergenWord => {
  const look = (m: Record<string, RegExp | undefined>) => own(m, word) ?? own(m, coreName(word));
  const patterns = [look(NOT_ALLERGEN), inGroup ? look(MADE_WITHOUT) : undefined].filter((p): p is RegExp => p !== undefined);
  return {
    word,
    folded: fold(word),
    safe: patterns.length ? safe(...patterns) : undefined,
    singular: inGroup ? undefined : singularOf(word),
  };
};

/**
 * A food typed in the plural, in the singular as a whole word: "almonds" are in "almond
 * milk" and "clams" in "clam juice". A whole word only, as "oat" is in "goat cheese" and
 * "pea" in "peanut"; the name as typed still counts anywhere. Undefined unless it's a plural.
 */
function singularOf(typed: string): RegExp | undefined {
  const plural = fold(typed);
  // A plural of letters only: "red 40" isn't read as "red".
  if (!/^[a-z][a-z -]*s$/.test(plural)) return undefined;
  // The singular as the app reads it ("cherries" → cherry, "almendras" → almendra), and the
  // plural less its -s or -es where its rules take too much or too little: "brioches" is
  // brioche, not brioch, and "mangoes" mango, not mangoe.
  const forms = new Set([fold(normalizeName(typed)), plural.slice(0, -1), plural.replace(/([a-z]{3,}o)es$/, '$1')]);
  forms.delete(plural);
  // Whole words, the last of three letters or more: "des" isn't read as "de".
  const words = [...forms].filter((f) => /^(?:[a-z]+[ -])*[a-z]{3,}$/.test(f)).map((f) => f.replace(/[ -]/g, '[\\s-]+'));
  return words.length ? new RegExp(`\\b(?:${words.join('|')})(?:e?s)?\\b`) : undefined;
}

/**
 * The food name holds this allergen word ("buttermilk" holds milk), other than in a food
 * that never holds the allergen (NOT_ALLERGEN). Those are taken out and the rest of the
 * name still counts: "coconut milk and butter" holds butter. A food typed in the plural
 * also counts in the singular: "almond milk" holds almonds.
 */
function hasAllergenWord(name: string, folded: string, { word, folded: w, safe, singular }: AllergenWord): boolean {
  const rest = safe ? folded.replace(safe, ' ') : folded;
  if (rest === folded) return folded.includes(w) || singular?.test(folded) || sameFood(name, word);
  const left = rest.replace(/\s+/g, ' ').trim();
  return left !== '' && (left.includes(w) || singular?.test(left) || sameFood(left, word));
}

/**
 * The name is this allergen word, in other words ("anchovies", or in Spanish "salsa de
 * soya" for soy sauce). An allergen of several words needs a food named as fully:
 * "chicken" isn't "cream of chicken", and "white chocolate" isn't any chocolate.
 */
function sameFood(name: string, word: string): boolean {
  if (word.includes(' ') && !(coreName(name).includes(' ') && coreName(word).includes(' '))) return false;
  return ingredientMatches(name, word);
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Allergy groups typed in Spanish (accents ignored) → the English group. Safety: keep these broad. */
const SPANISH_ALLERGEN_GROUPS: Record<string, string> = {
  lacteo: 'dairy',
  lacteos: 'dairy',
  'productos lacteos': 'dairy',
  gluten: 'gluten',
  trigo: 'wheat',
  marisco: 'shellfish',
  mariscos: 'shellfish',
  crustaceos: 'shellfish',
  nuez: 'nuts',
  nueces: 'nuts',
  'frutos secos': 'nuts',
  'nueces de arbol': 'tree nuts',
  cacahuate: 'peanut',
  cacahuates: 'peanut',
  cacahuete: 'peanut',
  cacahuetes: 'peanut',
  mani: 'peanut',
  manies: 'peanut',
  huevo: 'egg',
  huevos: 'egg',
  pescado: 'fish',
  pescados: 'fish',
  soya: 'soy',
  soja: 'soy',
  ajonjoli: 'sesame',
  sesamo: 'sesame',
};

/**
 * Allergy groups typed another way, as typedGroups() reads them, other than the groups'
 * own names. Safety: keep these broad. A group only adds to what the typed words flag.
 */
const TYPED_ALLERGEN_GROUPS: Record<string, string[]> = {
  milk: ['dairy'],
  'cow milk': ['dairy'],
  'cows milk': ['dairy'],
  'milk protein': ['dairy'],
  'milk products': ['dairy'],
  'dairy products': ['dairy'],
  // Lactose intolerance: all of dairy is the safe reading.
  lactose: ['dairy'],
  casein: ['dairy'],
  whey: ['dairy'],
  // Milk in Spanish, as for "milk": the word still counts for itself too.
  leche: ['dairy'],
  celiac: ['gluten'],
  coeliac: ['gluten'],
  'celiac disease': ['gluten'],
  'coeliac disease': ['gluten'],
  nut: ['nuts'],
  'tree nut': ['tree nuts'],
  treenut: ['tree nuts'],
  treenuts: ['tree nuts'],
  groundnut: ['peanuts'],
  groundnuts: ['peanuts'],
  'shell fish': ['shellfish'],
  crustacean: ['shellfish'],
  crustaceans: ['shellfish'],
  mollusc: ['shellfish'],
  molluscs: ['shellfish'],
  mollusk: ['shellfish'],
  mollusks: ['shellfish'],
  seafood: ['fish', 'shellfish'],
  'sea food': ['fish', 'shellfish'],
  fishes: ['fish'],
  finfish: ['fish'],
  'fin fish': ['fish'],
  'egg white': ['eggs'],
  'egg whites': ['eggs'],
  'egg yolk': ['eggs'],
  'egg yolks': ['eggs'],
  soya: ['soy'],
  soybean: ['soy'],
  soybeans: ['soy'],
  'soy bean': ['soy'],
  'soy beans': ['soy'],
  'soya bean': ['soy'],
  'soya beans': ['soy'],
  'sesame seed': ['sesame'],
  'sesame seeds': ['sesame'],
};

/**
 * The allergy groups an allergy typed another way names: "tree-nut", "shell fish", "cow's
 * milk", "peanut allergy", "lactose intolerant", "gluten free", "celiac".
 */
function typedGroups(allergy: string): string[] {
  const a = fold(allergy)
    .replace(/['’]/g, '')
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:no|allergic to|allergy to) /, '')
    .replace(/ (?:allerg(?:y|ies|ic)|intoleran(?:ce|t)|sensitiv(?:e|ity)|free)$/, '');
  if (own(ALLERGEN_GROUPS, a)) return [a];
  const spanish = own(SPANISH_ALLERGEN_GROUPS, a);
  return spanish ? [spanish] : (own(TYPED_ALLERGEN_GROUPS, a) ?? []);
}

// The words of each allergy group. A word counts anywhere in a name ("buttermilk",
// "cheesecake", "walnuts"), so keep them long enough not to turn up in other foods:
// not "ale" (kale), "eel" (orange peel), "lassi" (classic), "jack" (jackfruit).

const DAIRY = [
  'milk', 'cream', 'butter', 'cheese', 'yogurt', 'yoghurt', 'ghee', 'whey', 'casein', 'lactose', 'kefir', 'skyr', 'labneh', 'quark',
  'creme fraiche', 'crema', 'half-and-half', 'half and half', 'half & half', 'custard', 'gelato', 'dulce de leche', 'white chocolate',
  'chocolate chip', 'nutella', 'hazelnut spread',
  'cheddar', 'mozzarella', 'parmesan', 'feta', 'gruyere', 'gouda', 'provolone', 'brie', 'ricotta', 'mascarpone', 'paneer', 'burrata',
  'halloumi', 'queso', 'cotija', 'pecorino', 'romano', 'asiago', 'gorgonzola', 'roquefort', 'camembert', 'fontina', 'havarti', 'emment',
  'manchego', 'monterey jack', 'pepper jack', 'colby', 'muenster',
  // Made with milk, cream, butter or cheese.
  'alfredo', 'bechamel', 'tzatziki', 'raita', 'ranch', 'pesto', 'caesar', 'brioche', 'croissant',
  // Most protein powder is whey or casein; plant protein says so.
  'protein powder',
  // Cream liqueurs and eggnog (rompope is Mexican eggnog).
  'baileys', 'rumchata', 'eggnog', 'rompope',
];

// Wheat, barley and rye, and what's made from them.
const GLUTEN = [
  'wheat', 'flour', 'gluten', 'barley', 'rye', 'malt', 'semolina', 'farro', 'spelt', 'bulgur', 'bulghur', 'freekeh', 'kamut', 'einkorn',
  'triticale', 'seitan', 'couscous', 'tabbouleh', 'tabouleh', 'tabouli',
  'bread', 'bun', 'bagel', 'pita', 'naan', 'tortilla', 'muffin', 'crouton', 'panko', 'cracker', 'graham', 'pretzel', 'pastry', 'pie crust',
  'pie shell', 'phyllo', 'filo', 'croissant', 'brioche', 'challah', 'baguette', 'ciabatta', 'focaccia', 'dinner roll', 'crescent roll',
  'cinnamon roll', 'hoagie roll', 'sub roll', 'kaiser roll', 'dough', 'biscuit', 'scone', 'cake', 'cookie', 'wafer', 'oreo', 'pancake',
  'waffle', 'crepe', 'batter', 'tempura', 'stuffing', 'cereal', 'caesar salad',
  // Bread rolls by name: "roll" alone would take in sushi, cabbage, summer and pork rolls, and rolled oats.
  'hero roll', 'sandwich roll', 'slider roll', 'burger roll', 'hot dog roll', 'hotdog roll', 'potato roll', 'french roll',
  'crusty roll', 'onion roll', 'parker house roll', 'yeast roll', 'cloverleaf roll', 'torpedo roll', 'bulkie roll',
  'portuguese roll', 'split-top roll', 'split top roll', 'sweet roll', 'hawaiian roll',
  // Mexican bread rolls ("bolillos", "teleras") by the start of the word: the Spanish dictionary reads
  // the whole words as any roll, and as allergy words they would take in sushi rolls too.
  'bolill', 'teler',
  // Matzo is made from wheat, spelt, rye or barley. Oat matzo is the exception (MADE_WITHOUT).
  'matzo', 'matza',
  // Flatbreads. Roti isn't rotisserie chicken (NOT_ALLERGEN). Injera is made from teff, but often with wheat
  // or barley flour in it too; gluten-free injera says so.
  'roti', 'injera',
  'pasta', 'noodle', 'spaghetti', 'penne', 'macaroni', 'fettuccine', 'fettucine', 'linguine', 'linguini', 'rigatoni', 'ziti', 'rotini',
  'fusilli', 'farfalle', 'orecchiette', 'tagliatelle', 'pappardelle', 'bucatini', 'cavatappi', 'campanelle', 'gemelli', 'manicotti',
  'cannelloni', 'ravioli', 'tortellini', 'tortelloni', 'agnolotti', 'capellini', 'vermicelli', 'orzo', 'pastina', 'ditalini', 'acini',
  'lasagna', 'lasagne', 'gnocchi', 'spaetzle', 'pierog', 'perog', 'pelmen', 'udon', 'ramen', 'soba', 'somen', 'lo mein', 'chow mein',
  'wonton', 'dumpling', 'gyoza', 'potsticker', 'egg roll', 'spring roll', 'empanada',
  // Mac and cheese is macaroni; "mac" alone would take in macadamia and mackerel. The name is
  // also read as matchName spells it, so "Mac & Cheese" and "mac 'n' cheese" count too.
  'mac and cheese',
  // Sauces and mixes made with wheat, and beer, brewed from barley or wheat.
  'soy sauce', 'shoyu', 'teriyaki', 'hoisin', 'oyster sauce', 'ponzu', 'gochujang', 'doenjang', 'kecap', 'roux', 'gravy',
  'cream of chicken', 'cream of mushroom', 'cream of celery', 'cream of potato', 'imitation crab', 'surimi', 'beer', 'stout', 'lager',
  // The English name reads "cerveza oscura" as beer, but not "1 lata de cerveza" or "una cerveza": keep the word.
  'cerveza',
];

const EGG = [
  'egg', 'mayo', 'aioli', 'meringue', 'hollandaise', 'bearnaise', 'custard', 'brioche', 'challah', 'tartar sauce', 'caesar',
  'ranch dressing', 'wonton', 'lo mein', 'quiche', 'frittata', 'omelet', 'souffle', 'pavlova',
  // Egg liqueurs.
  'advocaat', 'rompope',
];

const TREE_NUTS = [
  'almond', 'walnut', 'pecan', 'cashew', 'pistachio', 'hazelnut', 'filbert', 'pine nut', 'pignoli', 'pinoli', 'macadamia', 'brazil nut',
  'nuts', 'mixed nut', 'nut butter', 'nut milk', 'marzipan', 'nutella', 'praline', 'frangipane', 'gianduja', 'nougat', 'baklava',
  'amaretti', 'pesto',
  // Not water chestnuts or chestnut mushrooms (MADE_WITHOUT).
  'chestnut',
  // Orgeat is almond syrup; amaretto, falernum and crème de noyaux are made with almonds
  // or apricot kernels, Frangelico with hazelnuts, nocino with walnuts.
  'orgeat', 'amaretto', 'frangelico', 'nocino', 'noyaux', 'falernum',
];

// Mexican mazapán is made of peanuts (the Spanish dictionary reads it as marzipan, a tree nut).
const PEANUT = ['peanut', 'groundnut', 'satay', 'arachis', 'mazapan'];

const FISH = [
  'fish', 'anchov', 'salmon', 'tuna', 'cod', 'tilapia', 'sardine', 'mackerel', 'trout', 'halibut', 'haddock', 'pollock', 'pollack',
  'snapper', 'bass', 'mahi', 'herring', 'flounder', 'sole', 'branzino', 'grouper', 'swai', 'barramundi', 'arctic char', 'bonito', 'dashi',
  'katsuobushi', 'worcester', 'caesar', 'nam pla', 'caviar', 'tobiko', 'masago', 'ikura', 'lox', 'gravlax', 'bacalao', 'bacalhau',
  'kipper', 'imitation crab', 'surimi', 'kamaboko', 'furikake', 'unagi',
  // Hake, eel and corvina by their Spanish names: "hake" and "eel" would take in milkshakes and orange peel.
  'merluza', 'anguila', 'corvina',
];

// Crustaceans and molluscs.
const SHELLFISH = [
  'shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'crayfish', 'crawfish', 'langoustine', 'langostino', 'scampi', 'krill', 'scallop',
  'clam', 'mussel', 'oyster', 'squid', 'calamari', 'octopus', 'cuttlefish', 'abalone', 'cockle', 'whelk', 'conch',
];

const SOY = [
  'soy', 'tofu', 'edamame', 'miso', 'tempeh', 'tamari', 'shoyu', 'natto', 'teriyaki', 'hoisin', 'ponzu', 'gochujang', 'doenjang', 'kecap',
  'black bean sauce', 'bean curd', 'yuba', 'okara',
  // Spain's soy: "lecitina de soja", "proteína de soja".
  'soja',
];

const SESAME = [
  'sesame', 'tahin', 'hummus', 'houmous', 'halva', 'zaatar', "za'atar", 'za atar', 'furikake', 'gomasio', 'gomashio', 'benne',
  'baba ganoush', 'baba ghanoush', 'everything bagel',
];

/** Common allergen groups → ingredient words that contain them. */
const ALLERGEN_GROUPS: Record<string, string[]> = {
  dairy: DAIRY,
  gluten: GLUTEN,
  wheat: GLUTEN,
  shellfish: SHELLFISH,
  nuts: [...TREE_NUTS, ...PEANUT],
  'tree nuts': TREE_NUTS,
  peanut: PEANUT,
  peanuts: PEANUT,
  egg: EGG,
  eggs: EGG,
  fish: FISH,
  soy: SOY,
  sesame: SESAME,
};

/**
 * Names that say a food is free of the allergen ("gluten-free pasta", "vegan butter"): the
 * group's words don't count in them. Only claims that hold: not "non-dairy" (non-dairy
 * creamer can hold milk protein), "lactose-free" (still milk) or, for a wheat allergy,
 * "gluten-free" (gluten-free food can be made with wheat starch).
 */
const FREE_FROM: Record<string, RegExp | undefined> = {
  dairy: /\b(?:vegan|dairy[- ]free)\b/,
  gluten: /\bgluten[- ]free\b/,
  egg: /\b(?:vegan|egg[- ]free|eggless)\b/,
  eggs: /\b(?:vegan|egg[- ]free|eggless)\b/,
};

/** One pattern from several, to take out every match. */
const safe = (...patterns: RegExp[]) => new RegExp(patterns.map((p) => p.source).join('|'), 'g');

// A pattern ending in $ is the food itself, with words before it only describing it
// ("creamy peanut butter", "canned light coconut milk"). Food made with it may hold the
// allergen: "peanut butter cups" (milk chocolate), "butternut squash soup" (cream).
// Cookie butter (Biscoff spread) is ground cookies: what those hold is up to packagedAllergens.
const NUT_BUTTER = /(?:\b(?:creamy|crunchy|smooth|chunky) )?\b(?:peanut|almond|cashew|pistachio|hazelnut|walnut|pecan|macadamia|sunflower(?: seed)?|pumpkin seed|seed|nut|soy ?nut|cocoa|cacao|apple|pumpkin|cookie) butters?$/;
const PLANT_MILK = /\b(?:coconut|almond|oat|soy|soya|rice|cashew|hemp|pea|flax(?:seed)?|macadamia|hazelnut|pistachio|walnut|nut)(?: milk)? (?:milk|cream|creamer|yogurt|yoghurt)s?$|\bcream of coconut$/;
const CREAM = [PLANT_MILK, NUT_BUTTER, /\bcream of tartar\b/, /\bcream sodas?$/];
// Ginger, root and birch beer are soft drinks, also in Spanish ("cerveza de raíz" is root beer).
const SODA_BEER = [/\b(?:ginger|root|birch) ?beers?\b/, /\bcervezas? de (?:jengibre|raiz)\b/];
// Pasta made from something other than wheat says so: "chickpea pasta", "brown rice ditalini".
const GF_PASTA = /\b(?:chickpea|lentil|black bean|edamame|soybean|rice|corn|quinoa|zucchini|konjac) (?:pastas?|ditalini)$/;
// Bread and butter pickles are sweet pickles, with no bread or butter in them. Jars say "chips"
// or "spears" for the cut: "bread & butter chips", "bread 'n' butter zucchini pickles". Not bread
// and butter pudding, nor "bread and butter and pickles".
const BREAD_AND_BUTTER =
  /\bbread[\s-]*(?:(?:and|&|['’]?n['’]?)[\s-]*)?butter[\s-]+(?:(?:(?!(?:and|or|with)\b)[a-z]+[\s-]+){0,2}pickle[sd]?|chips?|spears?)\b/;
const GF_FLOUR = /\b(?:almond|coconut|(?:brown |sweet |white |glutinous )?rice|chickpea|garbanzo(?: bean)?|tapioca|cassava|potato|sorghum|teff|millet|corn|buckwheat|quinoa|amaranth|arrowroot|banana|lupin|hazelnut|cashew|pistachio|walnut|pecan|peanut|tiger ?nut|sunflower(?: seed)?|flax(?:seed)?|lentil|chestnut|plantain) ?flours?$/;

/**
 * Foods whose names hold an allergen word but never the allergen, by allergen word:
 * no butter in butternut squash or peanut butter, no egg in eggplant, no wheat in
 * buckwheat, no oyster in oyster crackers. Only foods that never hold it go here; they
 * hold for any allergy, a group or one you type.
 */
const NOT_ALLERGEN: Record<string, RegExp | undefined> = {
  // Dairy
  milk: safe(PLANT_MILK),
  cream: safe(...CREAM),
  // Cream's, and in Spanish peanut butter and coconut cream. "Crema de leche" is cream.
  crema: safe(...CREAM, /\bcrema de (?:cacahuates?|cacahuetes?|mani|coco)$/),
  yogurt: safe(PLANT_MILK),
  yoghurt: safe(PLANT_MILK),
  butter: safe(NUT_BUTTER, /\bbutternut(?: squash(?:es)?)?$/, /\bbuttercup squash(?:es)?$/, /\bbutter ?beans?$/, /\bbutter(?:head)? lettuce$/, /\bbutterflied\b/, BREAD_AND_BUTTER),
  cheese: safe(/\bcheesecloth\b/),
  romano: safe(/\bromano beans?\b/),
  ranch: safe(/\brancher[oa]s?\b/),
  // Gluten
  wheat: safe(/\bbuckwheat\b/),
  // Only a word that starts with it is the roll: "crema pastelera" is pastry cream, a "coctelera" a shaker.
  teler: safe(/\w+teler\w*/),
  // "Pasta de tomate" is Spanish for tomato paste.
  pasta: safe(/\bpasta sauces?$/, /\bpasta de tomate$/),
  spaghetti: safe(/\bspaghetti squash(?:es)?$/),
  bagel: safe(/\bbagel seasoning$/),
  bread: safe(/\bbreadfruits?\b/, /\bsweetbreads?\b/, BREAD_AND_BUTTER),
  bun: safe(/\bbunch(?:es|ing)?\b/),
  roti: safe(/\brotiss?er\w*/),
  // Pepitas are pumpkin seeds.
  pita: safe(/\bpita(?:ha)?yas?\b/, /\b(?:papitas?|pepitas?)\b/),
  cake: safe(/\brice cakes?$/),
  malt: safe(/\bmalt(?:odextrin|ose|itol)\b/),
  rye: safe(/\b(?:air ?)?fryers?\b/),
  beer: safe(...SODA_BEER),
  cerveza: safe(...SODA_BEER),
  // Nuts: peanuts are legumes and coconut isn't a tree nut.
  nuts: safe(/\b(?:dough|do|coco|pea|ground)nuts\b/, /\bwater chestnuts\b/),
  'nut butter': safe(/\b(?:pea|ground|coco)nut butters?\b/),
  'nut milk': safe(/\b(?:pea|ground|coco)nut milks?\b/),
  // Mexican mazapán is peanut, but marzipan named in English is almond paste.
  mazapan: safe(/\bmarzipans?\b/),
  // Egg
  egg: safe(/\beggplants?$/, /\bvegg(?:ies|ie|y)\b/, /\breggiano\b/),
  // Fish and shellfish: crayfish and cuttlefish are shellfish.
  fish: safe(/\b(?:shell|cray|craw|jelly|star|cuttle)fish\b/),
  tuna: safe(/\baceitunas?\b/),
  sole: safe(/\bposoles?\b/),
  caviar: safe(/\b(?:texas|cowboy|eggplant) caviar\b/),
  crab: safe(/\bcrab ?apples?\b/),
  lobster: safe(/\blobster mushrooms?\b/),
  oyster: safe(/\boyster (?:mushrooms?|crackers?)\b/),
  scallop: safe(/\bscalloped\b/),
  conch: safe(/\bconch(?:as?|iglie|iglioni)\b/),
  // Soy
  tamari: safe(/\btamarinds?\b/),
  natto: safe(/\bannatto\b/),
};

/**
 * The same food made without the allergen: corn tortillas and rice noodles hold no gluten,
 * plant protein powder no milk. Only for an allergy group, like the free-from labels above:
 * someone who types "tortilla" or "protein powder" as an allergy means every one.
 */
const MADE_WITHOUT: Record<string, RegExp | undefined> = {
  // Dairy: most protein powder is whey or casein; plant protein says so.
  'protein powder': safe(/\b(?:pea|soy|rice|brown rice|hemp|pumpkin seed|plant|plant[- ]based) protein powders?$/),
  // Gluten
  flour: safe(GF_FLOUR),
  tortilla: safe(/\bcorn tortillas?$/, /\btortillas? de maiz$/),
  noodle: safe(
    /\b(?:rice|rice vermicelli|glass|cellophane|mung bean|bean thread|sweet potato(?: starch)?|potato starch|shirataki|konjac|kelp|zucchini|squash|vegetable|veggie|tofu) noodles?$/,
  ),
  vermicelli: safe(/\b(?:rice vermicelli|vermicelli rice)(?: noodles?)?$/),
  pasta: safe(GF_PASTA),
  ditalini: safe(GF_PASTA),
  // Oat matzo is made for people who can't have gluten.
  matzo: safe(/\boat matzo(?:h|t)?s?$/),
  matza: safe(/\boat matzah?s?$/),
  rye: safe(/\brye whiske?y\b/),
  // Tree nuts: water chestnuts and chestnut mushrooms aren't chestnuts, in Spanish either. For the
  // group only, so "chestnut" typed as an allergy keeps counting everything named for it.
  chestnut: safe(/\bwater chestnuts?\b/, /\bcastanas? de agua\b/, /\bchestnut mushrooms?\b/),
};
