// Recipe search and the "Made with" gear filter.
//
// One local, offline search used by Collections, Tonight and Week plan: it finds
// recipes (and collections) by name, ingredient, cuisine, tag, kind of recipe and
// the gear they're made with. Everything runs over the recipes already in memory
// (about 900 main dishes plus their versions); nothing goes to a server.
//
// How a query is read:
// - Gear and brand names become a gear term: "vitamix", "blendtec" and "high-speed" are
//   the high-speed blender, "creami" the Ninja Creami, "instant pot" the pressure cooker,
//   "crock-pot" the slow cooker, "blackstone" the flat-top griddle, "kitchenaid" the
//   stand mixer. Every tool's own name (English and Spanish) works too.
// - Kinds of recipe become a type term: "no cook", "no-bake", "microwave", "vegetarian",
//   "baby" or "toddler" (Baby-friendly)… Foods sold as "baby" stay plain words:
//   "baby spinach", "baby back ribs", "espinacas baby".
// - Whatever's left is plain words. Each word has to start a word somewhere in the
//   recipe (title, ingredients, cuisine, tags): "chick" finds chicken, "tacos" finds taco.
// A recipe matches when every term matches. A gear or type term also matches when its
// words are in the recipe's text, so "microwave" still finds "Microwave Mug Cake" even
// if the type rule missed it. Not Baby-friendly: only its rules decide that.
//
// Speed: each recipe is read once (gear needs, kinds, normalized text) and cached by
// object and by id, so a fresh copy of the bank after a refresh doesn't redo the work.
// A search is then a plain scan over short strings: well under 10 ms for 2,000+ recipes.

import type { Recipe } from './types';
import { COMMON_GEAR, EQUIPMENT, gearNeeds } from './equipment';
import { RECIPE_TYPES, type RecipeTypeId } from './recipeTypes';
import { BABY_FOODS, BABY_FOODS_ES } from './baby';
import { DICTIONARIES } from '../i18n';

/**
 * Appliances you can filter by ("Made with") and, with 8+ recipes, get a collection for.
 * Pans, bakeware and small tools aren't here: they're in the gear picker and search,
 * but "Made with: sheet pan" isn't a way anyone browses.
 */
export const APPLIANCES: string[] = [
  'air-fryer',
  'pressure-cooker',
  'slow-cooker',
  'high-speed-blender',
  'blender',
  'immersion-blender',
  'food-processor',
  'ninja-creami',
  'ice-cream-maker',
  'sous-vide',
  'flat-top-griddle',
  'waffle-iron',
  'stand-mixer',
  'hand-mixer',
  'smoker',
  'outdoor-grill',
  'pizza-oven',
  'rice-cooker',
  'toaster-oven',
  'bread-machine',
  'dehydrator',
  'deep-fryer',
  'panini-press',
];

/** Brand names and everyday words for a tool, on top of its own name. Lowercase, plain words. */
const GEAR_ALIASES: Record<string, string[]> = {
  'high-speed-blender': ['vitamix', 'blendtec', 'high speed', 'high speed blender', 'high powered blender', 'high power blender'],
  'ninja-creami': ['creami', 'ninja creami', 'ninja'],
  'pressure-cooker': ['instant pot', 'instantpot', 'instapot', 'pressure cooker', 'pressure cooked', 'pressure cooking', 'multi cooker', 'multicooker'],
  'slow-cooker': ['crock pot', 'crockpot', 'slow cooker', 'slow cooked', 'slow cook'],
  'flat-top-griddle': ['blackstone', 'flat top', 'flattop', 'flat top griddle'],
  'stand-mixer': ['kitchenaid', 'kitchen aid', 'stand mixer'],
  'air-fryer': ['air fryer', 'airfryer', 'air fry', 'air fried', 'air frying'],
  smoker: ['traeger', 'pellet grill', 'pellet smoker', 'smoker'],
  'sous-vide': ['sous vide', 'anova'],
  'pizza-oven': ['ooni', 'pizza oven'],
  'waffle-iron': ['waffle maker', 'waffle iron'],
  'bread-machine': ['bread maker', 'bread machine'],
  dehydrator: ['dehydrator', 'dehydrated'],
  'food-processor': ['food processor', 'cuisinart'],
};

