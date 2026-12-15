import { buildReport, cookingStats, monthsAgo, tallyFoods, tossWhy, wasteBySection, type CookEvent, type LogEvent } from '../src/domain/insights';
import { openedExpiry } from '../src/domain/noteParser';

const today = new Date('2026-12-12T12:00:00Z');
const ev = (name: string, outcome: 'used' | 'tossed', day = '2026-12-01'): LogEvent => ({ name, outcome, loggedAt: `${day}T10:00:00Z` });

describe('food report', () => {
  const log = [
    ev('spinach', 'tossed'), ev('spinach', 'tossed'), ev('spinach', 'used'), ev('spinach', 'tossed'),
    ev('cilantro', 'tossed'), ev('cilantros', 'tossed', '2026-10-01'), ev('cilantro', 'used'), ev('cilantro', 'used'), ev('cilantro', 'used'),
    ev('egg', 'used'), ev('egg', 'used'), ev('eggs', 'used'),
    ev('milk', 'tossed'),
  ];
  const report = buildReport({
    log,
    cooks: [{ recipeId: 'r1', title: 'Shakshuka', cookedAt: '2026-11-01T18:00:00Z' }],
    ratings: [{ recipeId: 'r1', stars: 5 }, { recipeId: 'r2', stars: 2 }],
    titles: new Map([['r1', 'Shakshuka']]),
    today,
  });

  test('totals and waste rate', () => {
    expect(report.used).toBe(7);
    expect(report.tossed).toBe(6);
    expect(report.wastePercent).toBe(46);
    expect(report.month).toEqual({ used: 7, tossed: 5, wastePercent: 42 });
    expect(report.lastMonth).toEqual({ used: 0, tossed: 0, wastePercent: undefined });
    expect(report.trend).toBeUndefined(); // nothing last month to compare with
  });

  test('plurals count as the same food', () => {
    expect(tallyFoods(log).find((f) => f.name === 'cilantro')).toMatchObject({ used: 3, tossed: 2 });
  });

  test('tips', () => {
    const by = (s: string) => report.tips.find((t) => t.subject === s)?.kind;
    expect(by('spinach')).toBe('buy-less');
    expect(by('cilantro')).toBe('use-sooner');
    expect(by('egg')).toBe('keep-stocked');
    expect(by('milk')).toBeUndefined(); // tossed once is not a pattern
    expect(by('Shakshuka')).toBe('cook-again');
    expect(report.tips[0].kind).toBe('buy-less');
  });

  test('empty history', () => {
    const r = buildReport({ log: [], cooks: [], ratings: [], titles: new Map(), today });
    expect(r.wastePercent).toBeUndefined();
    expect(r.tips).toEqual([]);
    expect(r.bySection).toEqual([]);
    expect(r.why).toMatchObject({ known: 0, pastDate: 0, beforeDate: 0 });
    expect(r.cooking).toEqual({ month: 0, lastMonth: 0, allTime: 0, top: [], avg: undefined });
  });
});

describe('food report: months and trend', () => {
  test('calendar months, local time, across a new year', () => {
    expect(monthsAgo('2026-12-20T12:00:00Z', new Date('2027-01-10T12:00:00Z'))).toBe(1);
    expect(monthsAgo('2027-01-02T12:00:00Z', new Date('2027-01-10T12:00:00Z'))).toBe(0);
    expect(monthsAgo('2026-10-15T12:00:00Z', new Date('2027-01-10T12:00:00Z'))).toBe(3);
  });

  test('waste share last month vs this month', () => {
    const log = [
      ev('milk', 'tossed', '2026-11-10'), ev('bread', 'tossed', '2026-11-11'), ev('egg', 'used', '2026-11-12'), ev('rice', 'used', '2026-11-13'),
      ev('milk', 'tossed', '2026-12-05'), ev('egg', 'used', '2026-12-06'), ev('rice', 'used', '2026-12-07'), ev('onion', 'used', '2026-12-08'),
    ];
    const r = buildReport({ log, cooks: [], ratings: [], titles: new Map(), today });
    expect(r.lastMonth.wastePercent).toBe(50);
    expect(r.month.wastePercent).toBe(25);
    expect(r.trend).toEqual({ from: 50, to: 25 });
  });

  test('no trend until both months have a few finished items', () => {
    const log = [ev('milk', 'tossed', '2026-11-10'), ev('egg', 'used', '2026-12-06'), ev('rice', 'used', '2026-12-07'), ev('onion', 'used', '2026-12-08')];
    expect(buildReport({ log, cooks: [], ratings: [], titles: new Map(), today }).trend).toBeUndefined();
  });
});

