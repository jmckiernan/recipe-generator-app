// Prices you paid: one entry per line of a scanned receipt (or a price you typed on the
// Spending page). They're shared with the household along with My food.
//
// domain/cost.ts turns them into your prices for recipes, tossed food and the shopping
// list; this file holds what doesn't need the typical-price table: reading pack sizes,
// telling whether two entries are the same product, and adding up what you spent.
//
// Money is in US dollars, like the typical-price table. A receipt in another currency
// keeps its currency and is left out of every figure for now.

export interface Purchase {
  uid: string;
  /** Plain food name, as on My food ("greek yogurt"). */
  name: string;
  brand?: string;
  /** Pack size as printed ("32 oz", "1 gal", "12 ct"). */
  size?: string;
  store?: string;
  /** What the line cost: after any coupon on it, before tax. */
  paid: number;
  /** Units bought on the line (3 avocados, 12 eggs); 1 for a pack or food sold by weight. */
  count: number;
  /** Pounds, for food sold by weight. */
  weightLb?: number;
  /** YYYY-MM-DD */
  boughtAt: string;
  source: PriceSource;
  /** The lines of one receipt share this id. */
  receipt?: string;
  currency: string;
}

export type PriceSource = 'receipt' | 'typed';

/** The currency every money figure is in. */
export const HOME_CURRENCY = 'USD';

/** Most a line can say it cost; more is a misread. */
export const MAX_PAID = 9999;
/** Longest brand, store and size kept (the household database allows the same). */
export const MAX_TEXT = { brand: 60, store: 60, size: 30, name: 80 } as const;

export const counts = (p: Pick<Purchase, 'currency'>) => p.currency === HOME_CURRENCY;

