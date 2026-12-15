// Multiply recipe amounts for 2x, 3x... batches: "1½ cups" ×3 → "4½ cups",
// "1 large head (about 4 cups chopped)" ×2 → "2 large heads (about 8 cups chopped)".

const UNICODE: Record<string, number> = { '½': 0.5, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 0.25, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };
const FRACS: [number, string][] = [
  [0, ''],
  [0.125, '⅛'],
  [0.25, '¼'],
  [1 / 3, '⅓'],
  [0.5, '½'],
  [2 / 3, '⅔'],
  [0.75, '¾'],
  [1, ''],
];

/** 4.5 → "4½", 0.333 → "⅓", 2.2 → "2.2" */
export function formatQty(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const part = n - whole;
  let best = FRACS[0];
  for (const f of FRACS) if (Math.abs(part - f[0]) < Math.abs(part - best[0])) best = f;
  if (Math.abs(part - best[0]) > 0.04) return String(Math.round(n * 10) / 10);
  const w = best[0] === 1 ? whole + 1 : whole;
  if (!best[1]) return String(w);
  return w ? `${w}${best[1]}` : best[1];
}

// Words that get an "s" (or "es") once there's more than one.
export const UNITS = new Set([
  'cup', 'can', 'clove', 'head', 'slice', 'tablespoon', 'teaspoon', 'pound', 'package', 'stalk', 'egg', 'piece', 'sprig',
  'jar', 'bag', 'block', 'fillet', 'link', 'breast', 'thigh', 'tortilla', 'bun', 'handful', 'scoop', 'carton', 'bottle', 'ear', 'rib',
  'leaf', 'loaf', 'strip', 'patty', 'wedge', 'container', 'sheet', 'stick', 'pint', 'quart', 'packet',
]);
export const ES = new Set(['bunch', 'pinch', 'dash', 'box', 'batch']);

export function plural(word: string): string {
  const lower = word.toLowerCase();
  if (ES.has(lower)) return `${word}es`;
  if (lower === 'leaf') return word.slice(0, -1) + 'ves';
  if (lower === 'loaf') return word.slice(0, -1) + 'ves';
  if (lower === 'patty') return word.slice(0, -1) + 'ies';
  return `${word}s`;
}

// A number: "1 1/2", "1/2", "1½", "½", "2", "2.5". Not a size like "28-oz" or "8-inch".
const NUM = /(\d+\s+\d+\/\d+|\d+\/\d+|\d*[½⅓⅔¼¾⅛⅜⅝⅞]|\d+(?:\.\d+)?)(?![\d/]|-\w|\s*(?:°|%|inch|in\.|-inch))/g;

export function parseNum(s: string): number {
  const t = s.trim();
  const mixed = t.match(/^(\d+)\s+(\d+)\/(\d+)$/);
  if (mixed) return +mixed[1] + +mixed[2] / +mixed[3];
  const frac = t.match(/^(\d+)\/(\d+)$/);
  if (frac) return +frac[1] / +frac[2];
  const uni = t.match(/^(\d*)([½⅓⅔¼¾⅛⅜⅝⅞])$/);
  if (uni) return (uni[1] ? +uni[1] : 0) + UNICODE[uni[2]];
  return parseFloat(t);
}

/** Multiply every quantity in an amount string. */
export function scaleAmount(amount: string, factor: number): string {
  if (factor === 1 || !amount) return amount;
  // "a 28-oz can" → "3 28-oz cans"
  let out = amount.replace(/\ba (\d+-\w+) (\w+)/g, (_m, size: string, unit: string) => `${factor} ${size} ${plural(unit)}`);
  out = out.replace(NUM, (m: string, _g: string, offset: number, whole: string) => {
    // Already rewritten above ("3 28-oz cans"): leave the count alone.
    if (/^\d+ \d+-/.test(whole.slice(offset))) return m;
    return formatQty(parseNum(m) * factor);
  });
  // The unit after the number agrees with it, after a size too: "2 large head" → "2 large
  // heads", "1 (15-oz) cans" → "1 (15-oz) can", "1 cups" → "1 cup".
  return out.replace(/(\d[\d½⅓⅔¼¾⅛]*|[½⅓⅔¼¾⅛])(\s+(?:\([^()]*\)\s*)?(?:large|medium|small|big|whole)?\s*)([a-z]+)\b/gi, (m, n: string, mid: string, word: string) => {
    const value = parseNum(n);
    const one = singular(word);
    if (!UNITS.has(one) && !ES.has(one)) return m;
    if (value > 1 && one === word.toLowerCase()) return `${n}${mid}${plural(word)}`;
    if (value <= 1 && one !== word.toLowerCase()) return `${n}${mid}${one}`;
    return m;
  });
}

