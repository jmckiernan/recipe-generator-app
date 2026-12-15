// Pans for a bigger or smaller batch of a bake. "Brownies in an 8x8, doubled" → a 9x13:
// the batter is about as deep, so it bakes in about the usual time.
//
// The recipe's pan comes from its steps ("Grease a 9x5-inch loaf pan"). Flat pans
// (squares, rectangles, rounds, springforms, skillets, sheet pans) compare by the area
// of the bottom, assuming the batter should stay as deep; loaf and Bundt pans by the
// cups they hold. Pie plates only come in whole pies. Muffin tins, ramekins and cookie
// sheets don't change: you fill more cups or bake more rounds.
//
// Display only: nothing here changes the stored recipe.

import type { Recipe, RecipeIngredient } from './types';
import { isBaking, isDessert, isNoBake } from './recipeTypes';
import { formatQty, parseNum } from './scale';
import type { UnitSystem } from './units';
import { t, type TKey } from '../i18n';

type Family = 'flat' | 'springform' | 'loaf' | 'bundt' | 'pie' | 'sheet' | 'muffin' | 'ramekin';
export type PanShape =
  | 'square'
  | 'rect'
  | 'round'
  | 'springform'
  | 'skillet'
  | 'loaf'
  | 'miniLoaf'
  | 'bundt'
  | 'pie'
  | 'deepPie'
  | 'halfSheet'
  | 'quarterSheet'
  | 'sheet'
  | 'muffin'
  | 'miniMuffin'
  | 'ramekin';

export interface Pan {
  id: string;
  shape: PanShape;
  family: Family;
  /** Inches, as sold: [w, h] for rectangles, [d] for rounds. */
  inches?: number[];
  /** Centimetres, as sold in metric countries. */
  cm?: number[];
  /** Square inches of bottom (flat, springform, sheet, pie), cups held (loaf, Bundt), or cups in the tin (muffin). */
  size: number;
  /** In most kitchens: preferred when two pans fit about as well. */
  common?: boolean;
  /** Only suggested when the recipe already uses this shape (a skillet for skillet cornbread). */
  sameShapeOnly?: boolean;
}

const circle = (d: number) => Math.round(Math.PI * (d / 2) ** 2 * 10) / 10;
const toCm = (inch: number) => ({ 4: 10, 4.5: 11, 5: 13, 6: 15, 7: 18, 8: 20, 8.5: 22, 9: 23, 10: 25, 11: 28, 12: 30, 13: 33, 15: 38, 18: 46 })[inch] ?? Math.round(inch * 2.54);
const rect = (id: string, shape: PanShape, family: Family, w: number, h: number, extra: Partial<Pan> = {}): Pan => ({
  id, shape, family, inches: [w, h], cm: [toCm(w), toCm(h)], size: w * h, ...extra,
});
const round = (id: string, shape: PanShape, family: Family, d: number, extra: Partial<Pan> = {}): Pan => ({
  id, shape, family, inches: [d], cm: [toCm(d)], size: circle(d), ...extra,
});