/**
 * A search for the general tool also finds the special one: "blender" finds Vitamix
 * recipes, "griddle" the Blackstone ones. Only in search, not in the "Made with" filter.
 */
const GEAR_ALSO: Record<string, string[]> = {
  blender: ['high-speed-blender'],
  griddle: ['flat-top-griddle'],
  'ice-cream-maker': ['ninja-creami'],
  'outdoor-grill': ['smoker'],
};

/** Words for the method kinds that people type differently. */
const TYPE_ALIASES: Partial<Record<RecipeTypeId, string[]>> = {
  'no-cook': ['no cook', 'nocook', 'no cooking', 'sin cocinar', 'sin coccion'],
  'no-bake': ['no bake', 'nobake', 'unbaked', 'sin hornear', 'sin horno'],
  microwave: ['microwave', 'microwaved', 'microondas', 'mug cake', 'mug'],
  'high-protein': ['high protein', 'protein', 'proteina'],
  vegetarian: ['vegetarian', 'veggie', 'meatless', 'vegetariano', 'vegetariana'],
  'baby-friendly': [
    'baby',
    'babies',
    'baby friendly',
    'baby safe',
    'baby food',
    'baby led weaning',
    'baby led',
    'blw',
    'infant',
    'infants',
    'toddler',
    'toddlers',
    'bebe',
    'bebes',
    'para bebes',
    'apto para bebes',
    'alimentacion complementaria',
  ],
  dessert: ['dessert', 'sweet', 'sweets', 'treat', 'postre', 'dulce', 'dulces'],
  cookies: ['cookie', 'bars', 'brownie', 'galleta', 'galletas'],
  cakes: ['cake', 'cupcake', 'cheesecake', 'pastel', 'pasteles', 'bizcocho', 'torta'],
  pies: ['pie', 'tart', 'crumble', 'cobbler', 'crisp', 'tarta', 'pay', 'pays'],
  breads: ['bread', 'muffin', 'scone', 'biscuit', 'pan dulce', 'panecillo', 'panecillos'],
};

/**
 * Kinds that only their rule decides. Baby-friendly is about safety: "Baby back ribs"
 * or a "baby-friendly" title with honey in it mustn't match on its words.
 */
const RULE_ONLY = new Set<RecipeTypeId>(['baby-friendly']);

/** "baby spinach", "espinacas baby": a food, not the Baby-friendly kind. Glued into one token while kinds are read. */
const BABY_FOOD = new RegExp(String.raw`(?:^| )(?:baby (?:${BABY_FOODS})|(?:${BABY_FOODS_ES}) baby)(?= |$)`, 'g');
const GLUE = '\u0001';

/** Words that say nothing about the recipe: "recipes with chicken", "made in the air fryer". */
const STOP = new Set([
  'a', 'an', 'the', 'and', 'or', 'with', 'in', 'on', 'for', 'of', 'made', 'make', 'using', 'recipe', 'recipes', 'dish', 'dishes', 'meal', 'meals',
  'el', 'la', 'los', 'las', 'un', 'una', 'y', 'o', 'con', 'en', 'de', 'para', 'receta', 'recetas', 'hecho', 'hecha',
]);

/** Lowercase, no accents, words separated by single spaces: "Crème brûlée!" → "creme brulee". */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const camel = (id: string) => id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

/** A tool's label in a language: "Air fryer" / "Freidora de aire". */
function labelIn(lang: 'en' | 'es', id: string): string | undefined {
  const table = DICTIONARIES[lang].tonight.equipment as Record<string, string>;
  return table[camel(id)];
}

/** "Instant Pot / pressure cooker" → ["instant pot / pressure cooker", "instant pot", "pressure cooker"]. */
function labelPhrases(label: string | undefined): string[] {
  if (!label) return [];
  return [label, ...label.split(/\s*[/()]\s*/)].map(normalizeText).filter((p) => p.length > 2);
}

