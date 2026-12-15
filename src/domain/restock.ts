// Staple restock predictions (feature 18): learn how often the household goes
// through each food ("milk about every 6 days") from the history on this device,
// and suggest it for the shopping list shortly before it runs out.
//
// Pure functions only; the device's purchase and use history is read in
// src/db/restock.ts. Nothing here touches the network.

import type { InventoryItem, Profile, ShoppingItem } from './types';
import { coreName, ingredientMatches } from './normalize';
import { onList } from './shopping';
import { findItemFor } from './inventory';
import { isAllergen } from './taste';
import { toISODate } from './shelfLife';
import { classify, GROUPS } from './taxonomy';
import { t } from '../i18n';

/** Fewest dates (purchases, or times it was used up) before we guess an interval. */
export const MIN_POINTS = 3;
/** A gap this many times longer or shorter than the typical gap is an outlier (a trip away, a double shop). */
const OUTLIER_FACTOR = 2.5;

export type Confidence = 'low' | 'medium' | 'high';

export interface IntervalEstimate {
  /** Typical days between purchases (median of the gaps, outliers left out). */
  days: number;
  confidence: Confidence;
  /** Distinct dates the estimate is based on. */
  points: number;
  /** Gaps left out as outliers. */
  outliers: number;
  /** The most recent date, YYYY-MM-DD. */
  last: string;
}

/** Local calendar day of a "YYYY-MM-DD" date or an ISO timestamp. */
export function toDay(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : toISODate(d);
}

/** Whole days from day a to day b (both YYYY-MM-DD). */
export function dayDiff(a: string, b: string): number {
  return Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86_400_000);
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * How often something is bought, from the dates it was bought.
 * Several purchases on one day count once. Needs MIN_POINTS distinct days;
 * gaps far from the median (a holiday, stocking up) are ignored. Returns
 * undefined when there's too little data to say.
 */
export function estimateInterval(dates: string[]): IntervalEstimate | undefined {
  const days = [...new Set(dates.map(toDay).filter(Boolean))].sort();
  if (days.length < MIN_POINTS) return undefined;
  const gaps = days.slice(1).map((d, i) => dayDiff(days[i], d)).filter((g) => g > 0);
  if (gaps.length < MIN_POINTS - 1) return undefined;
  const m0 = median(gaps);
  const kept = gaps.filter((g) => g <= m0 * OUTLIER_FACTOR && g >= m0 / OUTLIER_FACTOR);
  if (kept.length < MIN_POINTS - 1) return undefined;
  const m = median(kept);
  // Spread: median distance from the median, as a share of it.
  const spread = median(kept.map((g) => Math.abs(g - m))) / m;
  const confidence: Confidence =
    kept.length >= 5 && spread <= 0.25 ? 'high' : kept.length >= 3 && spread <= 0.5 ? 'medium' : 'low';
  return {
    days: Math.max(1, Math.round(m)),
    confidence,
    points: days.length,
    outliers: gaps.length - kept.length,
    last: days[days.length - 1],
  };
}

/** One food's history on this device, grouped by its core name ("2% milk" and "milk" are one food). */
export interface FoodHistory {
  key: string;
  /** Name to show (the most recently used spelling). */
  name: string;
  /** Days it was bought (added to My Food). */
  bought: string[];
  /** Days it was used up. */
  usedUp: string[];
}

/** Group raw purchase and use events by food. */
export function groupHistory(
  purchases: { name: string; day: string }[],
  used: { name: string; at: string }[],
): FoodHistory[] {
  const map = new Map<string, FoodHistory & { latest: string }>();
  const get = (name: string, day: string) => {
    const key = coreName(name);
    let h = map.get(key);
    if (!h) map.set(key, (h = { key, name: name.trim().toLowerCase(), bought: [], usedUp: [], latest: '' }));
    if (day >= h.latest) {
      h.latest = day;
      h.name = name.trim().toLowerCase();
    }
    return h;
  };
  for (const p of purchases) {
    const day = toDay(p.day);
    if (day && p.name.trim()) get(p.name, day).bought.push(day);
  }
  for (const u of used) {
    const day = toDay(u.at);
    if (day && u.name.trim()) get(u.name, day).usedUp.push(day);
  }
  return [...map.values()].map(({ latest: _l, ...h }) => h);
}

/** Your choices about restock suggestions. Kept on this device only. */
export interface RestockPrefs {
  /** Put due items on the list without asking. Off unless you turn it on. */
  autoAdd: boolean;
  /** Food key → the last purchase day when you dismissed it. It comes back after the next purchase. */
  dismissed: Record<string, string>;
  /** Food keys never to suggest. */
  never: string[];
  /** Food key → the last purchase day it was added automatically, so removing it from the list sticks. */
  autoAdded: Record<string, string>;
}

export const DEFAULT_RESTOCK_PREFS: RestockPrefs = { autoAdd: false, dismissed: {}, never: [], autoAdded: {} };

export function normalizePrefs(raw: Partial<RestockPrefs> | null | undefined): RestockPrefs {
  return {
    autoAdd: raw?.autoAdd === true,
    dismissed: raw?.dismissed && typeof raw.dismissed === 'object' ? raw.dismissed : {},
    never: Array.isArray(raw?.never) ? raw.never : [],
    autoAdded: raw?.autoAdded && typeof raw.autoAdded === 'object' ? raw.autoAdded : {},
  };
}