/** Standard US pan sizes. Sizes follow the usual pan charts (King Arthur, Wilton). */
export const PANS: Pan[] = [
  rect('square-8', 'square', 'flat', 8, 8, { common: true }),
  rect('square-9', 'square', 'flat', 9, 9, { common: true }),
  rect('rect-7x11', 'rect', 'flat', 7, 11),
  rect('rect-9x13', 'rect', 'flat', 9, 13, { common: true }),
  round('round-6', 'round', 'flat', 6),
  round('round-8', 'round', 'flat', 8, { common: true }),
  round('round-9', 'round', 'flat', 9, { common: true }),
  round('round-10', 'round', 'flat', 10),
  round('skillet-8', 'skillet', 'flat', 8, { sameShapeOnly: true }),
  round('skillet-10', 'skillet', 'flat', 10, { sameShapeOnly: true }),
  round('skillet-12', 'skillet', 'flat', 12, { sameShapeOnly: true }),
  round('springform-6', 'springform', 'springform', 6),
  round('springform-8', 'springform', 'springform', 8),
  round('springform-9', 'springform', 'springform', 9, { common: true }),
  round('springform-10', 'springform', 'springform', 10),
  { id: 'loaf-mini', shape: 'miniLoaf', family: 'loaf', size: 2 },
  { ...rect('loaf-8x4', 'loaf', 'loaf', 8.5, 4.5), size: 6 },
  { ...rect('loaf-9x5', 'loaf', 'loaf', 9, 5), size: 8, common: true },
  { id: 'bundt-6', shape: 'bundt', family: 'bundt', size: 6 },
  { id: 'bundt-12', shape: 'bundt', family: 'bundt', size: 12, common: true },
  round('pie-9', 'pie', 'pie', 9, { common: true }),
  round('pie-9-deep', 'deepPie', 'pie', 9),
  rect('sheet-quarter', 'quarterSheet', 'sheet', 9, 13),
  rect('sheet-half', 'halfSheet', 'sheet', 13, 18, { common: true }),
  { id: 'muffin-12', shape: 'muffin', family: 'muffin', size: 12, common: true },
  { id: 'muffin-mini', shape: 'miniMuffin', family: 'muffin', size: 24 },
  { id: 'ramekin', shape: 'ramekin', family: 'ramekin', size: 1 },
];

const byId = (id: string) => PANS.find((p) => p.id === id)!;

// ---------- Which pan the recipe uses ----------

export interface RecipePan {
  pan: Pan;
  /** How many the recipe uses: "two 9-inch round pans" → 2. */
  count: number;
}

const WORD_NUMS: Record<string, number> = { one: 1, a: 1, an: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, ten: 10, twelve: 12 };
const countOf = (s: string | undefined) => (s ? (WORD_NUMS[s] ?? (Number(s) || 1)) : 1);

const COUNT = String.raw`(?:\b(two|three|four|2|3|4)\s+)?`;
const NUMBER = String.raw`(\d+(?:\.\d+)?)`;
// Words that can sit between the size and "pan": "9x13-inch metal baking pan", "9-inch deep-dish pie plate".
const ADJ = String.raw`((?:(?:metal|glass|ceramic|nonstick|non-stick|light-colored|dark|heavy|greased|buttered|lined|prepared|square|rectangular|round|deep|deep-dish|oven-safe|ovenproof|oven-proof|cast-iron|broiler-safe|baking|cake|standard|shallow|rimmed|half|quarter|or)\s+)*)`;
const RECT_RE = new RegExp(`${COUNT}${NUMBER}x${NUMBER}(?:-inch)?\\s+(?:or\\s+[\\w.-]+\\s+)?${ADJ}(loaf pan|sheet pan|baking sheet|pan|dish|casserole|tin|sheet)s?\\b`, 'g');
const ROUND_RE = new RegExp(`${COUNT}${NUMBER}-inch\\s+${ADJ}(springform(?: pan)?|pie (?:plate|dish|pan)|tart pan|plate|skillet|bundt(?: pan)?|tube pan|cake pan|pan|dish)s?\\b`, 'g');
const MUFFIN_RE = /\b(?:(12|24|6)-cup\s+)?(?:standard\s+)?(mini[- ])?(?:muffin|cupcake)\s+(?:tins?|pans?|cups?|liners?)\b/g;
const RAMEKIN_RE = /\b(?:(\d+|two|three|four|five|six|eight)\s+)?(?:\d+(?:\.\d+)?-(?:oz|ounce)\s+)?ramekins?\b/g;
const CAKE_PANS_RE = new RegExp(`${COUNT}(?:round\\s+)?cake pans?\\b`, 'g');
const WORDS: [RegExp, string][] = [
  [/\bspringform\b/g, 'springform-9'],
  [/\b(?:bundt|tube pan)\b/g, 'bundt-12'],
  [/\bloaf pans?\b/g, 'loaf-9x5'],
  [/\bdeep-dish pie (?:plate|dish|pan)\b/g, 'pie-9-deep'],
  [/\bpie (?:plate|dish|pan)\b/g, 'pie-9'],
  [/\b(?:rimmed\s+)?(?:baking sheets?|sheet pans?|cookie sheets?|half[- ]sheet(?: pans?)?)\b/g, 'sheet-half'],
];

