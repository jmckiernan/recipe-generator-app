// The food report: what gets used, what gets tossed, and what to do about it.
// Pure functions over the used/tossed log, the cook log, and ratings.

import { coreName } from './normalize';
import { daysUntil } from './shelfLife';
import { classify, GROUPS, type SectionId } from './taxonomy';
import type { Location, QtyLevel } from './types';
import { t as tr } from '../i18n';

/** Why food was tossed, when someone said so (an optional tap after Tossed on My food). */
export type TossReason = 'went-bad' | 'forgot' | 'disliked' | 'too-much';
export const TOSS_REASONS: TossReason[] = ['went-bad', 'forgot', 'disliked', 'too-much'];
const REASON_KEY: Record<TossReason, 'wentBad' | 'forgot' | 'disliked' | 'tooMuch'> = {
  'went-bad': 'wentBad',
  forgot: 'forgot',
  disliked: 'disliked',
  'too-much': 'tooMuch',
};
/** "Went bad", "Forgot about it": in the app's language. */
export const reasonLabel = (r: TossReason): string => tr(`food.reasons.${REASON_KEY[r]}` as const);

export interface LogEvent {
  name: string;
  outcome: 'used' | 'tossed';
  loggedAt: string; // ISO timestamp
  // The item as it was when it was finished or tossed. Entries logged before the
  // app saved these have none of them.
  location?: Location;
  opened?: boolean;
  /** Its date at the time (printed or estimated), YYYY-MM-DD. */
  expiresAt?: string;
  count?: number;
  qtyLevel?: QtyLevel;
  reason?: TossReason;
  /** The receipt line the item came off (domain/prices): tossed food then costs what was paid. */
  priceId?: string;
}

export interface CookEvent {
  recipeId: string;
  title: string;
  cookedAt: string;
  /** The one serving logged with "I made this"; 0 or missing when the recipe had no numbers. */
  kcal?: number;
  protein?: number;
}

export interface FoodTally {
  name: string;
  used: number;
  tossed: number;
  lastTossed?: string;
  /** Tossed before its date (went bad early) vs. on or after it (sat too long). */
  beforeDate: number;
  pastDate: number;
  reasons: Partial<Record<TossReason, number>>;
}

export type TipKind = 'buy-less' | 'use-sooner' | 'keep-stocked' | 'cook-again';

export interface Tip {
  kind: TipKind;
  /** Food name or recipe title the tip is about. */
  subject: string;
  title: string;
  detail: string;
  recipeId?: string;
}

/** Used and tossed counts for a stretch of time. */
export interface Period {
  used: number;
  tossed: number;
  /** Share of finished food that was tossed, 0-100. Undefined with nothing finished. */
  wastePercent?: number;
}

/** Share of tossed food in one section of My food ("Vegetables"). */
export interface SectionWaste {
  section: SectionId;
  tossed: number;
  percent: number;
}

/** What the log says about why food got tossed. */
export interface TossWhy {
  /** Tossed entries that saved these details (entries from before the app did have none). */
  known: number;
  /** Tossed on or after its date (sat too long), and before it (went bad early). */
  pastDate: number;
  beforeDate: number;
  places: Partial<Record<Location, number>>;
  /** Entries that said opened or sealed, and how many of them were open. */
  openKnown: number;
  opened: number;
  /** Tossed with all of it left (the last one full) vs. part of it used. */
  whole: number;
  partUsed: number;
  reasons: Partial<Record<TossReason, number>>;
  /** Most of it sat past its date, or most went bad before it; set once a few have dates. */
  main?: 'past-date' | 'before-date';
}

export interface CookingStats {
  month: number;
  lastMonth: number;
  allTime: number;
  /** Recipes made at least twice, most first (up to 3). */
  top: { recipeId: string; title: string; count: number }[];
  /** Per meal this month, over meals logged with nutrition. */
  avg?: { kcal: number; protein: number; meals: number };
}

export interface Report {
  used: number;
  tossed: number;
  /** Share of finished food that was tossed, 0-100. Undefined with no history. */
  wastePercent?: number;
  /** This calendar month and the one before, local time (the same months as Money saved). */
  month: Period;
  lastMonth: Period;
  /** Waste share last month → this month, once both months have a few finished items. */
  trend?: { from: number; to: number };
  foods: FoodTally[];
  bySection: SectionWaste[];
  why: TossWhy;
  cooking: CookingStats;
  tips: Tip[];
}

const DAY = 86_400_000;
/** Finished items a month needs before its waste share is worth comparing. */
export const TREND_MIN = 3;

/** Group "chicken thighs" and "chicken thigh" together. */
const key = (name: string) => coreName(name) || name.toLowerCase();

/** Calendar months from a time to today, local time: 0 = this month, 1 = last month. */
export function monthsAgo(iso: string, today: Date = new Date()): number {
  const d = new Date(iso);
  return (today.getFullYear() - d.getFullYear()) * 12 + today.getMonth() - d.getMonth();
}

