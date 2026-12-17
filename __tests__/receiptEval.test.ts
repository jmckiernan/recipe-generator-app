// The receipt accuracy set's scoring (scripts/evals/score): a receipt sent confidently to
// the wrong place fails the set; asking "groceries or eating out?" never does.

import { score, summarize, type Expected } from '../scripts/evals/score';
import cases from '../scripts/evals/receipts/cases.json';

const chipotle: Expected = { files: ['c.jpg'], kind: 'restaurant', place: 'chipotle', total: 34.95, how: 'takeout', category: 'fast_food' };

describe('scoring the receipt set', () => {
  it('marks a confident wrong kind, and counts asking as right', () => {
    expect(score(chipotle, { kind: 'grocery', sure: true })).toMatchObject({ kindOk: false, confidentlyWrong: true });
    expect(score(chipotle, { kind: 'grocery', sure: false })).toMatchObject({ kindOk: true, confidentlyWrong: false, asked: true });
  });

  it('checks the place, total, how and kind of place of a meal out', () => {
    expect(score(chipotle, { kind: 'restaurant', sure: true, store: 'Chipotle Mexican Grill', total: 34.95, how: 'takeout', category: 'fast_food' })).toEqual({
      kindOk: true,
      confidentlyWrong: false,
      asked: false,
      placeOk: true,
      totalOk: true,
      howOk: true,
      categoryOk: true,
    });
    // The subtotal is not what was paid.
    expect(score(chipotle, { kind: 'restaurant', store: 'Mira Mesa', total: 32.65 })).toMatchObject({ placeOk: false, totalOk: false });
  });

  it('passes only with no confident mistakes, 95% right kind and 90% right totals', () => {
    const good = score(chipotle, { kind: 'restaurant', store: 'Chipotle', total: 34.95 });
    const bad = score(chipotle, { kind: 'grocery', sure: true });
    expect(summarize(Array(20).fill(good)).pass).toBe(true);
    expect(summarize([...Array(40).fill(good), bad]).pass).toBe(false);
    expect(summarize([]).pass).toBe(false);
  });

  it('every case in the set says what it is', () => {
    expect(cases.length).toBeGreaterThan(0);
    for (const c of cases as Expected[]) {
      expect(c.files.length).toBeGreaterThan(0);
      expect(['grocery', 'restaurant']).toContain(c.kind);
      if (c.kind === 'restaurant') expect(c.total).toBeGreaterThan(0);
    }
  });
});
