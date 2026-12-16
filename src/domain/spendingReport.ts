// The Spending report: where grocery money goes, month by month, by kind of food, by food
// and by store, what tossed food cost by kind, and a few plain observations from the
// household's own prices. Pure functions; the Spending page only draws them.
//
// Speed: buildSpendIndex reads the prices once (a year of receipts is a few thousand
// lines) into one bucket per month; every figure after that reads the buckets, which hold
// a few dozen sections, groups, foods and stores each. The page builds the index once per
// change to the prices (useMemo).
//
// Months are calendar months in local time, like the rest of the app: a price's day
// (YYYY-MM-DD, as printed) is its month; a log entry's timestamp is read in local time.
// Only prices in the home currency count (domain/prices `counts`); the others are
// tallied by currency so the page can say they were left out.

import { classify, GROUPS, SECTIONS, type GroupId, type SectionId } from './taxonomy';
import { matchName } from './normalize';
import { tossedCost } from './cost';
import type { LogEvent } from './insights';
import { counts, formatMoney, parseSize, plainWords, type Purchase } from './prices';
import { t as tr } from '../i18n';

/** "2026-12". */
export type MonthKey = string;

/** Months the report looks back over, this one included. */
export const REPORT_MONTHS = 12;
/** Past months (with prices) needed before a month is compared with "your usual month". */
export const USUAL_MIN_MONTHS = 2;

const pad = (n: number) => String(n).padStart(2, '0');

/** The month of a local date. */
export function monthKey(d: Date): MonthKey {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

/** The month `by` months after `key` (negative: before). */
export function shiftMonth(key: MonthKey, by: number): MonthKey {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + by, 1));
}

/** The last `n` months, oldest first, ending with this one. */
export function lastMonths(today: Date = new Date(), n = REPORT_MONTHS): MonthKey[] {
  const now = monthKey(today);
  return Array.from({ length: n }, (_, i) => shiftMonth(now, i - (n - 1)));
}

/** The local month of an ISO timestamp ("2026-12-01T03:00:00Z" is November in New York). */
export function monthOfTimestamp(iso: string): MonthKey | undefined {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? undefined : monthKey(d);
}

// ---------- Delivery ----------

/** Delivery apps and online grocers: what they charge usually runs above the shelf price. */
const DELIVERY = /\b(instacart|doordash|door dash|uber ?eats|uber|shipt|gopuff|go puff|amazon fresh|amazon|whole foods (?:via|on) amazon|fresh direct|freshdirect|peapod|boxed|thrive market|misfits market|imperfect foods|weee|hungryroot|grubhub|postmates|delivery|rappi|cornershop|walmart\+|walmart delivery|kroger delivery)\b/;

/**
 * Bought through delivery or online: an order saved as "Safeway · Instacart" (domain/prices
 * orderStore), or a store that is itself a delivery app. A store that delivers its own and
 * also has shops ("Walmart") can't be told apart from a trip there, so it counts as in-store.
 */
export function isDelivery(store: string | undefined): boolean {
  if (!store) return false;
  return store.includes(' · ') || DELIVERY.test(plainWords(store));
}

// ---------- The index ----------

interface Tally {
  spent: number;
  lines: number;
  trips: Set<string>;
}

interface FoodTally extends Tally {
  /** As last bought, and the day it was. */
  name: string;
  day: string;
  section: SectionId;
}

interface StoreTally extends Tally {
  name: string;
  delivery: boolean;
}

interface MonthBucket extends Tally {
  sections: Map<SectionId, number>;
  groups: Map<GroupId, number>;
  foods: Map<string, FoodTally>;
  stores: Map<string, StoreTally>;
  typed: number;
}

/** A unit price for comparing purchases of one food: per pound, or per item of one pack size. */
interface UnitPrice {
  day: string;
  name: string;
  /** 'lb', a pack size ("weight|32"), or 'none' when the size isn't known (never compared). */
  unit: string;
  /** The size as printed, for showing which pack is compared. */
  size?: string;
  price: number;
  /** plainWords of the store ('' when none was given), and as printed. */
  store: string;
  storeName: string;
}