/** Tossed before its date (true), on or after it (false), or unknown. */
function beforeItsDate(e: LogEvent): boolean | undefined {
  if (!e.expiresAt || !/^\d{4}-\d{2}-\d{2}$/.test(e.expiresAt)) return undefined;
  return daysUntil(e.expiresAt, new Date(e.loggedAt)) > 0;
}

export function tallyFoods(log: LogEvent[]): FoodTally[] {
  const map = new Map<string, FoodTally>();
  for (const e of log) {
    const k = key(e.name);
    const t = map.get(k) ?? { name: e.name, used: 0, tossed: 0, beforeDate: 0, pastDate: 0, reasons: {} };
    if (e.outcome === 'used') t.used += 1;
    else {
      t.tossed += 1;
      if (!t.lastTossed || e.loggedAt > t.lastTossed) t.lastTossed = e.loggedAt;
      const early = beforeItsDate(e);
      if (early === true) t.beforeDate += 1;
      else if (early === false) t.pastDate += 1;
      if (e.reason) t.reasons[e.reason] = (t.reasons[e.reason] ?? 0) + 1;
    }
    map.set(k, t);
  }
  return [...map.values()].sort((a, b) => b.tossed - a.tossed || b.used - a.used || a.name.localeCompare(b.name));
}

function period(log: LogEvent[]): Period {
  const used = log.filter((e) => e.outcome === 'used').length;
  const tossed = log.length - used;
  return { used, tossed, wastePercent: log.length ? Math.round((tossed / log.length) * 100) : undefined };
}

/** Which sections of My food the tossed food came from, biggest share first. */
export function wasteBySection(log: LogEvent[]): SectionWaste[] {
  const tossed = log.filter((e) => e.outcome === 'tossed');
  const counts = new Map<SectionId, number>();
  for (const e of tossed) {
    const s = GROUPS[classify(e.name)].section;
    counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts]
    .map(([section, n]) => ({ section, tossed: n, percent: Math.round((n / tossed.length) * 100) }))
    .sort((a, b) => b.tossed - a.tossed || a.section.localeCompare(b.section));
}

export function tossWhy(log: LogEvent[]): TossWhy {
  const why: TossWhy = { known: 0, pastDate: 0, beforeDate: 0, places: {}, openKnown: 0, opened: 0, whole: 0, partUsed: 0, reasons: {} };
  for (const e of log) {
    if (e.outcome !== 'tossed') continue;
    if (e.location || e.expiresAt || e.qtyLevel || e.opened !== undefined || e.reason) why.known += 1;
    const early = beforeItsDate(e);
    if (early === true) why.beforeDate += 1;
    else if (early === false) why.pastDate += 1;
    if (e.location) why.places[e.location] = (why.places[e.location] ?? 0) + 1;
    if (e.opened !== undefined) {
      why.openKnown += 1;
      if (e.opened) why.opened += 1;
    }
    if (e.qtyLevel === 'full') why.whole += 1;
    else if (e.qtyLevel) why.partUsed += 1;
    if (e.reason) why.reasons[e.reason] = (why.reasons[e.reason] ?? 0) + 1;
  }
  const dated = why.pastDate + why.beforeDate;
  if (dated >= TREND_MIN) {
    if (why.pastDate * 2 > dated) why.main = 'past-date';
    else if (why.beforeDate * 2 > dated) why.main = 'before-date';
  }
  return why;
}

export function cookingStats(cooks: CookEvent[], today: Date = new Date()): CookingStats {
  const thisMonth = cooks.filter((c) => monthsAgo(c.cookedAt, today) === 0);
  const byRecipe = new Map<string, { recipeId: string; title: string; count: number; last: string }>();
  for (const c of cooks) {
    const r = byRecipe.get(c.recipeId) ?? { recipeId: c.recipeId, title: c.title, count: 0, last: '' };
    r.count += 1;
    if (c.cookedAt > r.last) {
      r.last = c.cookedAt;
      r.title = c.title;
    }
    byRecipe.set(c.recipeId, r);
  }
  const top = [...byRecipe.values()]
    .filter((r) => r.count >= 2)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, 3)
    .map(({ recipeId, title, count }) => ({ recipeId, title, count }));
  const withNumbers = thisMonth.filter((c) => (c.kcal ?? 0) > 0);
  const avg = withNumbers.length
    ? {
        kcal: Math.round(withNumbers.reduce((s, c) => s + (c.kcal ?? 0), 0) / withNumbers.length),
        protein: Math.round(withNumbers.reduce((s, c) => s + (c.protein ?? 0), 0) / withNumbers.length),
        meals: withNumbers.length,
      }
    : undefined;
  return {
    month: thisMonth.length,
    lastMonth: cooks.filter((c) => monthsAgo(c.cookedAt, today) === 1).length,
    allTime: cooks.length,
    top,
    avg,
  };
}

