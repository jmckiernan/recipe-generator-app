// Scores what the receipt reader said against what a person read off the same receipt.
// Used by scripts/evals/receipts.ts; kept apart so the scoring itself is unit-tested.

export interface Expected {
  /** Image files in scripts/evals/receipts/images/, read together as one receipt. */
  files: string[];
  kind: 'grocery' | 'restaurant';
  /** Restaurant: a word the place name must contain ("chipotle"). */
  place?: string;
  /** Restaurant: the amount paid, tax and tip included. */
  total?: number;
  how?: 'dine_in' | 'takeout' | 'delivery';
  category?: 'fast_food' | 'restaurant' | 'cafe' | 'bar' | 'other';
  /** Why it's in the set: what makes it hard. */
  note?: string;
}

export interface Answer {
  kind?: string;
  sure?: boolean;
  store?: string;
  total?: number;
  how?: string;
  category?: string;
}

export interface Score {
  /** Said the right kind (or asked, which is never wrong). */
  kindOk: boolean;
  /** Said the wrong kind and was sure of it: the mistake that puts a meal on My food. */
  confidentlyWrong: boolean;
  /** Asked groceries or eating out. */
  asked: boolean;
  placeOk?: boolean;
  totalOk?: boolean;
  howOk?: boolean;
  categoryOk?: boolean;
}

export function score(want: Expected, got: Answer): Score {
  const asked = got.sure === false;
  const right = got.kind === want.kind;
  const out: Score = { kindOk: right || asked, confidentlyWrong: !right && !asked, asked };
  if (want.kind !== 'restaurant') return out;
  if (want.place) out.placeOk = (got.store ?? '').toLowerCase().includes(want.place.toLowerCase());
  if (want.total !== undefined) out.totalOk = typeof got.total === 'number' && Math.abs(got.total - want.total) < 0.01;
  if (want.how) out.howOk = got.how === want.how;
  if (want.category) out.categoryOk = got.category === want.category;
  return out;
}

export interface Summary {
  cases: number;
  kind: number;
  confidentlyWrong: number;
  asked: number;
  place?: number;
  total?: number;
  /** The set passes: no receipt confidently put in the wrong place, 95%+ right kind, 90%+ right totals. */
  pass: boolean;
}

const share = (xs: (boolean | undefined)[]) => {
  const known = xs.filter((x): x is boolean => x !== undefined);
  return known.length ? Math.round((known.filter(Boolean).length / known.length) * 100) : undefined;
};

export function summarize(scores: Score[]): Summary {
  const kind = share(scores.map((s) => s.kindOk)) ?? 0;
  const total = share(scores.map((s) => s.totalOk));
  const confidentlyWrong = scores.filter((s) => s.confidentlyWrong).length;
  return {
    cases: scores.length,
    kind,
    confidentlyWrong,
    asked: scores.filter((s) => s.asked).length,
    place: share(scores.map((s) => s.placeOk)),
    total,
    pass: scores.length > 0 && confidentlyWrong === 0 && kind >= 95 && (total === undefined || total >= 90),
  };
}
