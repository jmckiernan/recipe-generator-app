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

/** "2" + "egg" → "eggs": when the amount is just a count above one, the food name is plural. */
export function nameForAmount(amount: string | undefined, name: string): string {
  if (!amount || !/^\s*(\d+(\.\d+)?|\d*[½⅓⅔¼¾⅛])\s*$/.test(amount)) return name;
  if (!(parseNum(amount) > 1) || /s$/.test(name)) return name;
  if (/(ch|sh|x|tomato|potato)$/.test(name)) return `${name}es`;
  if (/[^aeiou]y$/.test(name)) return `${name.slice(0, -1)}ies`;
  return `${name}s`;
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