interface Alias {
  phrase: string;
  re: RegExp;
  kind: 'gear' | 'type';
  id: string;
}

function aliasRe(phrase: string): RegExp {
  // Whole words, optional plural: "air fryers", "smokers".
  const body = phrase.split(' ').map((w) => w.replace(/[^a-z0-9]/g, '')).join(' ');
  return new RegExp(`(?:^| )${body}(?:s|es)?(?= |$)`);
}

let aliasList: Alias[] | undefined;
/** Every phrase that names a tool or a kind of recipe, longest first. */
function aliases(): Alias[] {
  if (aliasList) return aliasList;
  const out = new Map<string, Alias>();
  const add = (phrase: string, kind: Alias['kind'], id: string) => {
    const p = normalizeText(phrase);
    if (p.length < 3 || out.has(p)) return;
    out.set(p, { phrase: p, re: aliasRe(p), kind, id });
  };
  for (const [id, list] of Object.entries(GEAR_ALIASES)) for (const p of list) add(p, 'gear', id);
  for (const [id, list] of Object.entries(TYPE_ALIASES)) for (const p of list ?? []) add(p, 'type', id);
  for (const e of EQUIPMENT) {
    // Bar tools are for drinks, which recipe search never shows: "shaker" stays a plain word.
    if (e.bar) continue;
    for (const p of [...labelPhrases(e.label), ...labelPhrases(labelIn('en', e.id)), ...labelPhrases(labelIn('es', e.id)), e.id.replace(/-/g, ' ')]) {
      add(p, 'gear', e.id);
    }
  }
  for (const ty of RECIPE_TYPES) {
    const es = (DICTIONARIES.es.tonight.recipeTypes as Record<string, string>)[camel(ty.id)];
    for (const p of [ty.id.replace(/-/g, ' '), ...labelPhrases(ty.label), ...labelPhrases(es)]) add(p, 'type', ty.id);
  }
  aliasList = [...out.values()].sort((a, b) => b.phrase.length - a.phrase.length);
  return aliasList;
}

export interface ParsedQuery {
  /** Gear named in the query (each is its own term). */
  gear: string[];
  /** Kinds of recipe named in the query. */
  types: RecipeTypeId[];
  /** The rest, as plain words. */
  words: string[];
  /** The phrase that named each gear or type term, for the "or its words in the text" rule. */
  phrases: Record<string, string>;
}

/** Split a query into gear, kinds of recipe and plain words. "vitamix soup" → gear high-speed-blender + type soup. */
export function parseQuery(query: string): ParsedQuery {
  let rest = ` ${normalizeText(query).replace(BABY_FOOD, (m) => m.replace(/(?!^) /g, GLUE))} `;
  const gear: string[] = [];
  const types: RecipeTypeId[] = [];
  const phrases: Record<string, string> = {};
  for (const a of aliases()) {
    const m = a.re.exec(rest.trim());
    if (!m) continue;
    const key = `${a.kind}:${a.id}`;
    if (a.kind === 'gear' && !gear.includes(a.id)) gear.push(a.id);
    if (a.kind === 'type' && !types.includes(a.id as RecipeTypeId)) types.push(a.id as RecipeTypeId);
    phrases[key] ??= a.phrase;
    rest = ` ${rest.trim().replace(a.re, ' ')} `;
  }
  const words = rest
    .trim()
    .split(/[ \u0001]/)
    .filter((w) => w && !STOP.has(w));
  return { gear, types, words, phrases };
}

// ---------- The per-recipe index ----------

interface Indexed {
  recipe: Recipe;
  /** " word word …", so " tok" finds a word starting with tok. */
  title: string;
  ingredients: string;
  /** Cuisine and tags. */
  meta: string;
  gear: ReadonlySet<string>;
  types: ReadonlySet<RecipeTypeId>;
}

const byObject = new WeakMap<Recipe, Indexed>();
const byId = new Map<string, { sig: string; entry: Indexed }>();