/**
 * What one purchase is compared by: per pound for food sold by weight, else its pack size
 * in base units (domain/prices parseSize: "32 oz" and "2 lb" are both ounces, rounded so
 * "32 oz" and "32oz" match). 'none' when the size can't be told: such prices are never
 * compared with others, since two packs of unknown size may not be the same amount.
 */
export function unitOf(p: Pick<Purchase, 'weightLb' | 'size'>): string {
  if (p.weightLb) return 'lb';
  const size = parseSize(p.size);
  if (size) return `${size.family}|${Math.round(size.value * 10) / 10}`;
  const words = plainWords(p.size ?? '');
  return words ? `text|${words}` : 'none';
}

export interface OtherCurrency {
  currency: string;
  lines: number;
  spent: number;
}

export interface SpendIndex {
  /** The report's months, oldest first, ending with this one. */
  months: MonthKey[];
  thisMonth: MonthKey;
  buckets: Map<MonthKey, MonthBucket>;
  /** Unit prices by food, oldest first, over the report's months. */
  units: Map<string, UnitPrice[]>;
  /** Prices in other currencies over the report's months: left out of every figure. */
  other: OtherCurrency[];
}

const tally = (): Tally => ({ spent: 0, lines: 0, trips: new Set() });
const emptyBucket = (): MonthBucket => ({ ...tally(), sections: new Map(), groups: new Map(), foods: new Map(), stores: new Map(), typed: 0 });
const round2 = (n: number) => Math.round(n * 100) / 100;
const add = <K>(m: Map<K, number>, k: K, v: number) => m.set(k, (m.get(k) ?? 0) + v);

/** The food a price is for: "chicken breasts" and "boneless chicken breast" are one food. */
export const foodKey = (name: string) => matchName(name) || name.toLowerCase();

/** One shopping trip: each receipt, and typed prices by day and store (as domain/prices counts them). */
const tripOf = (p: Purchase) => p.receipt || `typed|${p.boughtAt}|${plainWords(p.store ?? '')}`;

/** Read the prices once into one bucket per month of the report. */
export function buildSpendIndex(purchases: Purchase[], today: Date = new Date(), n = REPORT_MONTHS): SpendIndex {
  const months = lastMonths(today, n);
  const first = months[0];
  const thisMonth = months[months.length - 1];
  const buckets = new Map<MonthKey, MonthBucket>();
  const units = new Map<string, UnitPrice[]>();
  const other = new Map<string, OtherCurrency>();
  for (const p of purchases) {
    const month = p.boughtAt.slice(0, 7);
    if (month < first || month > thisMonth || !(p.paid > 0)) continue;
    if (!counts(p)) {
      const o = other.get(p.currency) ?? { currency: p.currency, lines: 0, spent: 0 };
      o.lines += 1;
      o.spent += p.paid;
      other.set(p.currency, o);
      continue;
    }
    let b = buckets.get(month);
    if (!b) buckets.set(month, (b = emptyBucket()));
    const trip = tripOf(p);
    b.spent += p.paid;
    b.lines += 1;
    b.trips.add(trip);
    if (p.source === 'typed') b.typed += 1;

    const group = GROUPS[classify(p.name)];
    add(b.sections, group.section, p.paid);
    add(b.groups, group.id, p.paid);

    const key = foodKey(p.name);
    let f = b.foods.get(key);
    if (!f) b.foods.set(key, (f = { ...tally(), name: p.name, day: p.boughtAt, section: group.section }));
    else if (p.boughtAt > f.day) {
      f.name = p.name;
      f.day = p.boughtAt;
    }
    f.spent += p.paid;
    f.lines += 1;
    f.trips.add(trip);

    const storeKey = plainWords(p.store ?? '');
    let s = b.stores.get(storeKey);
    if (!s) b.stores.set(storeKey, (s = { ...tally(), name: p.store?.trim() ?? '', delivery: isDelivery(p.store) }));
    s.spent += p.paid;
    s.lines += 1;
    s.trips.add(trip);

    // A line of 3 tubs at "32 oz" each: the price of one tub.
    const price = p.weightLb ? p.paid / p.weightLb : p.paid / Math.max(1, p.count);
    const list = units.get(key);
    const u: UnitPrice = { day: p.boughtAt, name: p.name, unit: unitOf(p), size: p.size, price, store: storeKey, storeName: s.name };
    if (list) list.push(u);
    else units.set(key, [u]);
  }
  for (const list of units.values()) list.sort((a, b) => a.day.localeCompare(b.day));
  return {
    months,
    thisMonth,
    buckets,
    units,
    other: [...other.values()].map((o) => ({ ...o, spent: round2(o.spent) })).sort((a, b) => b.lines - a.lines || a.currency.localeCompare(b.currency)),
  };
}