export interface RestockSuggestion {
  key: string;
  name: string;
  /** What the estimate is based on. */
  basis: 'bought' | 'used';
  intervalDays: number;
  daysSince: number;
  /** Days until it's due (0 or less: due now). */
  dueIn: number;
  confidence: Confidence;
  points: number;
  /** The date the estimate counts from, YYYY-MM-DD. Dismissals last until this changes. */
  last: string;
  staple: boolean;
  /** "You usually buy it every 6 days; last bought 5 days ago". */
  reason: string;
}

const daysText = (n: number) => t('common.days', { count: n });
const agoText = (n: number) =>
  n <= 0 ? t('food.restock.today') : n === 1 ? t('food.restock.yesterday') : t('food.restock.daysAgo', { count: n });

/** True if My Food has plenty of it (not nearly finished, not expired). */
export function inGoodSupply(inventory: InventoryItem[], name: string, today: Date): boolean {
  const item = findItemFor(inventory, name, today);
  return !!item && item.qtyLevel !== 'little';
}

/**
 * Foods that are due to run out soon, soonest first. Leaves out anything on
 * the list, in good supply in My Food, dismissed (until it's bought again),
 * marked "never", an allergen, a leftover, or alcohol (the app never nudges anyone
 * to buy more of it). Something not bought for more
 * than three of its usual intervals is treated as no longer bought.
 */
export function restockSuggestions(args: {
  history: FoodHistory[];
  inventory: InventoryItem[];
  list: ShoppingItem[];
  profile: Pick<Profile, 'allergies' | 'staples'>;
  prefs: RestockPrefs;
  today?: Date;
}): RestockSuggestion[] {
  const { history, inventory, list, profile, prefs } = args;
  const today = args.today ?? new Date();
  const todayDay = toISODate(today);
  const never = new Set(prefs.never);
  const staples = new Set(profile.staples.map(coreName));
  const out: RestockSuggestion[] = [];

  for (const h of history) {
    if (never.has(h.key) || h.name.startsWith('leftover') || GROUPS[classify(h.name)].section === 'bar') continue;
    const fromBought = estimateInterval(h.bought);
    const fromUsed = fromBought ? undefined : estimateInterval(h.usedUp);
    const est = fromBought ?? fromUsed;
    if (!est) continue;
    const basis: RestockSuggestion['basis'] = fromBought ? 'bought' : 'used';
    // Count from the latest thing we know: a purchase or use after the estimate's last date still counts.
    const daysSince = dayDiff(est.last, todayDay);
    if (daysSince < 0) continue;
    if (daysSince > est.days * 3) continue; // probably stopped buying it
    const lead = Math.max(1, Math.round(est.days * 0.2));
    const dueIn = est.days - daysSince;
    if (dueIn > lead) continue;
    if (prefs.dismissed[h.key] && prefs.dismissed[h.key] >= est.last) continue;
    if (onList(list, h.name)) continue;
    if (inGoodSupply(inventory, h.name, today)) continue;
    if (isAllergen(h.name, profile.allergies)) continue;
    const reason =
      basis === 'bought'
        ? t('food.restock.reasonBought', { interval: daysText(est.days), ago: agoText(daysSince) })
        : t('food.restock.reasonUsed', { interval: daysText(est.days), ago: agoText(daysSince) });
    out.push({
      key: h.key,
      name: h.name,
      basis,
      intervalDays: est.days,
      daysSince,
      dueIn,
      confidence: est.confidence,
      points: est.points,
      last: est.last,
      staple: staples.has(h.key),
      reason,
    });
  }
  return out.sort((a, b) => a.dueIn - b.dueIn || b.points - a.points);
}

/**
 * Which suggestions to add to the list automatically: none unless auto-add is
 * on, and each only once per purchase cycle (so removing it from the list sticks).
 */
export function autoAddPlan(suggestions: RestockSuggestion[], prefs: RestockPrefs): RestockSuggestion[] {
  if (!prefs.autoAdd) return [];
  return suggestions.filter((s) => !(prefs.autoAdded[s.key] && prefs.autoAdded[s.key] >= s.last));
}

export const dismiss = (prefs: RestockPrefs, s: Pick<RestockSuggestion, 'key' | 'last'>): RestockPrefs => ({
  ...prefs,
  dismissed: { ...prefs.dismissed, [s.key]: s.last },
});

export const neverSuggest = (prefs: RestockPrefs, key: string): RestockPrefs => ({
  ...prefs,
  never: prefs.never.includes(key) ? prefs.never : [...prefs.never, key],
});

export const allowAgain = (prefs: RestockPrefs, key: string): RestockPrefs => ({
  ...prefs,
  never: prefs.never.filter((k) => k !== key),
});

export const markAutoAdded = (prefs: RestockPrefs, added: Pick<RestockSuggestion, 'key' | 'last'>[]): RestockPrefs => ({
  ...prefs,
  autoAdded: { ...prefs.autoAdded, ...Object.fromEntries(added.map((s) => [s.key, s.last])) },
});

export const confidenceLabel = (c: Confidence) => t(`food.restock.confidence.${c}` as const);

/** Filter for other suggestion lists: leaves out foods already shown as running low. */
export const withoutRestock =
  (names: string[]) =>
  (s: { name: string }): boolean =>
    !names.some((n) => ingredientMatches(n, s.name) || ingredientMatches(s.name, n));