/**
 * What decides a recipe's entry: same id and same text = same entry. Amounts, servings
 * and the bank's baby review count too: Baby-friendly goes by how much sugar or soy sauce.
 */
function signature(r: Recipe): string {
  return [
    r.title,
    r.cuisine ?? '',
    r.tags.join(','),
    r.ingredients.map((i) => `${i.name}|${i.amount ?? ''}|${i.optional ? 1 : 0}`).join(','),
    (r.steps ?? []).join('|'),
    r.kind,
    r.servings ?? '',
    r.baby ? (r.baby.ok ? 'y' : 'n') : '',
  ].join('\n');
}

function indexOne(r: Recipe): Indexed {
  const hit = byObject.get(r);
  if (hit) return hit;
  const sig = signature(r);
  const cached = byId.get(r.id);
  if (cached && cached.sig === sig) {
    const entry = { ...cached.entry, recipe: r };
    byObject.set(r, entry);
    return entry;
  }
  const entry: Indexed = {
    recipe: r,
    title: ` ${normalizeText(r.title)}`,
    ingredients: ` ${normalizeText(r.ingredients.map((i) => i.name).join(' '))}`,
    meta: ` ${normalizeText([r.cuisine ?? '', ...r.tags].join(' '))}`,
    gear: new Set(gearNeeds(r).flatMap((n) => n.ids)),
    types: new Set(RECIPE_TYPES.filter((t) => t.test(r)).map((t) => t.id)),
  };
  byObject.set(r, entry);
  byId.set(r.id, { sig, entry });
  return entry;
}

/** Every tool a recipe can be made with (both choices of "hand mixer or stand mixer"). Cached. */
export function recipeGear(r: Recipe): ReadonlySet<string> {
  return indexOne(r).gear;
}

/** Made with any of these tools? No tools picked = yes. */
export function matchesGear(r: Recipe, ids: string[] | undefined): boolean {
  if (!ids?.length) return true;
  const g = recipeGear(r);
  return ids.some((id) => g.has(id));
}

export interface GearCount {
  id: string;
  count: number;
}

/** How many recipes each appliance is used in, most first. Appliances with none are left out. */
export function gearCounts(recipes: Recipe[], only: string[] = APPLIANCES): GearCount[] {
  const allowed = new Set(only.filter((id) => !COMMON_GEAR.includes(id)));
  const counts = new Map<string, number>();
  for (const r of recipes) for (const id of recipeGear(r)) if (allowed.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts]
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count || only.indexOf(a.id) - only.indexOf(b.id));
}

const indexCache = new WeakMap<Recipe[], Indexed[]>();

/** Read every recipe once. The same array returns the same index. */
export function buildSearchIndex(recipes: Recipe[]): Indexed[] {
  const hit = indexCache.get(recipes);
  if (hit) return hit;
  const index = recipes.map(indexOne);
  indexCache.set(recipes, index);
  return index;
}

// ---------- Matching ----------

/** The word and its singular: "tacos" → ["tacos", "taco"], "tomatoes" → [..., "tomato"]. */
function forms(word: string): string[] {
  const out = [word];
  if (word.length > 3 && word.endsWith('es')) out.push(word.slice(0, -2));
  if (word.length > 3 && word.endsWith('s')) out.push(word.slice(0, -1));
  return out;
}

const has = (hay: string, word: string) => forms(word).some((f) => hay.includes(` ${f}`));

/** Score for one plain word: title counts most, then cuisine and tags, then ingredients. 0 = no match. */
function wordScore(e: Indexed, word: string): number {
  if (has(e.title, word)) return 6;
  if (has(e.meta, word)) return 3;
  if (has(e.ingredients, word)) return 2;
  return 0;
}

/** The phrase's words in the recipe's title or tags ("microwave" in "Microwave mug cake"). */
function phraseInText(e: Indexed, phrase: string | undefined): boolean {
  if (!phrase) return false;
  const p = ` ${phrase}`;
  return e.title.includes(p) || e.meta.includes(p);
}