/**
 * An amount in two parts: what goes before the food's name, and a note that reads better
 * after it, with what joins them (a comma, a colon or "for").
 *   "1 lb ripe, hulled and quartered" → ["1 lb ripe", ", hulled and quartered"]: "1 lb ripe strawberry, hulled and quartered"
 *   "1½ tbsp, preferably aged"        → ["1½ tbsp", ", preferably aged"]
 *   "⅓ cup melted for the dough, …"   → ["⅓ cup melted", " for the dough, …"]: "⅓ cup melted butter for the dough, …"
 *   "1⅔ cups: ⅔ cup for the filling…" → ["1⅔ cups", ": ⅔ cup for the filling…"]
 * Adjectives in a row stay together ("6 bone-in, skin-on" chicken thighs, "2 large, ripe"
 * avocados), and so does anything in brackets ("1 (14.5-oz, fire-roasted) can").
 */
export function splitAmountNote(amount: string | undefined): [string | undefined, string] {
  const text = amount?.trim();
  if (!text) return [undefined, ''];
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    if (depth > 0) continue;
    const head = text.slice(0, i).trim();
    // "1,000 g" is one number.
    if (c === ',' && /\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? '')) continue;
    if (c === ',') {
      const tail = text.slice(i + 1).trim();
      if (!tail) return [head || undefined, ''];
      if (!head) return [undefined, `, ${tail}`];
      // "bone-in, skin-on": the next part is one adjective after another one, not a note.
      const next = tail.split(',')[0].trim();
      const last = head.split(/\s+/).pop() ?? '';
      const describes = !/[\d½⅓⅔¼¾⅛)]$/.test(last) && !isUnit(last.replace(/\.$/, ''));
      if (describes && /^\S+$/.test(next) && !/ed$/i.test(next)) continue;
      return [head, `, ${tail}`];
    }
    // "1⅔ cups: ⅔ cup for the filling", "1 cup for serving".
    if (head && (c === ':' || /^\sfor\s/i.test(text.slice(i, i + 5)))) return [head, text.slice(i).replace(/^\s+/, c === ':' ? '' : ' ')];
  }
  return [text, ''];
}

/**
 * "2" + "egg" → "eggs", "3 large" + "egg" → "eggs": when the amount is a count above one
 * (with a size or not), the food name is plural.
 */
export function nameForAmount(amount: string | undefined, name: string): string {
  const count = amount?.match(/^\s*(\d+(?:\.\d+)?|\d*[½⅓⅔¼¾⅛])(?:\s+(?:small|medium|large|extra-large|big|jumbo))?\s*$/);
  if (!count) return name;
  if (!(parseNum(count[1]) > 1) || /s$/.test(name)) return name;
  if (/(ch|sh|x|tomato|potato)$/.test(name)) return `${name}es`;
  if (/[^aeiou]y$/.test(name)) return `${name.slice(0, -1)}ies`;
  return `${name}s`;
}

export interface IngredientParts {
  /** Before the name, in bold on the recipe page: "1 lb ripe". */
  measure?: string;
  /** The food, plural after a count; empty when the measure already says it ("8 leftover cookies"). */
  name: string;
  /** After the name, with what joins it: ", hulled and quartered", " for the glaze", ": ⅔ cup for the filling…". */
  note: string;
}

/** An ingredient line in its parts, from the amount to show (already scaled) and the food. */
export function ingredientParts(amount: string | undefined, food: string): IngredientParts {
  const [measure, note] = splitAmountNote(amount);
  return { measure, name: measure && saysFood(measure, food) ? '' : nameForAmount(measure, food), note };
}

/** "1 lb ripe strawberry, hulled and quartered", "2 avocados, diced", "salt". */
export function ingredientText(p: IngredientParts): string {
  return [p.measure, p.name].filter(Boolean).join(' ') + p.note;
}

/** "8 leftover cookies" + "cookie", "6 cups cubed leftover cake" + "cake": the amount ends with the food. */
function saysFood(measure: string, food: string): boolean {
  const said = measure.toLowerCase().replace(/\([^()]*\)/g, ' ').trim().split(/\s+/);
  const words = food.toLowerCase().trim().split(/\s+/);
  if (said.length <= words.length) return false;
  const end = said.slice(-words.length);
  // The last word as one or more of it: "cake", "cookies" ("cooky" is no help: compare plurals too).
  const same = (said: string, w: string) => said === w || said === nameForAmount('2', w) || singular(said) === singular(w);
  return words.every((w, i) => (i === words.length - 1 ? same(end[i], w) : end[i] === w));
}