describe('food report: what gets tossed, and why', () => {
  const toss = (name: string, day: string, extra: Partial<LogEvent> = {}): LogEvent => ({ ...ev(name, 'tossed', day), ...extra });

  test('by section of My food, biggest first', () => {
    const r = wasteBySection([toss('spinach', '2026-12-01'), toss('kale', '2026-12-02'), toss('milk', '2026-12-03'), toss('chicken thighs', '2026-12-04'), ev('rice', 'used')]);
    expect(r).toEqual([
      { section: 'vegetables', tossed: 2, percent: 50 },
      { section: 'dairy', tossed: 1, percent: 25 },
      { section: 'meat', tossed: 1, percent: 25 },
    ]);
  });

  test('past its date vs. before it, where it was, open, how much was left, what you said', () => {
    const log = [
      toss('spinach', '2026-12-05', { expiresAt: '2026-12-03', location: 'fridge', opened: true, qtyLevel: 'half', reason: 'forgot' }),
      toss('milk', '2026-12-05', { expiresAt: '2026-12-05', location: 'fridge', opened: true, qtyLevel: 'little' }),
      toss('bread', '2026-12-05', { expiresAt: '2026-12-09', location: 'pantry', opened: false, qtyLevel: 'full', reason: 'went-bad' }),
      toss('peas', '2026-12-05', { expiresAt: '2026-11-01', location: 'freezer', qtyLevel: 'full' }),
      toss('cilantro', '2026-10-01'), // from before the app saved details
      ev('egg', 'used', '2026-12-05'),
    ];
    expect(tossWhy(log)).toEqual({
      known: 4,
      pastDate: 3, // on its date counts as past it
      beforeDate: 1,
      places: { fridge: 2, pantry: 1, freezer: 1 },
      openKnown: 3,
      opened: 2,
      whole: 2,
      partUsed: 2,
      reasons: { forgot: 1, 'went-bad': 1 },
      main: 'past-date',
    });
  });

  test('no headline from too few dates, or an even split', () => {
    expect(tossWhy([toss('milk', '2026-12-05', { expiresAt: '2026-12-01' })]).main).toBeUndefined();
    const even = [
      toss('a', '2026-12-05', { expiresAt: '2026-12-01' }), toss('b', '2026-12-05', { expiresAt: '2026-12-01' }),
      toss('c', '2026-12-05', { expiresAt: '2026-12-09' }), toss('d', '2026-12-05', { expiresAt: '2026-12-09' }),
    ];
    expect(tossWhy(even).main).toBeUndefined();
    expect(tossWhy(even.slice(1)).main).toBe('before-date');
  });

  test("a food's tip says what its history shows", () => {
    const detail = (log: LogEvent[]) => buildReport({ log, cooks: [], ratings: [], titles: new Map(), today }).tips[0].detail;
    const past = { expiresAt: '2026-12-01' };
    const early = { expiresAt: '2026-12-20' };
    expect(detail([toss('spinach', '2026-12-05', past), toss('spinach', '2026-12-06', past)])).toMatch(/Most of it sat past its date\.$/);
    expect(detail([toss('spinach', '2026-12-05', early), toss('spinach', '2026-12-06', early)])).toMatch(/went bad before its date, so check how it’s stored\.$/);
    // What you said wins over the dates.
    expect(detail([toss('spinach', '2026-12-05', { ...past, reason: 'too-much' }), toss('spinach', '2026-12-06', past)])).toMatch(/You said you bought too much of it\.$/);
    // Nothing to go on: the tip as before.
    expect(detail([toss('spinach', '2026-12-05'), toss('spinach', '2026-12-06')])).toBe(
      'Tossed twice and never finished. Try a smaller size, or skip it unless a recipe needs it.',
    );
    expect(tallyFoods([toss('spinach', '2026-12-05', { ...early, reason: 'disliked' })])[0]).toMatchObject({ beforeDate: 1, pastDate: 0, reasons: { disliked: 1 } });
  });
});

describe('food report: cooking', () => {
  const cook = (recipeId: string, title: string, day: string, kcal = 0, protein = 0): CookEvent => ({ recipeId, title, cookedAt: `${day}T18:00:00Z`, kcal, protein });

  test('meals this month and last, most made, and the average meal', () => {
    const s = cookingStats(
      [
        cook('r1', 'Shakshuka', '2026-12-02', 400, 20),
        cook('r1', 'Shakshuka', '2026-12-08', 500, 30),
        cook('r2', 'Tacos', '2026-12-09'),
        cook('r2', 'Tacos', '2026-11-20'),
        cook('r2', 'Tacos', '2026-11-12'),
        cook('r3', 'Soup', '2026-10-01', 300, 10),
      ],
      today,
    );
    expect(s).toEqual({
      month: 3,
      lastMonth: 2,
      allTime: 6,
      top: [
        { recipeId: 'r2', title: 'Tacos', count: 3 },
        { recipeId: 'r1', title: 'Shakshuka', count: 2 },
      ],
      // Only this month's meals with numbers count.
      avg: { kcal: 450, protein: 25, meals: 2 },
    });
  });
});

describe('opening shortens the date', () => {
  const now = new Date('2026-12-12T12:00:00');
  test('yogurt dated a month out lasts a week once open', () => {
    expect(openedExpiry({ name: 'greek yogurt', group: 'yogurt', location: 'fridge', expiresAt: '2027-01-12' }, now)).toBe('2026-12-19');
  });
  test('never pushes a date later', () => {
    expect(openedExpiry({ name: 'greek yogurt', location: 'fridge', expiresAt: '2026-12-14' }, now)).toBeUndefined();
  });
  test('frozen food and fresh produce are unaffected', () => {
    expect(openedExpiry({ name: 'peas', location: 'freezer', expiresAt: '2027-06-01' }, now)).toBeUndefined();
    expect(openedExpiry({ name: 'apple', location: 'fridge', expiresAt: '2027-01-01' }, now)).toBeUndefined();
  });
});
