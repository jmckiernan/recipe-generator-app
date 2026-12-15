// What a balanced bank looks like, and bookkeeping for building the plan in rounds.
// Targets are shares of the total, so the same plan shape works for 300 or 3,000.

import { MEALS, PROTEINS, type Brief, type Meal, type PlannedDish, type Protein } from './schema';

export type TimeBucket = '15' | '30' | '45' | '60+';
export const TIME_BUCKETS: TimeBucket[] = ['15', '30', '45', '60+'];

export interface Targets {
  meal: Record<Meal, number>;
  protein: Record<Protein, number>;
  time: Record<TimeBucket, number>;
}

/**
 * Shares of the bank. Weeknight dinners dominate because that's what people ask for most;
 * desserts and baking get a real share (cookies, cakes, pies, breads, puddings, frozen treats),
 * with their own "sweet" protein family so they don't crowd out egg, dairy or vegetable dishes.
 * Every dessert is "sweet", so the two shares must match or the protein cap stops desserts short.
 */
export const SHARES: Targets = {
  // Snacks are only planned by hand, for simple dishes (recipe-bank-simple).
  meal: { dinner: 0.5, lunch: 0.22, breakfast: 0.14, side: 0.04, snack: 0, dessert: 0.1 },
  protein: {
    chicken: 0.18,
    beef: 0.09,
    pork: 0.07,
    turkey: 0.05,
    seafood: 0.12,
    egg: 0.08,
    tofu: 0.05,
    legume: 0.11,
    dairy: 0.07,
    vegetable: 0.08,
    sweet: 0.1,
  },
  // By total minutes: 15 or less, 16-30, 31-45, more than 45.
  time: { '15': 0.2, '30': 0.5, '45': 0.2, '60+': 0.1 },
};

/** Turn shares into whole-number counts that add up to exactly `total` (largest remainder). */
export function apportion<K extends string>(shares: Record<K, number>, total: number): Record<K, number> {
  const keys = Object.keys(shares) as K[];
  const sum = keys.reduce((s, k) => s + shares[k], 0);
  const raw = keys.map((k) => ({ k, v: (shares[k] / sum) * total }));
  const out = Object.fromEntries(raw.map(({ k, v }) => [k, Math.floor(v)])) as Record<K, number>;
  let left = total - keys.reduce((s, k) => s + out[k], 0);
  for (const { k } of raw.slice().sort((a, b) => (b.v % 1) - (a.v % 1))) {
    if (left <= 0) break;
    out[k] += 1;
    left -= 1;
  }
  return out;
}

/**
 * Desserts don't count toward the time balance: it's about weeknight cooking speed, and
 * a cake that bakes for an hour shouldn't take a slot from a quick dinner (or be turned
 * away because the long slots are full).
 */
const timed = (b: Pick<Brief, 'meal'>) => b.meal !== 'dessert';

export function targetsFor(total: number, shares: Targets = SHARES): Targets {
  const meal = apportion(shares.meal, total);
  return {
    meal,
    protein: apportion(shares.protein, total),
    time: apportion(shares.time, total - meal.dessert),
  };
}

export function timeBucket(minutes: number): TimeBucket {
  if (minutes <= 15) return '15';
  if (minutes <= 30) return '30';
  if (minutes <= 45) return '45';
  return '60+';
}

export function countPlan(briefs: Pick<Brief, 'meal' | 'protein' | 'minutes'>[]): Targets {
  const zero = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  const c: Targets = { meal: zero(MEALS), protein: zero(PROTEINS), time: zero(TIME_BUCKETS) };
  for (const b of briefs) {
    c.meal[b.meal] += 1;
    c.protein[b.protein] += 1;
    if (timed(b)) c.time[timeBucket(b.minutes)] += 1;
  }
  return c;
}

/** What's still needed to reach the targets (never below zero). */
export function remaining(targets: Targets, have: Targets): Targets {
  const sub = <K extends string>(t: Record<K, number>, h: Record<K, number>) =>
    Object.fromEntries((Object.keys(t) as K[]).map((k) => [k, Math.max(0, t[k] - h[k])])) as Record<K, number>;
  return { meal: sub(targets.meal, have.meal), protein: sub(targets.protein, have.protein), time: sub(targets.time, have.time) };
}