// ---------- Month by month ----------

export interface MonthRow {
  month: MonthKey;
  spent: number;
  lines: number;
  trips: number;
  /** Lines typed in rather than scanned. */
  typed: number;
}

/** Each month from the first with prices up to this one, oldest first. Just this month when there are none. */
export function monthRows(ix: SpendIndex): MonthRow[] {
  const start = ix.months.findIndex((m) => ix.buckets.has(m));
  return ix.months.slice(start < 0 ? ix.months.length - 1 : start).map((month) => {
    const b = ix.buckets.get(month);
    return { month, spent: round2(b?.spent ?? 0), lines: b?.lines ?? 0, trips: b?.trips.size ?? 0, typed: b?.typed ?? 0 };
  });
}

/** Past months (not this one, which isn't over) that have prices. */
export function pastMonthsWithPrices(ix: SpendIndex): MonthKey[] {
  return ix.months.filter((m) => m !== ix.thisMonth && (ix.buckets.get(m)?.spent ?? 0) > 0);
}

export interface MonthlyAverage {
  average: number;
  /** The months it's over: past months with prices. */
  months: number;
}

/**
 * What a month usually comes to: the average of past months with prices. Months with none
 * are left out (most likely nothing was scanned then, not nothing bought), and so is this
 * month, which isn't over. Undefined before a past month has prices.
 */
export function monthlyAverage(ix: SpendIndex): MonthlyAverage | undefined {
  const past = pastMonthsWithPrices(ix);
  if (!past.length) return undefined;
  const sum = past.reduce((s, m) => s + ix.buckets.get(m)!.spent, 0);
  return { average: round2(sum / past.length), months: past.length };
}

export interface MonthExtremes {
  most: MonthRow;
  least: MonthRow;
}

/**
 * The month with the most spent and the one with the least, among months with prices.
 * This month can be the most (it only goes up) but never the least: it isn't over, so
 * early on it would nearly always be. Undefined with fewer than 2 months to pick from, or
 * when the most and the least are the same month.
 */
export function monthExtremes(rows: MonthRow[], thisMonth: MonthKey): MonthExtremes | undefined {
  const withPrices = rows.filter((r) => r.spent > 0);
  const past = withPrices.filter((r) => r.month !== thisMonth);
  if (withPrices.length < 2 || !past.length) return undefined;
  const most = withPrices.reduce((a, b) => (b.spent > a.spent ? b : a));
  const least = past.reduce((a, b) => (b.spent < a.spent ? b : a));
  return most.month === least.month ? undefined : { most, least };
}

/** The month the report opens on: this one when it has prices, else the latest that does. */
export function defaultMonth(ix: SpendIndex): MonthKey {
  for (let i = ix.months.length - 1; i >= 0; i--) if (ix.buckets.has(ix.months[i])) return ix.months[i];
  return ix.thisMonth;
}

// ---------- Periods ----------

export type Period = { kind: 'month'; month: MonthKey } | { kind: 'last'; months: 3 | 12 };

/** The months a period covers. */
export function periodMonths(ix: SpendIndex, period: Period): MonthKey[] {
  return period.kind === 'month' ? [period.month] : ix.months.slice(-period.months);
}

function sumMaps<K>(maps: Map<K, number>[]): Map<K, number> {
  const out = new Map<K, number>();
  for (const m of maps) for (const [k, v] of m) add(out, k, v);
  return out;
}

const bucketsOf = (ix: SpendIndex, months: MonthKey[]) => months.map((m) => ix.buckets.get(m)).filter((b): b is MonthBucket => !!b);

// ---------- By kind of food ----------

export interface GroupSpend {
  group: GroupId;
  spent: number;
  /** Of the section, 0–100. */
  share: number;
}