// ---- Step text ----
// Only quantities of food get multiplied: "whisk in 2 cups milk" → "6 cups milk", "6-8 whisked eggs" → "18-24 whisked eggs".
// Times, temperatures, pan sizes and "cut into 4 pieces" stay as written.

const ABBR = new Set(['tbsp', 'tsp', 'oz', 'lb', 'g', 'kg', 'ml', 'l', 'qt', 'pt', 'ounce', 'gram', 'liter', 'litre', 'quart', 'pint']);
const TIME = new Set(['min', 'mins', 'minute', 'minutes', 's', 'sec', 'secs', 'second', 'seconds', 'hour', 'hours', 'hr', 'hrs', 'day', 'days', 'degree', 'degrees', 'week', 'weeks', 'time', 'times', 'more']);

export function singular(word: string): string {
  const w = word.toLowerCase();
  if (w.length < 4) return w.replace(/s$/, '');
  if (/ies$/.test(w)) return w.slice(0, -3) + 'y';
  if (/(oes|ches|shes|xes)$/.test(w)) return w.slice(0, -2);
  // "cloves", "olives", "chives" just lose the s; "leaves", "halves" end in f.
  if (/(?:clove|olive|chive|glove)s$/.test(w)) return w.slice(0, -1);
  if (/ves$/.test(w)) return w.slice(0, -3) + 'f';
  return w.replace(/s$/, '');
}

function isUnit(word: string): boolean {
  const s = singular(word);
  return UNITS.has(s) || ES.has(s) || ABBR.has(word.toLowerCase()) || ABBR.has(s) || s === 'cup';
}

const Q = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|\d*[½⅓⅔¼¾⅛]|\d+(?:\.\d+)?)`;
const STEP_QTY = new RegExp(String.raw`(^|[^\w°/.\-–])(${Q})(?:(\s*(?:-|–|to)\s*)(${Q}))?(\s+)([A-Za-z]+)(?=(?:\s+([A-Za-z]+))?)`, 'g');

/** Scale the food amounts inside a recipe step. `foods` are the recipe's ingredient names. */
export function scaleStepText(
  text: string,
  factor: number,
  foods: string[],
  /** How to write a scaled number; `word` is the unit or food after it. Defaults to formatQty. */
  round: (n: number, word: string) => string = (n) => formatQty(n),
): string {
  if (factor === 1 || !text) return text;
  const foodWords = new Set(foods.flatMap((f) => f.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2).map(singular)));
  const isFood = (w?: string) => !!w && foodWords.has(singular(w));
  const out = text.replace(STEP_QTY, (m, pre: string, a: string, dash: string | undefined, b: string | undefined, sp: string, w1: string, ...rest) => {
    const offset = rest[rest.length - 2] as number;
    const whole = rest[rest.length - 1] as string;
    const w2 = rest[0] as string | undefined;
    if (TIME.has(w1.toLowerCase())) return m;
    if (!(isUnit(w1) || isFood(w1) || isUnit(w2 ?? '') || isFood(w2))) return m;
    if (/\b(?:into|every|per)\s*$/i.test(whole.slice(0, offset + pre.length))) return m;
    const before = parseNum(b ?? a);
    const scaledA = round(parseNum(a) * factor, w1);
    const scaled = b ? `${scaledA}${dash}${round(parseNum(b) * factor, w1)}` : scaledA;
    let word = w1;
    if (before > 1 && parseNum(b ?? a) * factor <= 1) {
      // Scaled down to one: "2 cloves" → "1 clove".
      const s = singular(w1);
      if (s !== w1.toLowerCase() && (UNITS.has(s) || ES.has(s))) word = s;
    } else if (before <= 1 && parseNum(b ?? a) * factor > 1) {
      const s = w1.toLowerCase();
      if (UNITS.has(s) || ES.has(s)) word = plural(w1);
      else if (isFood(w1) && singular(w1) === s && !isUnit(w2 ?? '') && !isFood(w2)) word = nameForAmount('2', w1);
    }
    return `${pre}${scaled}${sp}${word}`;
  });
  return out.replace(/\b(?:half a|a half) cup\b/gi, () => `${round(0.5 * factor, 'cup')} ${0.5 * factor > 1 ? 'cups' : 'cup'}`);
}