const times = (n: number) =>
  n === 1 ? tr('tonight.insights.once') : n === 2 ? tr('tonight.insights.twice') : tr('tonight.insights.times', { count: n });

/** A second sentence for a food's tip from what its log says: a reason given, or when it went. */
function whyHint(f: FoodTally): string {
  const said = (r: TossReason) => (f.reasons[r] ?? 0) > 0 && (f.reasons[r] ?? 0) * 2 >= f.tossed;
  const hint = said('too-much')
    ? tr('tonight.insights.whyTooMuch')
    : said('disliked')
      ? tr('tonight.insights.whyDisliked')
      : said('forgot') || f.pastDate > f.beforeDate
        ? tr('tonight.insights.whyPastDate')
        : f.beforeDate > f.pastDate
          ? tr('tonight.insights.whyBeforeDate')
          : '';
  return hint ? ` ${hint}` : '';
}

export function buildReport(args: {
  log: LogEvent[];
  cooks: CookEvent[];
  ratings: { recipeId: string; stars: number }[];
  /** Recipe titles by id, for rated recipes that haven't been cooked here. */
  titles: Map<string, string>;
  today?: Date;
}): Report {
  const today = args.today ?? new Date();
  const all = period(args.log);
  const month = period(args.log.filter((e) => monthsAgo(e.loggedAt, today) === 0));
  const lastMonth = period(args.log.filter((e) => monthsAgo(e.loggedAt, today) === 1));
  const trend =
    month.used + month.tossed >= TREND_MIN && lastMonth.used + lastMonth.tossed >= TREND_MIN
      ? { from: lastMonth.wastePercent!, to: month.wastePercent! }
      : undefined;
  const foods = tallyFoods(args.log);
  const tips: Tip[] = [];

  for (const f of foods) {
    if (f.tossed >= 2 && f.tossed > f.used) {
      tips.push({
        kind: 'buy-less',
        subject: f.name,
        title: tr('tonight.insights.buyLessTitle', { name: f.name }),
        detail:
          (f.used
            ? tr('tonight.insights.buyLessUsed', { tossed: times(f.tossed), used: times(f.used) })
            : tr('tonight.insights.buyLessNever', { tossed: times(f.tossed) })) + whyHint(f),
      });
    } else if (f.tossed >= 2) {
      tips.push({
        kind: 'use-sooner',
        subject: f.name,
        title: tr('tonight.insights.useSoonerTitle', { name: f.name }),
        detail: tr('tonight.insights.useSoonerDetail', { used: times(f.used), tossed: times(f.tossed) }) + whyHint(f),
      });
    } else if (f.used >= 3 && f.tossed === 0) {
      tips.push({
        kind: 'keep-stocked',
        subject: f.name,
        title: tr('tonight.insights.keepStockedTitle', { name: f.name }),
        detail: tr('tonight.insights.keepStockedDetail', { used: times(f.used) }),
      });
    }
  }

  // Loved recipes not made in a while.
  const lastCooked = new Map<string, string>();
  for (const c of args.cooks) {
    const prev = lastCooked.get(c.recipeId);
    if (!prev || c.cookedAt > prev) lastCooked.set(c.recipeId, c.cookedAt);
  }
  const twoWeeksAgo = new Date(today.getTime() - 14 * DAY).toISOString();
  const loved = args.ratings
    .filter((r) => r.stars >= 4)
    .sort((a, b) => b.stars - a.stars)
    .filter((r) => (lastCooked.get(r.recipeId) ?? '') < twoWeeksAgo);
  for (const r of loved.slice(0, 3)) {
    const title = args.titles.get(r.recipeId) ?? args.cooks.find((c) => c.recipeId === r.recipeId)?.title;
    if (!title) continue;
    const last = lastCooked.get(r.recipeId);
    tips.push({
      kind: 'cook-again',
      subject: title,
      recipeId: r.recipeId,
      title: tr('tonight.insights.cookAgainTitle', { title }),
      detail: last
        ? tr('tonight.insights.cookAgainDetail', { stars: r.stars, days: Math.round((today.getTime() - Date.parse(last)) / DAY) })
        : tr('tonight.insights.cookAgainDetailNoLast', { stars: r.stars }),
    });
  }

  const order: Record<TipKind, number> = { 'buy-less': 0, 'use-sooner': 1, 'cook-again': 2, 'keep-stocked': 3 };
  tips.sort((a, b) => order[a.kind] - order[b.kind]);

  return {
    used: all.used,
    tossed: all.tossed,
    wastePercent: all.wastePercent,
    month,
    lastMonth,
    trend,
    foods,
    bySection: wasteBySection(args.log),
    why: tossWhy(args.log),
    cooking: cookingStats(args.cooks, today),
    tips,
  };
}
