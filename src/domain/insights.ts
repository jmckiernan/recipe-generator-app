// The food report: what gets used, what gets tossed, and what to do about it.
// Pure functions over the used/tossed log, the cook log, and ratings.

import { coreName } from './normalize';
import { t as tr } from '../i18n';

export interface LogEvent {
  name: string;
  outcome: 'used' | 'tossed';
  loggedAt: string; // ISO timestamp
}

export interface CookEvent {
  recipeId: string;
  title: string;
  cookedAt: string;
}

export interface FoodTally {
  name: string;
  used: number;
  tossed: number;
  lastTossed?: string;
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

export interface Report {
  used: number;
  tossed: number;
  /** Share of finished food that was tossed, 0-100. Undefined with no history. */
  wastePercent?: number;
  last30: { used: number; tossed: number };
  foods: FoodTally[];
  tips: Tip[];
}

const DAY = 86_400_000;

/** Group "chicken thighs" and "chicken thigh" together. */
const key = (name: string) => coreName(name) || name.toLowerCase();

export function tallyFoods(log: LogEvent[]): FoodTally[] {
  const map = new Map<string, FoodTally>();
  for (const e of log) {
    const k = key(e.name);
    const t = map.get(k) ?? { name: e.name, used: 0, tossed: 0 };
    if (e.outcome === 'used') t.used += 1;
    else {
      t.tossed += 1;
      if (!t.lastTossed || e.loggedAt > t.lastTossed) t.lastTossed = e.loggedAt;
    }
    map.set(k, t);
  }
  return [...map.values()].sort((a, b) => b.tossed - a.tossed || b.used - a.used || a.name.localeCompare(b.name));
}

const times = (n: number) =>
  n === 1 ? tr('tonight.insights.once') : n === 2 ? tr('tonight.insights.twice') : tr('tonight.insights.times', { count: n });

export function buildReport(args: {
  log: LogEvent[];
  cooks: CookEvent[];
  ratings: { recipeId: string; stars: number }[];
  /** Recipe titles by id, for rated recipes that haven't been cooked here. */
  titles: Map<string, string>;
  today?: Date;
}): Report {
  const today = args.today ?? new Date();
  const since = new Date(today.getTime() - 30 * DAY).toISOString();
  const used = args.log.filter((e) => e.outcome === 'used').length;
  const tossed = args.log.length - used;
  const recent = args.log.filter((e) => e.loggedAt >= since);
  const foods = tallyFoods(args.log);
  const tips: Tip[] = [];

  for (const f of foods) {
    if (f.tossed >= 2 && f.tossed > f.used) {
      tips.push({
        kind: 'buy-less',
        subject: f.name,
        title: tr('tonight.insights.buyLessTitle', { name: f.name }),
        detail: f.used
          ? tr('tonight.insights.buyLessUsed', { tossed: times(f.tossed), used: times(f.used) })
          : tr('tonight.insights.buyLessNever', { tossed: times(f.tossed) }),
      });
    } else if (f.tossed >= 2) {
      tips.push({
        kind: 'use-sooner',
        subject: f.name,
        title: tr('tonight.insights.useSoonerTitle', { name: f.name }),
        detail: tr('tonight.insights.useSoonerDetail', { used: times(f.used), tossed: times(f.tossed) }),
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
    used,
    tossed,
    wastePercent: args.log.length ? Math.round((tossed / args.log.length) * 100) : undefined,
    last30: { used: recent.filter((e) => e.outcome === 'used').length, tossed: recent.filter((e) => e.outcome === 'tossed').length },
    foods,
    tips,
  };
}
