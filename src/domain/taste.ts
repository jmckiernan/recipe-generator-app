// Lightweight preference learning: explicit likes/dislikes + star ratings
// become per-ingredient and per-tag scores. No ML model needed for v1.

import type { Profile, Rating, Recipe, RecipeMark } from './types';
import { coreName, ingredientMatches } from './normalize';
import { memoString } from './memo';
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
    [ing.name, ...(ing.contains ?? [])].some((n) => ingredientMatches(n, f) || ingredientMatches(f, n) || coreName(n) === coreName(f)),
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
  // Packaged products also list what they contain ("pesto" → pine nut, parmesan).
  return recipe.ingredients.some((ing) => hasAllergen(ing.name) || (ing.contains ?? []).some(hasAllergen));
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
    // Spanish group names ("lácteos", "mariscos", "nueces") expand like the English ones.
    const expand = (a: string): string[] => ALLERGEN_GROUPS[a] ?? ALLERGEN_GROUPS[SPANISH_ALLERGEN_GROUPS[fold(a)] ?? ''] ?? [a];
    const all = terms.flatMap(expand);
    check = memoString((name: string) => {
      // "Ginger beer" is checked as "ginger soda": sodas called "beer" have no grain in them.
      const n = name.toLowerCase().replace(SODA_BEER, '$1 soda');
      return terms.includes(n) || all.some((a) => n.includes(a) || ingredientMatches(n, a));
    });
    if (allergenChecks.size >= 50) allergenChecks.clear();
    allergenChecks.set(key, check);
  }
  return check;
}

const allergenChecks = new Map<string, (name: string) => boolean>();

// Beer is brewed from barley or wheat; spirits are distilled, which leaves no gluten.
const GLUTEN = ['bread', 'pasta', 'flour', 'tortilla', 'bun', 'bagel', 'pita', 'naan', 'noodle', 'couscous', 'soy sauce', 'gnocchi', 'english muffin', 'crouton', 'wheat', 'pizza dough', 'penne', 'spaghetti', 'beer', 'stout', 'lager', 'malt', 'barley', 'cerveza'];

/** Sodas called "beer" have no grain in them. */
const SODA_BEER = /\b(ginger|root|birch) ?beer\b/g;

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

const NUT_DRINKS = ['orgeat', 'amaretto', 'frangelico', 'nocino', 'noyaux', 'falernum'];

/** Common allergen groups → ingredient words that contain them. */
const ALLERGEN_GROUPS: Record<string, string[]> = {
  dairy: ['milk', 'cheese', 'butter', 'cream', 'yogurt', 'cheddar', 'mozzarella', 'parmesan', 'feta', 'gruyere', 'gouda', 'provolone', 'brie', 'sour cream', 'baileys', 'rumchata', 'eggnog', 'rompope'],
  gluten: GLUTEN,
  wheat: GLUTEN,
  shellfish: ['shrimp', 'crab', 'lobster', 'scallop', 'clam', 'mussel', 'oyster'],
  // Orgeat is almond syrup; amaretto, falernum and crème de noyaux are made with almonds
  // or apricot kernels, Frangelico with hazelnuts, nocino with walnuts.
  nuts: ['almond', 'walnut', 'pecan', 'cashew', 'pistachio', 'hazelnut', 'peanut', 'pine nut', ...NUT_DRINKS],
  'tree nuts': ['almond', 'walnut', 'pecan', 'cashew', 'pistachio', 'hazelnut', 'pine nut', ...NUT_DRINKS],
  peanut: ['peanut'],
  peanuts: ['peanut'],
  egg: ['egg', 'mayo', 'mayonnaise', 'advocaat', 'rompope'],
  eggs: ['egg', 'mayo', 'mayonnaise', 'advocaat', 'rompope'],
  fish: ['salmon', 'tuna', 'cod', 'tilapia', 'anchovy', 'fish'],
  soy: ['soy', 'tofu', 'edamame'],
  sesame: ['sesame', 'tahini'],
};