/** "8½" → "8.5", "9 × 13" and "9-by-13" → "9x13", '9"' and "9 inch" → "9-inch". */
function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/(\d)\s*([½¼¾])/g, (_m, d: string, f: string) => String(Number(d) + parseNum(f)))
    .replace(/(\d)\s*(?:x|×|-by-|\s+by\s+)\s*(\d)/g, '$1x$2')
    .replace(/(\d)\s*(?:"|''|-in\.|\s+in\.|\s*inch(?:es)?\b|-inch(?:es)?\b)/g, '$1-inch')
    .replace(/\(\s*(\d[\dx.]*-inch)\s*\)/g, '$1')
    // Asides between the size and the pan: "8x8-inch (2-quart) baking dish", "10-inch cast-iron (or other broiler-safe) skillet".
    .replace(/\s*\([^)]*\)/g, '');
}

function fromRect(w: number, h: number, adj: string, noun: string): Pan | undefined {
  const [a, b] = w <= h ? [w, h] : [h, w];
  if (a < 4 || b > 20) return undefined;
  if (noun === 'loaf pan' || (b <= 10 && a <= 5.5 && b / a >= 1.6)) {
    return Math.abs(a * b - 45) < Math.abs(a * b - 38) ? byId('loaf-9x5') : byId('loaf-8x4');
  }
  const sheet = /sheet/.test(noun) || /\b(?:half|quarter|rimmed)\b/.test(adj) || a * b >= 150;
  if (sheet) {
    if (a * b >= 200) return byId('sheet-half');
    if (a === 9 && b === 13) return byId('sheet-quarter');
    return rect(`sheet-${a}x${b}`, 'sheet', 'sheet', a, b);
  }
  const known = PANS.find((p) => p.family === 'flat' && p.inches?.length === 2 && p.inches[0] === a && p.inches[1] === b);
  return known ?? rect(`${a === b ? 'square' : 'rect'}-${a}x${b}`, a === b ? 'square' : 'rect', 'flat', a, b);
}

function fromRound(d: number, adj: string, noun: string): Pan | undefined {
  if (d < 4 || d > 14) return undefined;
  const find = (family: Family, shape: PanShape) =>
    PANS.find((p) => p.shape === shape && p.inches?.[0] === d && p.inches.length === 1) ?? round(`${shape}-${d}`, shape, family, d);
  if (/springform/.test(noun)) return find('springform', 'springform');
  if (/pie|tart|plate/.test(noun)) return /deep/.test(adj) ? find('pie', 'deepPie') : find('pie', 'pie');
  if (/skillet/.test(noun) || /cast-iron/.test(adj)) return find('flat', 'skillet');
  if (/bundt|tube/.test(noun)) return byId('bundt-12');
  if (/square/.test(adj) || (noun === 'dish' && !/round/.test(adj))) {
    return PANS.find((p) => p.shape === 'square' && p.inches?.[0] === d) ?? rect(`square-${d}x${d}`, 'square', 'flat', d, d);
  }
  return find('flat', 'round');
}

interface Hit {
  at: number;
  pan: Pan;
  count: number;
}

function hitsIn(text: string, servings: number): Hit[] {
  const s = normalize(text);
  const hits: Hit[] = [];
  for (const m of s.matchAll(RECT_RE)) {
    const pan = fromRect(Number(m[2]), Number(m[3]), m[4] ?? '', m[5]);
    if (pan) hits.push({ at: m.index, pan, count: countOf(m[1]) });
  }
  for (const m of s.matchAll(ROUND_RE)) {
    const pan = fromRound(Number(m[2]), m[3] ?? '', m[4]);
    if (pan) hits.push({ at: m.index, pan, count: countOf(m[1]) });
  }
  for (const m of s.matchAll(MUFFIN_RE)) {
    hits.push({ at: m.index, pan: byId(m[2] || m[1] === '24' ? 'muffin-mini' : 'muffin-12'), count: 1 });
  }
  for (const m of s.matchAll(RAMEKIN_RE)) {
    hits.push({ at: m.index, pan: byId('ramekin'), count: m[1] ? countOf(m[1]) : Math.max(1, Math.round(servings)) });
  }
  for (const m of s.matchAll(CAKE_PANS_RE)) hits.push({ at: m.index, pan: byId('round-9'), count: countOf(m[1]) });
  for (const [re, id] of WORDS) for (const m of s.matchAll(re)) hits.push({ at: m.index, pan: byId(id), count: 1 });
  // A sized match and a bare word for the same pan ("9x5-inch loaf pan" / "loaf pan"): keep the first.
  return hits.sort((x, y) => x.at - y.at);
}