/** "$3.49", "$1,240.00": an amount you paid, to the cent (no ≈: it's what the receipt said). */
export function formatMoney(n: number): string {
  const [whole, cents] = (Math.round(n * 100) / 100).toFixed(2).split('.');
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${cents}`;
}

// ---------- Reading what a receipt said ----------

/** A price a receipt or a person gave: dollars and cents, or undefined when it isn't one (0 = unreadable). */
export function cleanPrice(v: unknown): number | undefined {
  const n = typeof v === 'string' ? parseTypedPrice(v) : typeof v === 'number' ? v : NaN;
  if (n === undefined || !Number.isFinite(n) || n <= 0 || n > MAX_PAID) return undefined;
  return Math.round(n * 100) / 100;
}

/** "$3.49", "3,49", "3.49 " → 3.49. Undefined for anything else. */
export function parseTypedPrice(s: string): number | undefined {
  const m = /^\s*\$?\s*(\d{1,4})(?:[.,](\d{1,2}))?\s*$/.exec(s);
  if (!m) return undefined;
  return Number(`${m[1]}.${(m[2] ?? '0').padEnd(2, '0')}`);
}

/** Pounds of food sold by weight, or undefined. */
export function cleanWeight(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n) || n <= 0 || n >= 1000) return undefined;
  return Math.round(n * 1000) / 1000;
}

/** Trimmed text up to `max` characters, or undefined when empty. */
export function cleanText(v: unknown, max: number): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim().replace(/\s+/g, ' ').slice(0, max).trim();
  return s || undefined;
}

/**
 * Where an online order came from: "Safeway · Instacart". Delivery prices usually run
 * higher than the shelf's, so they get their own store name and never mix with the
 * store's own receipts. One name when the store delivers its own ("Walmart").
 */
export function orderStore(store: unknown, service: unknown): string {
  const s = cleanText(store, MAX_TEXT.store) ?? '';
  const via = cleanText(service, MAX_TEXT.store) ?? '';
  if (!s || !via) return s || via;
  const a = s.toLowerCase();
  const b = via.toLowerCase();
  if (a.includes(b) || b.includes(a)) return s.length >= via.length ? s : via;
  return `${s} · ${via}`.slice(0, MAX_TEXT.store).trim();
}

/** A 3-letter currency code, upper case; undefined when it isn't one. */
export function cleanCurrency(v: unknown): string | undefined {
  return typeof v === 'string' && /^[a-z]{3}$/i.test(v.trim()) ? v.trim().toUpperCase() : undefined;
}

/**
 * The receipt's date, when it's a real day no later than today and less than about a
 * year ago (anything else is a misread); otherwise undefined.
 */
export function receiptDate(v: unknown, today: Date = new Date()): string | undefined {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return undefined;
  const d = new Date(`${v}T12:00:00`);
  if (Number.isNaN(d.getTime()) || isoDay(d) !== v) return undefined;
  const days = (startOfDay(today).getTime() - startOfDay(d).getTime()) / DAY;
  return days >= 0 && days <= 400 ? v : undefined;
}

// ---------- Pack sizes ----------

export type SizeFamily = 'weight' | 'volume' | 'count';

/** A pack size in base units: ounces of weight, teaspoons of volume, or a count. */
export interface Size {
  family: SizeFamily;
  value: number;
}

const SIZE_UNITS: [RegExp, SizeFamily, number][] = [
  [/^(fl\.? ?oz|fluid ounces?)$/, 'volume', 6],
  [/^(oz|ounces?)$/, 'weight', 1],
  [/^(lbs?|pounds?|#)$/, 'weight', 16],
  [/^(g|grams?|gr)$/, 'weight', 1 / 28.3495],
  [/^(kg|kilos?|kilograms?)$/, 'weight', 35.274],
  [/^(gal|gallons?)$/, 'volume', 768],
  [/^(qt|quarts?)$/, 'volume', 192],
  [/^(pt|pints?)$/, 'volume', 96],
  [/^(cups?)$/, 'volume', 48],
  [/^(l|liters?|litres?|ltr)$/, 'volume', 202.884],
  [/^(ml|milliliters?|millilitres?)$/, 'volume', 0.202884],
  [/^(ct|count|pk|pack|packs|pc|pcs|pieces?|ea|each)$/, 'count', 1],
  [/^(dozen|dz|doz)$/, 'count', 12],
];

/** "32 oz", "1/2 gal", "64 fl oz", "12 ct", "18-pack", "a dozen" → base units; undefined when it can't tell. */
export function parseSize(size: string | undefined): Size | undefined {
  if (!size) return undefined;
  const s = size.toLowerCase().replace(/half (a )?gal(lon)?/, '0.5 gal').replace(/^(a )?(dozen|doz|dz)$/, '1 dozen');
  const m = /(\d+(?:\.\d+)?|\d+\/\d+)\s*-?\s*([a-z#][a-z. ]*?)\s*$/.exec(s.replace(/\(.*?\)/g, ' ').trim());
  if (!m) return undefined;
  const n = m[1].includes('/') ? Number(m[1].split('/')[0]) / Number(m[1].split('/')[1]) : Number(m[1]);
  if (!(n > 0)) return undefined;
  const unit = m[2].trim();
  for (const [re, family, base] of SIZE_UNITS) if (re.test(unit)) return { family, value: n * base };
  return undefined;
}

// ---------- The same product, the same store ----------

/** Lower case, no punctuation, single spaces: "Trader Joe's" and "TRADER JOES" read the same. */
export function plainWords(s: string): string {
  return s
    .toLowerCase()
    .replace(/['’.,&-]/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sameText(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && plainWords(a) !== '' && plainWords(a) === plainWords(b);
}

/** Two pack sizes are the same when they're the same amount (within 2%), or read the same. */
export function sameSize(a: string | undefined, b: string | undefined): boolean {
  const x = parseSize(a);
  const y = parseSize(b);
  if (x && y) return x.family === y.family && Math.abs(x.value - y.value) <= 0.02 * Math.max(x.value, y.value);
  return sameText(a, b);
}

// ---------- Dates ----------

const DAY = 86_400_000;

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** YYYY-MM-DD, local time. */
export function isoDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** The first day of this budget week: Sunday, as US grocery weeks and calendars count. */
export function weekStart(today: Date = new Date()): string {
  const d = startOfDay(today);
  d.setDate(d.getDate() - d.getDay());
  return isoDay(d);
}

/** The first day of the month `ago` months back (0 = this month). */
export function monthStart(today: Date = new Date(), ago = 0): string {
  return isoDay(new Date(today.getFullYear(), today.getMonth() - ago, 1));
}

/** Days from one YYYY-MM-DD to another (positive when `to` is later). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / DAY);
}

// ---------- What you spent ----------

export interface SpendTotal {
  spent: number;
  /** Lines with a price. */
  lines: number;
  /** Shopping trips: each receipt, and typed prices by day and store. */
  trips: number;
}

/** What the food you bought from `from` up to (not including) `to` cost, in dollars. */
export function spentBetween(purchases: Purchase[], from: string, to?: string): SpendTotal {
  const trips = new Set<string>();
  let spent = 0;
  let lines = 0;
  for (const p of purchases) {
    if (!counts(p) || p.boughtAt < from || (to && p.boughtAt >= to)) continue;
    spent += p.paid;
    lines += 1;
    trips.add(p.receipt || `typed|${p.boughtAt}|${plainWords(p.store ?? '')}`);
  }
  return { spent: Math.round(spent * 100) / 100, lines, trips: trips.size };
}

/** Spent so far this budget week (since Sunday). */
export function spentThisWeek(purchases: Purchase[], today: Date = new Date()): number {
  return spentBetween(purchases, weekStart(today)).spent;
}

/** This calendar month and the one before, local time (the same months as the Food report). */
export function spentByMonth(purchases: Purchase[], today: Date = new Date()): { month: SpendTotal; lastMonth: SpendTotal } {
  const thisMonth = monthStart(today);
  return { month: spentBetween(purchases, thisMonth), lastMonth: spentBetween(purchases, monthStart(today, 1), thisMonth) };
}
