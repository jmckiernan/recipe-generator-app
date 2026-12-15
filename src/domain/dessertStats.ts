// The owner dashboard's Desserts card: do desserts pull their weight? It compares the
// share of cooking that is desserts and bakes with their share of the recipe bank
// (docs/desserts-and-baking.md, Phase 2 item 10: hold the bank near 10% desserts until
// they earn more). Counts come from feature_use (supabase/migrations/0018_feature_use.sql).
// Pure: numbers in, numbers out; the card says them in words.

export interface FeatureCount {
  people: number;
  uses: number;
}

/** "Pulling" needs this many cooks in the window: fewer is too early to tell. */
export const MIN_COOKS = 30;

export type DessertVerdict = 'no-data' | 'too-early' | 'pulling' | 'not-yet';

export interface DessertSummary {
  active: number;
  /** Share (0–1) of active people who did it; undefined with nobody active. */
  mealShare?: number;
  /** Of the people who saw "Sweet ways to use it up", the share who opened a recipe from it. */
  sweetTapShare?: number;
  cooks: number;
  dessertCooks: number;
  /** Desserts and bakes as a share of everything cooked. */
  cookShare?: number;
  /** Desserts and bakes as a share of published recipes. */
  bankShare?: number;
  verdict: DessertVerdict;
}

const share = (part: number, whole: number) => (whole > 0 ? part / whole : undefined);

export function dessertSummary(
  features: Record<string, FeatureCount> | undefined,
  bank: { published: number; desserts: number } | undefined,
): DessertSummary {
  const f = (name: string): FeatureCount => features?.[name] ?? { people: 0, uses: 0 };
  const active = f('active').people;
  const cooks = f('cooked').uses;
  const dessertCooks = f('cooked_dessert').uses;
  const cookShare = share(dessertCooks, cooks);
  const bankShare = bank ? share(bank.desserts, bank.published) : undefined;
  const verdict: DessertVerdict =
    !features || bankShare === undefined
      ? 'no-data'
      : cooks < MIN_COOKS || cookShare === undefined
        ? 'too-early'
        : cookShare >= bankShare
          ? 'pulling'
          : 'not-yet';
  return {
    active,
    mealShare: share(f('meal_dessert').people, active),
    sweetTapShare: share(f('sweet_card_tap').people, f('sweet_card_seen').people),
    cooks,
    dessertCooks,
    cookShare,
    bankShare,
    verdict,
  };
}

/** 0.134 → "13%"; under 1% keeps a decimal ("0.4%"). */
export function percent(x: number | undefined): string {
  if (x === undefined) return '—';
  const p = x * 100;
  return `${p > 0 && p < 1 ? p.toFixed(1) : Math.round(p)}%`;
}