/** Does the recipe go in the oven? No-bake bars and fridge cakes set in a pan but don't bake. */
export function bakesInOven(recipe: Pick<Recipe, 'steps' | 'tags' | 'title' | 'ingredients'>): boolean {
  if (isNoBake(recipe as Recipe)) return false;
  return recipe.steps.some((st) => /\b(?:preheat|oven|bake[sd]?|baking)\b/i.test(st.replace(/\bbaking (?:soda|powder|sheet|dish|pan)\b/gi, '')));
}

/**
 * The pan the recipe bakes or sets in: the first pan its steps name, passing over sheet pans
 * (often just for toasting nuts) when another pan is named. Skillets only count for bakes
 * that go in the oven: a 12-inch skillet for a stir-fry isn't a pan to scale.
 */
export function recipePan(recipe: Recipe): RecipePan | undefined {
  const skillet = (isBaking(recipe) || isDessert(recipe)) && bakesInOven(recipe);
  const hits = recipe.steps.flatMap((st) => hitsIn(st, recipe.servings ?? 2)).filter((h) => skillet || h.pan.shape !== 'skillet');
  const hit = hits.find((h) => h.pan.family !== 'sheet') ?? hits[0];
  return hit ? { pan: hit.pan, count: hit.count } : undefined;
}

// ---------- What to use for a different batch ----------

export type PanTime = 'usual' | 'same' | 'sameBigger' | 'twoRacks' | 'longer' | 'shorter' | 'muchShorter' | 'perRound';

export type PanPlan =
  /** The same pans still fit, or use these instead. */
  | { kind: 'same' | 'swap'; from: RecipePan; use: RecipePan; time?: PanTime }
  /** Muffin cups or ramekins to fill. */
  | { kind: 'cups'; from: RecipePan; cups: number; tins: number; time?: PanTime }
  /** Cookies, biscuits, scones: the same sheets, more rounds. */
  | { kind: 'rounds'; from: RecipePan; time?: PanTime };

const shapeGroup = (p: Pan) => (p.shape === 'square' || p.shape === 'rect' ? 'rect' : p.shape);

/** A sheet cake, bark or focaccia covers the sheet, so a bigger batch needs a bigger sheet. */
function spreadOnSheet(recipe: Recipe): boolean {
  return /\b(?:sheet[- ]?cake|bark|slab|sheet[- ]pan|traybake|focaccia|pizza|granola|brittle|toffee|nachos)\b/i.test(recipe.title);
}

/** How far a pan's fill can stray from the original: batter depth for flat pans, how full a loaf pan is. */
const BAND: Record<Family, [number, number]> = {
  flat: [0.85, 1.2],
  springform: [0.85, 1.2],
  sheet: [0.85, 1.2],
  loaf: [0.8, 1.05],
  bundt: [0.75, 1.05],
  pie: [0.9, 1.1],
  muffin: [1, 1],
  ramekin: [1, 1],
};

/**
 * The pans to use for `factor` times the recipe, or undefined when the recipe names no pan,
 * the batch is about the same, or no pan fits (then the general "bigger batch" note stays).
 */
