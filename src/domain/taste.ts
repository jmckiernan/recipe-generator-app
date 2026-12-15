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
    // own(): a like typed as "constructors" isn't a table entry (it made Tonight throw).
    for (const adj of own(ADJACENT, l) ?? []) {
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
  return recipe.ingredients.some((ing) => holdsAllergen(ing, hasAllergen));
}

/** The ingredients of a recipe that hold an allergen, by name, for saying which ones. */
export function allergenIngredients(recipe: Recipe, allergies: string[]): string[] {
  if (allergies.length === 0) return [];
  const hasAllergen = allergenCheck(allergies);
  return recipe.ingredients.filter((ing) => holdsAllergen(ing, hasAllergen)).map((ing) => ing.name);
}

// Packaged products also list what they contain ("pesto" → pine nut, parmesan), and
// common ones are known by name even when a recipe doesn't say (domain/packagedAllergens).
const holdsAllergen = (ing: Recipe['ingredients'][number], hasAllergen: (name: string) => boolean) =>
  hasAllergen(ing.name) || (ing.contains ?? []).some(hasAllergen) || hiddenAllergens(ing.name).some(hasAllergen);

/**
 * "Does this food name conflict with these allergies?", remembered per set of allergies
 * and per name: every screen checks every recipe in the bank, and recipes share ingredients.
 */
