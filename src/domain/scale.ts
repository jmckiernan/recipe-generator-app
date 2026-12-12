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
const UNITS = new Set([
  'cup', 'can', 'clove', 'head', 'slice', 'tablespoon', 'teaspoon', 'pound', 'package', 'stalk', 'egg', 'piece', 'sprig',
  'jar', 'bag', 'block', 'fillet', 'link', 'breast', 'thigh', 'tortilla', 'bun', 'handful', 'scoop', 'carton', 'bottle', 'ear', 'rib',
  'leaf', 'loaf', 'strip', 'patty', 'wedge', 'container', 'sheet', 'stick', 'pint', 'quart', 'packet',
]);
const ES = new Set(['bunch', 'pinch', 'dash', 'box', 'batch']);

function plural(word: string): string {
  const lower = word.toLowerCase();
  if (ES.has(lower)) return `${word}es`;
  if (lower === 'leaf') return word.slice(0, -1) + 'ves';
  if (lower === 'loaf') return word.slice(0, -1) + 'ves';
  if (lower === 'patty') return word.slice(0, -1) + 'ies';
  return `${word}s`;
}

// A number: "1 1/2", "1/2", "1½", "½", "2", "2.5". Not a size like "28-oz" or "8-inch".
const NUM = /(\d+\s+\d+\/\d+|\d+\/\d+|\d*[½⅓⅔¼¾⅛⅜⅝⅞]|\d+(?:\.\d+)?)(?![\d/]|-\w|\s*(?:°|%|inch|in\.|-inch))/g;

function parseNum(s: string): number {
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
  // Pluralize a unit right after a number above one: "2 large head" → "2 large heads".
  return out.replace(/(\d[\d½⅓⅔¼¾⅛]*|[½⅓⅔¼¾⅛])(\s+(?:large|medium|small|big|whole)?\s*)([a-z]+)\b/gi, (m, n: string, mid: string, word: string) => {
    const value = parseNum(n);
    if (!(value > 1) || !UNITS.has(word.toLowerCase()) && !ES.has(word.toLowerCase())) return m;
    return `${n}${mid}${plural(word)}`;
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