export function panPlan(recipe: Recipe, factor: number): PanPlan | undefined {
  if (!(factor > 0) || Math.abs(factor - 1) < 0.1) return undefined;
  const from = recipePan(recipe);
  if (!from) return undefined;
  const baked = bakesInOven(recipe);
  const timed = (time: PanTime) => (baked ? time : undefined);
  const { pan } = from;

  if (pan.family === 'muffin' || pan.family === 'ramekin') {
    const per = pan.family === 'muffin' ? pan.size : 1;
    const cups = Math.max(1, Math.round(per * from.count * factor));
    const tins = Math.ceil(cups / per);
    return { kind: 'cups', from, cups, tins: pan.family === 'muffin' ? tins : cups, time: timed(pan.family === 'muffin' && tins > 1 ? 'perRound' : 'usual') };
  }
  if (pan.family === 'sheet' && !spreadOnSheet(recipe)) {
    // Cookies, biscuits, scones, hand pies: each piece bakes the same; you only need room.
    if (factor < 1 || !baked) return undefined;
    return { kind: 'rounds', from, time: timed('perRound') };
  }

  const needed = pan.size * from.count * factor;
  const [lo, hi] = BAND[pan.family];
  // Pies stay pies; layer cakes (two or three rounds) stay layers.
  const choices =
    pan.family === 'pie'
      ? [pan]
      : [...new Set([pan, ...PANS.filter((p) => p.family === pan.family && (!(p.sameShapeOnly || from.count > 1) || p.shape === pan.shape))])];
  let best: { use: RecipePan; ratio: number; score: number } | undefined;
  for (const p of choices) {
    for (let n = 1; n <= 4; n++) {
      const ratio = needed / (p.size * n);
      if (ratio < lo || ratio > hi) continue;
      // Closest fill first; then fewer pans, the same shape (squares and rectangles count as one),
      // pans most kitchens have, and more of the recipe's own pan over several of another.
      const score =
        Math.abs(Math.log(ratio)) +
        0.2 * Math.abs(n - from.count) +
        (shapeGroup(p) !== shapeGroup(pan) ? 0.15 : 0) +
        (p.common || p.id === pan.id ? 0 : 0.03) +
        (n > 1 && n !== from.count && p.id !== pan.id ? 0.1 : 0);
      if (!best || score < best.score) best = { use: { pan: p, count: n }, ratio, score };
    }
  }
  if (!best) return undefined;
  const { use, ratio } = best;
  const kind = use.pan.id === pan.id && use.count === from.count ? 'same' : 'swap';

  let time: PanTime;
  if (pan.family === 'loaf' || pan.family === 'bundt' || pan.family === 'pie') {
    const each = use.pan.size / pan.size;
    time = each < 0.5 ? 'muchShorter' : each < 0.85 ? 'shorter' : each > 1.2 ? 'longer' : use.count > 1 ? 'twoRacks' : 'same';
  } else if (ratio > 1.1) time = 'longer';
  else if (ratio < 0.9) time = 'shorter';
  else if (use.count > 1) time = 'twoRacks';
  else time = use.pan.size > pan.size * from.count * 1.3 ? 'sameBigger' : 'same';
  return { kind, from, use, time: timed(time) };
}

// ---------- Words ----------

const COUNT_WORDS: Record<number, TKey> = { 2: 'plan.pan.num.two', 3: 'plan.pan.num.three', 4: 'plan.pan.num.four' };

/** "9x13-inch", "9 pulgadas", "23x33 cm", "12-cup", "2.8 L". */
export function panSize(pan: Pan, system: UnitSystem): string {
  if (pan.family === 'bundt') {
    return system === 'metric' ? t('plan.pan.size.litres', { n: String(Math.round(pan.size * 0.2366 * 10) / 10) }) : t('plan.pan.size.cups', { n: pan.size });
  }
  const dims = system === 'metric' ? pan.cm : pan.inches?.map((n) => formatQty(n));
  if (!dims) return '';
  if (system === 'metric') return dims.length === 2 ? t('plan.pan.size.rectCm', { w: dims[0], h: dims[1] }) : t('plan.pan.size.roundCm', { d: dims[0] });
  return dims.length === 2 ? t('plan.pan.size.rectIn', { w: dims[0], h: dims[1] }) : t('plan.pan.size.roundIn', { d: dims[0] });
}

