import { buildReport, tallyFoods, type LogEvent } from '../src/domain/insights';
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
    expect(report.last30.tossed).toBe(5);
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