export interface CategorySpend {
  section: SectionId;
  spent: number;
  /** Of everything in the period, 0–100. */
  share: number;
  /** A month's worth: spent over the months in the period that have prices. */
  perMonth: number;
  /**
   * One month only: what this kind of food usually comes to in a month (the average of the
   * other past months with prices), once there are a few of those.
   */
  usual?: number;
  /** One month only: spent − usual. */
  diff?: number;
  /** Most first. */
  groups: GroupSpend[];
}

export interface CategoryBreakdown {
  total: number;
  /** Months in the period that have prices. */
  monthsWithPrices: number;
  /** The period takes in this month, which isn't over. */
  partial: boolean;
  /** Most first; Other last. */
  categories: CategorySpend[];
}

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

/** Spend by section of My food (Meat, Dairy & eggs, …) over a period, with its groups. */
export function byCategory(ix: SpendIndex, period: Period): CategoryBreakdown {
  const months = periodMonths(ix, period);
  const buckets = bucketsOf(ix, months);
  const sections = sumMaps(buckets.map((b) => b.sections));
  const groups = sumMaps(buckets.map((b) => b.groups));
  const total = buckets.reduce((s, b) => s + b.spent, 0);
  const n = Math.max(1, buckets.length);

  // Your usual month, by section: the other past months with prices.
  let usual: Map<SectionId, number> | undefined;
  if (period.kind === 'month') {
    const others = pastMonthsWithPrices(ix).filter((m) => m !== period.month);
    if (others.length >= USUAL_MIN_MONTHS) {
      usual = sumMaps(bucketsOf(ix, others).map((b) => b.sections));
      for (const [k, v] of usual) usual.set(k, v / others.length);
      // A section bought in other months but not this one is still part of "usual".
      for (const k of usual.keys()) if (!sections.has(k)) sections.set(k, 0);
    }
  }

  const byGroup = new Map<SectionId, GroupSpend[]>();
  for (const [group, spent] of groups) {
    const section = GROUPS[group].section;
    const list = byGroup.get(section) ?? [];
    list.push({ group, spent: round2(spent), share: pct(spent, sections.get(section) ?? 0) });
    byGroup.set(section, list);
  }

  const categories = [...sections]
    .map(([section, spent]): CategorySpend => {
      const u = usual?.get(section) ?? (usual ? 0 : undefined);
      return {
        section,
        spent: round2(spent),
        share: pct(spent, total),
        perMonth: round2(spent / n),
        ...(u !== undefined ? { usual: round2(u), diff: round2(spent - u) } : {}),
        groups: (byGroup.get(section) ?? []).sort((a, b) => b.spent - a.spent || a.group.localeCompare(b.group)),
      };
    })
    .filter((c) => c.spent > 0 || (c.usual ?? 0) >= 1)
    .sort((a, b) => (a.section === 'other' ? 1 : 0) - (b.section === 'other' ? 1 : 0) || b.spent - a.spent || a.section.localeCompare(b.section));

  return { total: round2(total), monthsWithPrices: buckets.length, partial: months.includes(ix.thisMonth), categories };
}

// ---------- Foods and stores ----------

export interface FoodSpend {
  key: string;
  /** As it was last bought in the period. */
  name: string;
  section: SectionId;
  spent: number;
  /** Times bought: trips it was on. */
  times: number;
  /** Share of everything in the period, 0–100. */
  share: number;
}

/** The foods you spend the most on over a period, most first. */
export function topFoods(ix: SpendIndex, period: Period, n = 10): FoodSpend[] {
  const months = periodMonths(ix, period);
  const out = new Map<string, { name: string; section: SectionId; spent: number; trips: number }>();
  let total = 0;
  // Oldest month first, so the name kept is the latest one.
  for (const b of bucketsOf(ix, months)) {
    total += b.spent;
    for (const [key, f] of b.foods) {
      const o = out.get(key) ?? { name: f.name, section: f.section, spent: 0, trips: 0 };
      o.name = f.name;
      o.spent += f.spent;
      o.trips += f.trips.size;
      out.set(key, o);
    }
  }
  return [...out]
    .map(([key, f]) => ({ key, name: f.name, section: f.section, spent: round2(f.spent), times: f.trips, share: pct(f.spent, total) }))
    .sort((a, b) => b.spent - a.spent || a.name.localeCompare(b.name))
    .slice(0, n);
}