/** "an 8x8-inch pan", "two 9x5-inch loaf pans", "un molde de 9x13 pulgadas". */
export function panLabel(p: RecipePan, system: UnitSystem): string {
  const n = p.count > 1 ? (COUNT_WORDS[p.count] ? t(COUNT_WORDS[p.count]) : String(p.count)) : '';
  const s = t(`plan.pan.shape.${p.pan.shape}` as TKey, { count: p.count, n, size: panSize(p.pan, system) });
  // English "a"/"an" by sound: "an 8x8-inch pan", "an 11-inch...", "a 9-inch...".
  return s.replace(/^a (?=8|11|18|[aeiou])/i, 'an ');
}

const isWholeEgg = (i: RecipeIngredient) => /^(?:large |whole |medium |extra-large )?eggs?$/i.test(i.name.trim());

/** The egg only glazes the top ("brush the crust with the beaten egg"): one is still one. */
function eggWashOnly(recipe: Pick<Recipe, 'steps'>): boolean {
  const withEgg = recipe.steps.filter((s) => /\beggs?\b/i.test(s));
  return withEgg.length > 0 && withEgg.every((s) => /\bbrush/i.test(s));
}

/**
 * Whether eggs scale to the half ("1½ eggs") rather than a whole egg: in a bake, where the
 * ratio matters, unless the egg is only a wash. Elsewhere 1.5 eggs rounds to 2.
 */
export function halfEggs(recipe: Recipe): boolean {
  return (isBaking(recipe) || isDessert(recipe)) && !eggWashOnly(recipe);
}

/** Bake by weight (your setting) shows grams only in bakes and desserts; other cooking keeps its measures. */
export function weighsIn(recipe: Recipe, bakeByWeight: boolean | undefined): boolean {
  return !!bakeByWeight && (isBaking(recipe) || isDessert(recipe));
}

/** A bake whose eggs come out as half an egg at this batch size ("1½"). */
export function needsHalfEgg(recipe: Recipe, factor: number, amountOf: (i: RecipeIngredient) => string | undefined = (i) => i.amount): boolean {
  if (factor === 1 || !halfEggs(recipe)) return false;
  return recipe.ingredients.some((i) => {
    if (!isWholeEgg(i)) return false;
    const m = amountOf(i)?.match(/^\s*(\d+(?:\.\d+)?|\d*[½¼¾])/);
    if (!m) return false;
    const v = parseNum(m[1]) * factor;
    return Math.abs(Math.round(v * 2) / 2 - Math.round(v)) > 0.01;
  });
}

/**
 * The lines to show above the steps when the batch isn't the recipe's own size:
 * which pan, how the time changes, and half an egg. Empty when there's nothing to say
 * beyond the general note.
 */
export function panNotes(
  recipe: Recipe,
  factor: number,
  system: UnitSystem,
  amountOf?: (i: RecipeIngredient) => string | undefined,
): string[] {
  const lines: string[] = [];
  const plan = panPlan(recipe, factor);
  if (plan) {
    if (plan.kind === 'cups') {
      lines.push(
        plan.from.pan.family === 'ramekin'
          ? t('plan.pan.ramekins', { count: plan.cups })
          : t(plan.from.pan.shape === 'miniMuffin' ? 'plan.pan.miniMuffinCups' : 'plan.pan.muffinCups', { count: plan.cups }) +
              (plan.tins > 1 ? ` ${t('plan.pan.tins', { count: plan.tins })}` : ''),
      );
    } else if (plan.kind === 'rounds') {
      lines.push(t('plan.pan.rounds'));
    } else if (plan.kind === 'same') {
      lines.push(t('plan.pan.same', { pan: panLabel(plan.use, system) }));
    } else {
      lines.push(t('plan.pan.swap', { pan: panLabel(plan.use, system), was: panLabel(plan.from, system) }));
    }
    if (plan.time) lines.push(t(`plan.pan.time.${plan.time}` as TKey));
  }
  if (needsHalfEgg(recipe, factor, amountOf)) lines.push(t('plan.pan.halfEgg'));
  return lines;
}