function allergenCheck(allergies: string[]): (name: string) => boolean {
  const key = JSON.stringify(allergies);
  let check = allergenChecks.get(key);
  if (!check) {
    const terms = allergies.map((a) => a.toLowerCase().trim()).filter(Boolean);
    // An allergy group ("dairy", "milk", "tree-nut", "lactose intolerant"; in Spanish "lácteos")
    // stands for its words; anything else for itself, in the singular too. Several in one
    // ("peanuts and tree nuts") each count.
    const lists = terms.flatMap(allergyParts).map((typed) => {
      const a = allergyName(typed);
      const group = groupOf(a);
      return {
        words: group ? ALLERGEN_GROUPS[group].map((w) => allergenWord(w, true)) : [typedFood(a)],
        free: group ? FREE_FROM[group] : undefined,
      };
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
  /** For a food you type: how its names are found in a food's name (typedFood). */
  whole?: RegExp;
}

const allergenWord = (word: string, inGroup: boolean): AllergenWord => {
  const look = (m: Record<string, RegExp | undefined>) => own(m, word) ?? own(m, coreName(word));
  const patterns = [look(NOT_ALLERGEN), inGroup ? look(MADE_WITHOUT) : undefined].filter((p): p is RegExp => p !== undefined);
  return { word, folded: fold(word), safe: patterns.length ? safe(...patterns) : undefined };
};

/**
 * The food name holds this allergen word ("buttermilk" holds milk), other than in a food
 * that never holds the allergen (NOT_ALLERGEN). Those are taken out and the rest of the
 * name still counts: "coconut milk and butter" holds butter. A food typed in the plural
 * also counts in the singular: "almond milk" holds almonds.
 */
function hasAllergenWord(name: string, folded: string, { word, folded: w, safe, whole }: AllergenWord): boolean {
  // A food you type is found as typedFood says; a group's words anywhere in the name.
  const found = (s: string) => (whole ? whole.test(s) : s.includes(w));
  const rest = safe ? folded.replace(safe, ' ') : folded;
  if (rest === folded) return found(folded) || sameFood(name, word);
  const left = rest.replace(/\s+/g, ' ').trim();
  return left !== '' && (found(left) || sameFood(left, word));
}

/**
 * The allergy itself, without the words people put around it: "peanut allergy", "allergic
 * to shrimp", "lactose intolerance", "dairy-free", "no nuts"; in Spanish "alergia al
 * maní", "intolerancia a la lactosa", "sin gluten".
 */
function allergyName(typed: string): string {
  const name = typed
    .replace(/^(?:(?:an? )?(?:allerg(?:y|ies|ic)|intoleran(?:ce|t)|sensitiv(?:e|ity)) (?:to|of) |no )/, '')
    .replace(/^(?:al[eé]rgi(?:a|c[oa])|intoleran(?:cia|te)|sensibilidad) (?:a la |a los |a las |al |a |de la |del |de )|^sin /, '')
    // What's left of "… y a las nueces" once the allergies in it are apart.
    .replace(/^(?:a la |a los |a las |al |a )/, '')
    .replace(/[\s-]+(?:allerg(?:y|ies|ic)|intoleran(?:ce|t)|sensitiv(?:e|ity)|free)$/, '')
    .trim();
  return name || typed;
}

/**
 * An allergy typed with others in it ("peanuts and tree nuts", "dairy/eggs", "gluten y
 * lácteos"): the whole and each part. Half and half is one food.
 */
function allergyParts(typed: string): string[] {
  if (normalizeName(typed) === 'half and half') return [typed];
  const parts = typed
    .split(/\s+(?:and|or|plus|y|o)\s+|\s*[/;&+]\s*/)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  return parts.length > 1 ? [typed, ...parts] : [typed];
}

/** The allergy group an allergy names, in English or Spanish ("milk", "lácteos", "tree-nut", "celiac"), if any. */
function groupOf(name: string): string | undefined {
  if (own(ALLERGEN_GROUPS, name)) return name;
  const key = fold(name).replace(/['’]/g, '').replace(/[^a-z\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (own(ALLERGEN_GROUPS, key)) return key;
  return own(GROUP_NAMES, key) ?? own(SPANISH_ALLERGEN_GROUPS, key);
}

/**
 * A food you type, under its singular and English names, plural or not: "almonds" are in
 * "almond milk" and "strawberries" in "strawberry jam"; in Spanish "almendras" in "leche de
 * almendra" and, through the English name, in "almond flour". A name of four letters or
 * more counts inside longer words too, as foods made of it are often one word ("corn" in
 * cornstarch and popcorn), but not in foods that only look like it (NOT_ALLERGEN:
 * peppercorns, cherry tomatoes). A shorter one counts as a whole word, or in the few foods
 * made of it (SHORT_COMPOUNDS): "pea" is in split pea soup but not in peaches, "ice" isn't
 * in rice, and a stray "a" hides nothing. Not a shorter name for it: "white chocolate"
 * isn't any chocolate. A name with digits or signs is found as typed: "red 40" isn't red
 * onion.
 */
function typedFood(term: string): AllergenWord {
  const word = allergenWord(term, false);
  const typed = fold(term).replace(/\s+/g, ' ').trim();
  if (!/^[a-z][a-z' -]*$/.test(typed)) {
    // No letters or digits to go by ("—", "🥜"): only a food named exactly that (allergenCheck).
    const asTyped = /[\p{L}\p{N}]/u.test(typed) ? escapeRe(typed).replace(/ /g, '[\\s-]+') : '(?!)';
    return { ...word, whole: new RegExp(asTyped) };
  }
  const singular = fold(normalizeName(term)).trim();
  const english = fold(matchName(term)).trim();
  const words = singular.split(' ');
  const shorter = english.split(' ').every((w) => words.includes(w)) && english.split(' ').length < words.length;
  // The plural less its -s or -es where the app's singular takes too much or too little:
  // "brioches" is brioche, not brioch, and "mangoes" mango, not mangoe.
  const lessS = typed.endsWith('s') ? [typed.slice(0, -1), typed.replace(/([a-z]{3,}o)es$/, '$1')].filter((f) => f !== typed) : [];
  // Read that way only when the last word keeps three letters or more: "des" isn't "de".
  const read = [singular, shorter ? '' : english, ...lessS].filter((f) => /^(?:[a-z']+[ -])*[a-z']{3,}$/.test(f));
  const forms = new Set(read.length ? read : [typed]);
  for (const f of [...forms]) for (const other of own(SAME_FOOD, f) ?? []) forms.add(other);
  const lookAlikes = [word.safe, ...[...forms].map((f) => own(NOT_ALLERGEN, f))].filter((p): p is RegExp => p !== undefined);
  const patterns = [...forms].map((f) =>
    f.replace(/[^a-z]/g, '').length <= 3
      ? `(?<![a-z])(?:${[f, ...(own(SHORT_COMPOUNDS, f) ?? [])].map(withPlural).join('|')})(?![a-z])`
      : withPlural(f),
  );
  return { ...word, safe: lookAlikes.length ? safe(...lookAlikes) : undefined, whole: new RegExp(patterns.join('|')) };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Foods made of a short food you type, written as one word: oatmeal is oats. */
const SHORT_COMPOUNDS: Record<string, readonly string[]> = {
  oat: ['oatmeal', 'oatcake', 'oatmilk', 'oatbran'],
  pea: ['peapod'],
  tea: ['teabag'],
};

/** A singular food name as a pattern that also takes its plural: strawberr(y|ies), nue(z|ces), almond(s|es). */
function withPlural(singular: string): string {
  const pattern = escapeRe(singular).replace(/ /g, '[\\s-]+');
  if (/[^aeiou]y$/.test(singular)) return `${pattern.slice(0, -1)}(?:y|ies)`;
  if (singular.endsWith('z')) return `${pattern.slice(0, -1)}(?:z|ces)`;
  return `${pattern}(?:s|es)?`;
}

/** Foods with more than one name, for an allergy you type: prawns are shrimp, and scampi either. */
const SAME_FOOD: Record<string, readonly string[]> = {
  shrimp: ['prawn', 'scampi'],
  prawn: ['shrimp', 'scampi'],
  scampi: ['shrimp', 'prawn', 'langoustine'],
};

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

/**
 * Other names people type for an allergy group (accents, apostrophes and hyphens left out),
 * and for the allergen itself: someone allergic to milk can't have cheese either. Safety:
 * keep these broad, so crustaceans and molluscs are all shellfish.
 */
const GROUP_NAMES: Record<string, string> = {
  milk: 'dairy',
  milks: 'dairy',
  'cow milk': 'dairy',
  'cows milk': 'dairy',
  'milk products': 'dairy',
  'dairy products': 'dairy',
  'milk protein': 'dairy',
  'milk proteins': 'dairy',
  lactose: 'dairy',
  casein: 'dairy',
  whey: 'dairy',
  'wheat flour': 'wheat',
  celiac: 'gluten',
  coeliac: 'gluten',
  'celiac disease': 'gluten',
  'coeliac disease': 'gluten',
  nut: 'nuts',
  'tree nut': 'tree nuts',
  treenut: 'tree nuts',
  treenuts: 'tree nuts',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  'shell fish': 'shellfish',
  crustacean: 'shellfish',
  crustaceans: 'shellfish',
  mollusc: 'shellfish',
  molluscs: 'shellfish',
  mollusk: 'shellfish',
  mollusks: 'shellfish',
  'sea food': 'seafood',
  seafoods: 'seafood',
  fishes: 'fish',
  finfish: 'fish',
  'fin fish': 'fish',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  'soy bean': 'soy',
  'soy beans': 'soy',
  'soya bean': 'soy',
  'soya beans': 'soy',
  'sesame seed': 'sesame',
  'sesame seeds': 'sesame',
  'egg white': 'egg',
  'egg whites': 'egg',
  'egg yolk': 'egg',
  'egg yolks': 'egg',
};

/** Allergy groups typed in Spanish (accents ignored) → the English group. Safety: keep these broad. */
const SPANISH_ALLERGEN_GROUPS: Record<string, string> = {
  lacteo: 'dairy',
  lacteos: 'dairy',
  'productos lacteos': 'dairy',
  leche: 'dairy',
  'leche de vaca': 'dairy',
  lactosa: 'dairy',
  'proteina de leche': 'dairy',
  'proteina de la leche': 'dairy',
  caseina: 'dairy',
  gluten: 'gluten',
  celiaco: 'gluten',
  celiaca: 'gluten',
  celiaquia: 'gluten',
  'enfermedad celiaca': 'gluten',
  trigo: 'wheat',
  marisco: 'shellfish',
  mariscos: 'shellfish',
  crustaceo: 'shellfish',
  crustaceos: 'shellfish',
  molusco: 'shellfish',
  moluscos: 'shellfish',
  'pescados y mariscos': 'seafood',
  'pescado y marisco': 'seafood',
  'mariscos y pescados': 'seafood',
  'frutos del mar': 'seafood',
  nuez: 'nuts',
  nueces: 'nuts',
  'frutos secos': 'nuts',
  'fruto seco': 'nuts',
  'nueces de arbol': 'tree nuts',
  'nuez de arbol': 'tree nuts',
  'frutos de cascara': 'tree nuts',
  cacahuate: 'peanut',
  cacahuates: 'peanut',
  cacahuete: 'peanut',
  cacahuetes: 'peanut',
  mani: 'peanut',
  manies: 'peanut',
  huevo: 'egg',
  huevos: 'egg',
  'clara de huevo': 'egg',
  'claras de huevo': 'egg',
  'yema de huevo': 'egg',
  'yemas de huevo': 'egg',
  pescado: 'fish',
  pescados: 'fish',
  soya: 'soy',
  soja: 'soy',
  'frijol de soya': 'soy',
  'frijoles de soya': 'soy',
  'semilla de soja': 'soy',
  ajonjoli: 'sesame',
  sesamo: 'sesame',
  'semilla de sesamo': 'sesame',
  'semillas de sesamo': 'sesame',
  'semillas de ajonjoli': 'sesame',
};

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
  // Orgeat is almond syrup; amaretto, falernum and crème de noyaux are made with almonds
  // or apricot kernels, Frangelico with hazelnuts, nocino with walnuts.
  'orgeat', 'amaretto', 'frangelico', 'nocino', 'noyaux', 'falernum',
];

const PEANUT = ['peanut', 'groundnut', 'satay', 'arachis'];

const FISH = [
  'fish', 'anchov', 'salmon', 'tuna', 'cod', 'tilapia', 'sardine', 'mackerel', 'trout', 'halibut', 'haddock', 'pollock', 'pollack',
  'snapper', 'bass', 'mahi', 'herring', 'flounder', 'sole', 'branzino', 'grouper', 'swai', 'barramundi', 'arctic char', 'bonito', 'dashi',
  'katsuobushi', 'worcester', 'caesar', 'nam pla', 'caviar', 'tobiko', 'masago', 'ikura', 'lox', 'gravlax', 'bacalao', 'bacalhau',
  'kipper', 'imitation crab', 'surimi', 'kamaboko', 'furikake', 'unagi',
];

// Crustaceans and molluscs.
const SHELLFISH = [
  'shellfish', 'shrimp', 'prawn', 'crab', 'lobster', 'crayfish', 'crawfish', 'langoustine', 'langostino', 'scampi', 'krill', 'scallop',
  'clam', 'mussel', 'oyster', 'squid', 'calamari', 'octopus', 'cuttlefish', 'abalone', 'cockle', 'whelk', 'conch',
];

const SOY = [
  'soy', 'tofu', 'edamame', 'miso', 'tempeh', 'tamari', 'shoyu', 'natto', 'teriyaki', 'hoisin', 'ponzu', 'gochujang', 'doenjang', 'kecap',
  'black bean sauce', 'bean curd', 'yuba', 'okara',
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
  seafood: [...FISH, ...SHELLFISH],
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
  // Foods people type: cherry tomatoes are tomatoes, peppercorns and acorn squash hold no
  // corn, pearl barley no pear, and lemongrass and peppermint are herbs.
  corn: safe(/\bpeppercorns?\b/, /\bacorns?(?: squash(?:es)?)?\b/, /\bcornichons?\b/, /\bcornish (?:game )?hens?\b/),
  cherry: safe(/\bcherry tomato(?:e?s)?\b/, /\btomates? cherry\b/),
  pear: safe(/\bpearl(?:s|ed)?\b/, /\bspears?\b/, /\bprickly pears?\b/),
  apple: safe(/\bpineapples?\b/, /\bcustard apples?\b/),
  pine: safe(/\bpineapples?\b/),
  lemon: safe(/\blemon ?grass\b/, /\blemon (?:balm|verbena)\b/),
  pepper: safe(/\bpeppermints?\b/),
  rice: safe(/\bli(?:c|qu)orice\b/),
  beef: safe(/\bbeefsteak tomato(?:e?s)?\b/),
  honey: safe(/\bhoneydews?(?: melons?)?\b/),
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
};