export interface StoreSpend {
  /** plainWords of the store; '' for prices with no store. */
  key: string;
  /** As printed; '' when none was given. */
  name: string;
  delivery: boolean;
  spent: number;
  trips: number;
  /** spent / trips. */
  perTrip: number;
  /** Share of everything in the period, 0–100. */
  share: number;
}

export interface StoreBreakdown {
  inStore: StoreSpend[];
  delivery: StoreSpend[];
  inStoreTotal: number;
  deliveryTotal: number;
  /** Delivery's share of everything in the period, 0–100. */
  deliveryShare: number;
}

/** Spend by store over a period, in-store and delivery apart, most first. */
export function byStore(ix: SpendIndex, period: Period): StoreBreakdown {
  const months = periodMonths(ix, period);
  const out = new Map<string, { name: string; delivery: boolean; spent: number; trips: Set<string> }>();
  let total = 0;
  for (const b of bucketsOf(ix, months)) {
    total += b.spent;
    for (const [key, s] of b.stores) {
      const o = out.get(key) ?? { name: s.name, delivery: s.delivery, spent: 0, trips: new Set<string>() };
      o.spent += s.spent;
      for (const trip of s.trips) o.trips.add(trip);
      out.set(key, o);
    }
  }
  const rows = [...out]
    .map(([key, s]) => ({
      key,
      name: s.name,
      delivery: s.delivery,
      spent: round2(s.spent),
      trips: s.trips.size,
      perTrip: round2(s.spent / Math.max(1, s.trips.size)),
      share: pct(s.spent, total),
    }))
    // Prices with no store go last.
    .sort((a, b) => (a.key === '' ? 1 : 0) - (b.key === '' ? 1 : 0) || b.spent - a.spent || a.name.localeCompare(b.name));
  const inStore = rows.filter((r) => !r.delivery);
  const delivery = rows.filter((r) => r.delivery);
  const deliveryTotal = round2(delivery.reduce((s, r) => s + r.spent, 0));
  return { inStore, delivery, inStoreTotal: round2(total - deliveryTotal), deliveryTotal, deliveryShare: pct(deliveryTotal, total) };
}

// ---------- Tossed food ----------

export interface TossedSpend {
  section: SectionId;
  /** What it cost (domain/cost tossedCost). */
  cost: number;
  /** Things tossed. */
  count: number;
}

/** What tossed food cost over these months, by section, most first. */
export function tossedBySection(log: LogEvent[], months: MonthKey[]): TossedSpend[] {
  const wanted = new Set(months);
  const out = new Map<SectionId, TossedSpend>();
  for (const e of log) {
    if (e.outcome !== 'tossed') continue;
    const m = monthOfTimestamp(e.loggedAt);
    if (!m || !wanted.has(m)) continue;
    const section = GROUPS[classify(e.name)].section;
    const s = out.get(section) ?? { section, cost: 0, count: 0 };
    s.cost += tossedCost(e);
    s.count += 1;
    out.set(section, s);
  }
  return [...out.values()].map((s) => ({ ...s, cost: round2(s.cost) })).sort((a, b) => b.cost - a.cost || a.section.localeCompare(b.section));
}

// ---------- Which store is cheaper ----------
//
// Like with like only: the same food (matchName) in the same unit, per pound or the same
// pack size (unitOf), any brand, over the period chosen. Each store's price is the middle
// of its prices; a store with a single price is shown, marked as such, but a cheaper store
// is named only when it and the next both have DEAL_MIN_PRICES, so one sale or one misread
// doesn't decide it. Prices with no store, or no size known, aren't compared. Stores match
// as in byStore (plainWords: case and punctuation don't matter). Online orders keep their
// own store name ("Safeway · Instacart"), so delivery is compared as a store of its own.

/** Prices each of the two cheapest stores needs before one is named the cheaper. */
export const DEAL_MIN_PRICES = 2;
/** Cheaper by at least this share to name a cheaper store; closer is "about the same". */
export const DEAL_MIN_SHARE = 0.05;