export interface SearchOptions {
  /** "Made with": any of these tools. */
  gear?: string[];
  /** Kinds of recipe, as the type chips pick them (any method, all diets…). */
  types?: RecipeTypeId[];
  /** Stop after this many results. */
  limit?: number;
}

export interface SearchHit {
  recipe: Recipe;
  score: number;
}

/** Does the query say anything? (Stop words alone don't.) */
export function hasQuery(query: string): boolean {
  const q = parseQuery(query);
  return q.gear.length + q.types.length + q.words.length > 0;
}

/**
 * Recipes matching a query and the picked filters, best first (title matches, then
 * gear and kinds, then ingredients). An empty query keeps the recipes' own order.
 */
export function searchRecipes(recipes: Recipe[], query: string, opts: SearchOptions = {}): SearchHit[] {
  const index = buildSearchIndex(recipes);
  const q = parseQuery(query);
  const pickedTypes = opts.types?.length ? opts.types : undefined;
  const hits: SearchHit[] = [];
  for (const e of index) {
    if (opts.gear?.length && !opts.gear.some((id) => e.gear.has(id))) continue;
    if (pickedTypes && !matchesPickedTypes(e, pickedTypes)) continue;
    let score = 0;
    let ok = true;
    for (const id of q.gear) {
      if (e.gear.has(id) || GEAR_ALSO[id]?.some((g) => e.gear.has(g))) score += 5;
      else if (phraseInText(e, q.phrases[`gear:${id}`])) score += 4;
      else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (const id of q.types) {
      if (e.types.has(id)) score += 4;
      else if (!RULE_ONLY.has(id) && phraseInText(e, q.phrases[`type:${id}`])) score += 3;
      else {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (const w of q.words) {
      const s = wordScore(e, w);
      if (!s) {
        ok = false;
        break;
      }
      score += s;
    }
    if (!ok) continue;
    hits.push({ recipe: e.recipe, score });
  }
  if (q.gear.length + q.types.length + q.words.length > 0) {
    // Stable: equal scores keep the recipes' own order (taste, then the rest).
    hits.sort((a, b) => b.score - a.score);
  }
  return opts.limit ? hits.slice(0, opts.limit) : hits;
}

/** The type chips' rule (domain/recipeTypes matchesTypes), from the cached kinds. */
function matchesPickedTypes(e: Indexed, ids: RecipeTypeId[]): boolean {
  const groups = new Map<string, RecipeTypeId[]>();
  for (const id of ids) {
    const g = RECIPE_TYPES.find((t) => t.id === id)?.group;
    if (g) groups.set(g, [...(groups.get(g) ?? []), id]);
  }
  for (const [group, list] of groups) {
    if (group === 'diet' ? !list.every((id) => e.types.has(id)) : !list.some((id) => e.types.has(id))) return false;
  }
  return true;
}

export interface SearchableCollection {
  id: string;
  title: string;
  blurb: string;
}

/**
 * Collections whose name fits the query: a gear collection for a named tool
 * ("creami" → Ninja Creami), a kind ("no cook" → No-cook), or every plain word in the
 * title or blurb ("italian", "weeknight").
 */
export function searchCollections<C extends SearchableCollection>(collections: C[], query: string): C[] {
  const q = parseQuery(query);
  if (!q.gear.length && !q.types.length && !q.words.length) return [];
  return collections.filter((c) => {
    const gearId = c.id.startsWith('gear-') ? c.id.slice(5) : undefined;
    const named =
      (gearId && q.gear.some((g) => g === gearId || GEAR_ALSO[g]?.includes(gearId))) || q.types.includes(c.id as RecipeTypeId);
    const text = ` ${normalizeText(`${c.title} ${c.blurb}`)}`;
    const rest = q.words.length > 0 && q.words.every((w) => has(text, w));
    if (named) return q.words.length === 0 || rest;
    // Plain words only: every word in the name. A gear or kind term must also be named.
    return !q.gear.length && !q.types.length && rest;
  });
}