/** "dinner 40, lunch 12" for the prompt; skips anything already met. */
export function describeCounts(c: Targets): string {
  const line = <K extends string>(r: Record<K, number>, label: (k: K) => string) =>
    (Object.keys(r) as K[])
      .filter((k) => r[k] > 0)
      .map((k) => `${label(k)} ${r[k]}`)
      .join(', ') || 'none';
  const timeLabel = (k: TimeBucket) => (k === '60+' ? 'over 45 min' : k === '15' ? '15 min or less' : `${Number(k) - 14}-${k} min`);
  return [
    `Meals: ${line(c.meal, (k) => k)}`,
    `Main protein: ${line(c.protein, (k) => k)}`,
    `Total time (not counting desserts, which take as long as they take): ${line(c.time, timeLabel)}`,
  ].join('\n');
}

/** "Sheet-Pan Chicken Fajitas!" → "sheet-pan-chicken-fajitas" (fits the bank's id rule with room for "-high-protein"). */
export function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/g, '') || 'recipe'
  );
}

/** Loose title key so "Chicken Tikka Masala" and "Easy chicken tikka masala" count as the same dish. */
export function titleKey(title: string): string {
  const filler = new Set(['easy', 'quick', 'simple', 'best', 'classic', 'homemade', 'the', 'a', 'and', 'with', 'style', 'weeknight']);
  return slugify(title)
    .split('-')
    .filter((w) => w && !filler.has(w))
    .map((w) => w.replace(/(ies)$/, 'y').replace(/s$/, ''))
    .sort()
    .join('-');
}

/**
 * Add a round of planned dishes to the plan: give each an id, drop repeats of
 * existing dishes (by loose title), and stop adding a category once it's full,
 * so one eager round can't eat the whole plan.
 */
export function addRound(
  plan: Brief[],
  dishes: PlannedDish[],
  targets: Targets,
  avoidTitles: string[] = [],
): { plan: Brief[]; added: number; skipped: { title: string; why: string }[] } {
  const out = plan.slice();
  const keys = new Set([...plan.map((b) => titleKey(b.title)), ...avoidTitles.map(titleKey)]);
  const slugs = new Set(plan.map((b) => b.slug));
  const total = Object.values(targets.meal).reduce((s, n) => s + n, 0);
  const skipped: { title: string; why: string }[] = [];
  let added = 0;
  for (const d of dishes) {
    if (out.length >= total) {
      skipped.push({ title: d.title, why: 'plan is full' });
      continue;
    }
    if (!d.title.trim() || !Number.isFinite(d.minutes) || d.minutes <= 0) {
      skipped.push({ title: d.title, why: 'missing title or time' });
      continue;
    }
    const key = titleKey(d.title);
    if (keys.has(key)) {
      skipped.push({ title: d.title, why: 'repeat of a planned or existing dish' });
      continue;
    }
    const have = countPlan(out);
    // A little slack (10%) per category so the last rounds can still fill the plan.
    const room = <K extends string>(t: Record<K, number>, h: Record<K, number>, k: K) => h[k] < Math.ceil(t[k] * 1.1);
    if (
      !room(targets.meal, have.meal, d.meal) ||
      !room(targets.protein, have.protein, d.protein) ||
      (timed(d) && !room(targets.time, have.time, timeBucket(d.minutes)))
    ) {
      skipped.push({ title: d.title, why: 'its category is already full' });
      continue;
    }
    let slug = slugify(d.title);
    for (let n = 2; slugs.has(slug); n += 1) slug = `${slugify(d.title).slice(0, 56)}-${n}`;
    slugs.add(slug);
    keys.add(key);
    out.push({ ...d, cuisine: d.cuisine.trim().toLowerCase(), slug });
    added += 1;
  }
  return { plan: out, added, skipped };
}