export interface StorePrice {
  /** plainWords of the store. */
  key: string;
  name: string;
  delivery: boolean;
  /** The middle of its prices: per pound, or per pack of this size. */
  price: number;
  /** Prices behind it. */
  prices: number;
}

export interface ItemDeal {
  /** The food (matchName). */
  food: string;
  /** As last bought. */
  name: string;
  section: SectionId;
  perLb: boolean;
  /** The pack size as printed, for a pack. */
  size?: string;
  /** Cheapest first. */
  stores: StorePrice[];
  /**
   * cheaper: the first store is cheaper than the next by DEAL_MIN_SHARE or more; same:
   * closer than that; few: the first two stores don't both have DEAL_MIN_PRICES yet.
   */
  verdict: 'cheaper' | 'same' | 'few';
  /** The cheapest store's key, when the verdict is cheaper. */
  cheapest?: string;
  /** How much less the cheapest is than the next, 0–100. */
  savePct?: number;
}

export interface StoreWins {
  key: string;
  name: string;
  /** Items it was cheapest for. */
  wins: number;
}

export interface SectionDeals {
  section: SectionId;
  /** Foods bought at more than one store in this section, most-bought first. */
  items: ItemDeal[];
  /** Stores that were cheapest for at least one item, most wins first. */
  winners: StoreWins[];
}

/** Which store is cheaper for the same items, by kind of food, over the report's months. */
export function storeDeals(ix: SpendIndex, period: Period = { kind: 'last', months: 12 }): SectionDeals[] {
  const months = new Set(periodMonths(ix, period));
  const sections = new Map<SectionId, (ItemDeal & { bought: number })[]>();
  const delivery = new Map<string, boolean>();
  for (const b of ix.buckets.values()) for (const [k, st] of b.stores) delivery.set(k, st.delivery);
  for (const [food, list] of ix.units) {
    const byUnit = new Map<string, UnitPrice[]>();
    for (const u of list) {
      if (u.unit === 'none' || !u.store || !months.has(u.day.slice(0, 7))) continue;
      const l = byUnit.get(u.unit);
      if (l) l.push(u);
      else byUnit.set(u.unit, [u]);
    }
    for (const [unit, prices] of byUnit) {
      const byStore = new Map<string, UnitPrice[]>();
      for (const u of prices) {
        const l = byStore.get(u.store);
        if (l) l.push(u);
        else byStore.set(u.store, [u]);
      }
      const stores: StorePrice[] = [...byStore]
        .map(([key, l]) => ({ key, name: l[l.length - 1].storeName, delivery: delivery.get(key) ?? false, price: round2(median(l.map((u) => u.price))), prices: l.length }))
        .sort((a, b) => a.price - b.price || a.name.localeCompare(b.name));
      if (stores.length < 2) continue;
      const last = prices[prices.length - 1];
      const [first, second] = stores;
      const save = second.price > 0 ? (second.price - first.price) / second.price : 0;
      const section = GROUPS[classify(last.name)].section;
      const deal: ItemDeal & { bought: number } = {
        food,
        name: last.name,
        section,
        perLb: unit === 'lb',
        ...(unit === 'lb' || !last.size ? {} : { size: last.size }),
        stores,
        ...(first.prices < DEAL_MIN_PRICES || second.prices < DEAL_MIN_PRICES
          ? { verdict: 'few' as const }
          : save >= DEAL_MIN_SHARE
            ? { verdict: 'cheaper' as const, cheapest: first.key, savePct: Math.round(save * 100) }
            : { verdict: 'same' as const }),
        bought: prices.length,
      };
      const l = sections.get(section);
      if (l) l.push(deal);
      else sections.set(section, [deal]);
    }
  }
  return [...sections]
    .map(([section, items]) => {
      const wins = new Map<string, StoreWins>();
      for (const it of items) {
        if (!it.cheapest) continue;
        const st = it.stores[0];
        const w = wins.get(st.key) ?? { key: st.key, name: st.name, wins: 0 };
        w.wins += 1;
        wins.set(st.key, w);
      }
      return {
        section,
        items: items.sort((a, b) => b.bought - a.bought || a.name.localeCompare(b.name)).map(({ bought: _b, ...it }) => it),
        winners: [...wins.values()].sort((a, b) => b.wins - a.wins || a.name.localeCompare(b.name)),
      };
    })
    .sort((a, b) => b.items.length - a.items.length || a.section.localeCompare(b.section));
}

// ---------- Observations ----------

export type Observation =
  /** A kind of food you spend more on lately: a month's worth over the last 3 past months vs before. */
  | { kind: 'growing'; section: SectionId; recent: number; before: number }
  /** A food you keep buying and tossing. */
  | { kind: 'boughtTossed'; name: string; bought: number; tossed: number; cost: number }
  /** Your latest price for a food is well above what you usually pay for the same pack. */
  | { kind: 'pricier'; name: string; last: number; usual: number; pct: number }
  /** Delivery's share of what you spent. */
  | { kind: 'delivery'; share: number; total: number }
  /** The kind of food most of the money goes to. */
  | { kind: 'topCategory'; section: SectionId; share: number };

/** Months of the "lately" side of a trend. */
const RECENT = 3;
/** A trend worth a mention: this much more a month, and this share more. */
const GROWING_MIN = { dollars: 10, share: 0.25 };
/** A price rise worth a mention. */
const PRICIER_MIN = { dollars: 0.5, share: 0.15, earlier: 2, days: 45 };
/** Tossed this many times over the report's months. */
const TOSSED_MIN = 2;
/** Delivery this share of spending or more. */
const DELIVERY_MIN = 10;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T12:00:00`) - Date.parse(`${from}T12:00:00`)) / 86_400_000);

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** The section spending has grown the most in, lately against before, if any grew by enough. */
function growing(ix: SpendIndex): Observation | undefined {
  const past = pastMonthsWithPrices(ix);
  const recent = past.slice(-RECENT);
  const before = past.slice(0, -RECENT);
  if (recent.length < 2 || before.length < 2) return undefined;
  const avg = (months: MonthKey[]) => {
    const m = sumMaps(bucketsOf(ix, months).map((b) => b.sections));
    for (const [k, v] of m) m.set(k, v / months.length);
    return m;
  };
  const r = avg(recent);
  const b = avg(before);
  let best: Observation | undefined;
  let bestRise = 0;
  for (const [section, now] of r) {
    if (section === 'other') continue;
    const was = b.get(section) ?? 0;
    const rise = now - was;
    if (rise >= GROWING_MIN.dollars && rise >= was * GROWING_MIN.share && rise > bestRise) {
      bestRise = rise;
      best = { kind: 'growing', section, recent: round2(now), before: round2(was) };
    }
  }
  return best;
}

/** The food you've tossed the most money of, among those bought over the report's months and tossed a few times. */
function boughtTossed(ix: SpendIndex, log: LogEvent[]): Observation | undefined {
  const wanted = new Set(ix.months);
  const tossed = new Map<string, { tossed: number; cost: number }>();
  for (const e of log) {
    if (e.outcome !== 'tossed') continue;
    const m = monthOfTimestamp(e.loggedAt);
    if (!m || !wanted.has(m)) continue;
    const k = foodKey(e.name);
    const x = tossed.get(k) ?? { tossed: 0, cost: 0 };
    x.tossed += 1;
    x.cost += tossedCost(e);
    tossed.set(k, x);
  }
  let best: Observation | undefined;
  let bestCost = 0;
  for (const [k, x] of tossed) {
    if (x.tossed < TOSSED_MIN) continue;
    let bought = 0;
    let name = '';
    for (const b of ix.buckets.values()) {
      const f = b.foods.get(k);
      if (f) {
        bought += f.trips.size;
        name = f.name;
      }
    }
    if (!bought || x.cost <= bestCost) continue;
    bestCost = x.cost;
    best = { kind: 'boughtTossed', name, bought, tossed: x.tossed, cost: round2(x.cost) };
  }
  return best;
}

/** The food whose latest price (in the last few weeks) rose the most over what you usually pay for the same pack. */
function pricier(ix: SpendIndex, today: Date): Observation | undefined {
  const day = `${monthKey(today)}-${pad(today.getDate())}`;
  let best: Observation | undefined;
  let bestRise = 0;
  for (const list of ix.units.values()) {
    const last = list[list.length - 1];
    if (last.unit === 'none' || daysBetween(last.day, day) > PRICIER_MIN.days) continue;
    const earlier = list.slice(0, -1).filter((u) => u.unit === last.unit && u.day < last.day);
    if (earlier.length < PRICIER_MIN.earlier) continue;
    const usual = median(earlier.map((u) => u.price));
    const rise = last.price - usual;
    if (rise >= PRICIER_MIN.dollars && rise >= usual * PRICIER_MIN.share && rise > bestRise) {
      bestRise = rise;
      best = { kind: 'pricier', name: last.name, last: round2(last.price), usual: round2(usual), pct: Math.round((rise / usual) * 100) };
    }
  }
  return best;
}

/**
 * A few plain observations from your own prices and log, the most useful first, at most
 * `max`. Nothing is said without enough behind it.
 */
export function observations(ix: SpendIndex, log: LogEvent[], today: Date = new Date(), max = 4): Observation[] {
  const out: Observation[] = [];
  const g = growing(ix);
  if (g) out.push(g);
  const bt = boughtTossed(ix, log);
  if (bt) out.push(bt);
  const p = pricier(ix, today);
  if (p) out.push(p);
  const year: Period = { kind: 'last', months: 12 };
  const stores = byStore(ix, year);
  if (stores.deliveryShare >= DELIVERY_MIN) out.push({ kind: 'delivery', share: stores.deliveryShare, total: stores.deliveryTotal });
  const top = byCategory(ix, year).categories.find((c) => c.section !== 'other');
  if (top && top.share >= 20 && pastMonthsWithPrices(ix).length >= 1) out.push({ kind: 'topCategory', section: top.section, share: top.share });
  return out.slice(0, max);
}

// ---------- Words ----------

/** "🥩 Meat & seafood", in the app's language. */
export function sectionName(id: SectionId): string {
  const s = SECTIONS.find((x) => x.id === id);
  return s ? s.label : id;
}

/** "Poultry", in the app's language. */
export const groupName = (id: GroupId): string => GROUPS[id].label;

/** One observation as a sentence, in the app's language. */
export function observationText(o: Observation): string {
  switch (o.kind) {
    case 'growing':
      return tr('food.spending.report.obsGrowing', { section: sectionName(o.section), recent: formatMoney(o.recent), before: formatMoney(o.before) });
    case 'boughtTossed':
      return tr('food.spending.report.obsBoughtTossed', {
        name: o.name,
        bought: tr('food.spending.report.times', { count: o.bought }),
        count: o.tossed,
        cost: formatMoney(o.cost),
      });
    case 'pricier':
      return tr('food.spending.report.obsPricier', { name: o.name, last: formatMoney(o.last), usual: formatMoney(o.usual), pct: o.pct });
    case 'delivery':
      return tr('food.spending.report.obsDelivery', { share: o.share, total: formatMoney(o.total) });
    case 'topCategory':
      return tr('food.spending.report.obsTopCategory', { section: sectionName(o.section), share: o.share });
  }
}

/**
 * "$42.00 more than your usual month", or undefined with no usual yet. For this month,
 * which isn't over (`partial`), "less than usual" isn't said: early on it nearly always
 * would be. More than usual still means something, and so does about the same.
 */
export function usualText(c: Pick<CategorySpend, 'diff' | 'usual'>, partial = false): string | undefined {
  if (c.diff === undefined || c.usual === undefined) return undefined;
  if (Math.abs(c.diff) < 1 || (c.usual > 0 && Math.abs(c.diff) / c.usual < 0.05)) return tr('food.spending.report.aboutUsual');
  if (c.diff > 0) return tr('food.spending.report.moreThanUsual', { amount: formatMoney(c.diff) });
  return partial ? undefined : tr('food.spending.report.lessThanUsual', { amount: formatMoney(-c.diff) });
}

/** "12.40 CAD": an amount in another currency, which formatMoney ($) doesn't cover. */
export const formatOther = (o: Pick<OtherCurrency, 'spent' | 'currency'>) => `${o.spent.toFixed(2)} ${o.currency}`;
