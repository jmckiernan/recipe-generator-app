// Staple restock predictions (feature 18).

import {
  autoAddPlan,
  DEFAULT_RESTOCK_PREFS,
  dismiss,
  estimateInterval,
  groupHistory,
  markAutoAdded,
  neverSuggest,
  allowAgain,
  normalizePrefs,
  restockSuggestions,
  withoutRestock,
  type FoodHistory,
} from '../src/domain/restock';
import { addDays } from '../src/domain/shelfLife';
import type { InventoryItem, ShoppingItem } from '../src/domain/types';
import { nodeDb } from './support/nodeDb';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { getRestockPrefs, loadHistory, saveRestockPrefs } from '../src/db/restock';

const TODAY = new Date('2026-03-20T12:00:00');
const T = '2026-03-20';
/** Days `n` days before TODAY. */
const ago = (...ns: number[]) => ns.map((n) => addDays(T, -n));

const profile = { allergies: [] as string[], staples: ['milk', 'salt'] };
const milk = (bought: string[], usedUp: string[] = []): FoodHistory => ({ key: 'milk', name: 'milk', bought, usedUp });

const item = (name: string, qtyLevel: InventoryItem['qtyLevel'] = 'full'): InventoryItem => ({
  id: 1,
  name,
  category: 'dairy',
  location: 'fridge',
  count: 1,
  qtyLevel,
  purchasedAt: ago(5)[0],
  expiresAt: addDays(T, 5),
  expiryEstimated: true,
});
const listItem = (name: string, checked = false): ShoppingItem => ({ id: 1, name, reason: '', checked, addedAt: '' });

const suggest = (history: FoodHistory[], extra: Partial<Parameters<typeof restockSuggestions>[0]> = {}) =>
  restockSuggestions({ history, inventory: [], list: [], profile, prefs: DEFAULT_RESTOCK_PREFS, today: TODAY, ...extra });

describe('estimateInterval', () => {
  test('median of the gaps between purchases', () => {
    const e = estimateInterval(ago(29, 23, 17, 12, 5))!;
    expect(e.days).toBe(6);
    expect(e.points).toBe(5);
    expect(e.last).toBe(ago(5)[0]);
  });

  test('purchases on the same day count once', () => {
    expect(estimateInterval(ago(14, 14, 7, 7))).toBeUndefined();
    expect(estimateInterval(ago(14, 14, 7, 0))!.days).toBe(7);
  });

  test('accepts timestamps as well as dates', () => {
    const e = estimateInterval(['2026-03-01T09:00:00', '2026-03-08T18:00:00', '2026-03-15T08:00:00']);
    expect(e!.days).toBe(7);
  });

  test('too little data: fewer than 3 dates gives no estimate', () => {
    expect(estimateInterval([])).toBeUndefined();
    expect(estimateInterval(ago(10))).toBeUndefined();
    expect(estimateInterval(ago(10, 3))).toBeUndefined();
    expect(estimateInterval(ago(10, 5, 0))).toBeDefined();
  });

  test('ignores outliers like a long trip away', () => {
    // 6-day rhythm with one 40-day gap in the middle.
    const e = estimateInterval(ago(76, 70, 64, 24, 18, 12, 6))!;
    expect(e.days).toBe(6);
    expect(e.outliers).toBe(1);
  });

  test('confidence rises with steady, plentiful data', () => {
    expect(estimateInterval(ago(36, 30, 24, 18, 12, 6))!.confidence).toBe('high');
    expect(estimateInterval(ago(12, 6, 0))!.confidence).toBe('low');
    expect(estimateInterval(ago(30, 22, 17, 10, 4))!.confidence).toBe('medium');
  });
});

describe('groupHistory', () => {
  test('groups spellings of the same food and keeps the latest name', () => {
    const h = groupHistory(
      [
        { name: 'Whole Milk', day: '2026-03-01' },
        { name: 'milk', day: '2026-03-07' },
      ],
      [{ name: 'milk', at: '2026-03-06T10:00:00' }],
    );
    expect(h).toHaveLength(1);
    expect(h[0].bought).toEqual(['2026-03-01', '2026-03-07']);
    expect(h[0].usedUp).toHaveLength(1);
    expect(h[0].name).toBe('milk');
  });
});

describe('restockSuggestions', () => {
  test('suggests a food that is about due, with the reason', () => {
    const [s] = suggest([milk(ago(29, 23, 17, 11, 5))]);
    expect(s.name).toBe('milk');
    expect(s.intervalDays).toBe(6);
    expect(s.reason).toBe('You usually buy it every 6 days; last bought 5 days ago');
    expect(s.staple).toBe(true);
  });

  test('not yet due: nothing', () => {
    expect(suggest([milk(ago(24, 18, 12, 6, 1))])).toEqual([]);
  });

  test('too little data: nothing', () => {
    expect(suggest([milk(ago(11, 5))])).toEqual([]);
  });

  test('long since bought: treated as no longer bought', () => {
    expect(suggest([milk(ago(60, 54, 48, 42))])).toEqual([]);
  });

  test('falls back to how often it is used up', () => {
    const [s] = suggest([milk(ago(5), ago(20, 13, 6))]);
    expect(s.basis).toBe('used');
    expect(s.reason).toMatch(/usually finish it every 7 days; last finished 6 days ago/);
  });

  test('skips food already on the list (not ticked off)', () => {
    expect(suggest([milk(ago(29, 23, 17, 11, 5))], { list: [listItem('milk')] })).toEqual([]);
    expect(suggest([milk(ago(29, 23, 17, 11, 5))], { list: [listItem('milk', true)] })).toHaveLength(1);
  });

  test('skips food in good supply in My Food, but not when nearly finished', () => {
    expect(suggest([milk(ago(29, 23, 17, 11, 5))], { inventory: [item('milk')] })).toEqual([]);
    expect(suggest([milk(ago(29, 23, 17, 11, 5))], { inventory: [item('milk', 'little')] })).toHaveLength(1);
  });

  test('skips allergens and leftovers', () => {
    expect(suggest([milk(ago(29, 23, 17, 11, 5))], { profile: { allergies: ['dairy'], staples: [] } })).toEqual([]);
    expect(suggest([{ key: 'leftover chili', name: 'leftover chili', bought: ago(29, 23, 17, 11, 5), usedUp: [] }])).toEqual([]);
  });
});

describe('dismiss and never', () => {
  const h = [milk(ago(29, 23, 17, 11, 5))];

  test('dismiss hides it until the next purchase', () => {
    const [s] = suggest(h);
    const prefs = dismiss(DEFAULT_RESTOCK_PREFS, s);
    expect(suggest(h, { prefs })).toEqual([]);
    // Bought again on schedule, and now due again: it's back.
    const later = new Date('2026-03-26T12:00:00');
    const h2 = [milk([...ago(29, 23, 17, 11, 5), T])];
    expect(restockSuggestions({ history: h2, inventory: [], list: [], profile, prefs, today: later })).toHaveLength(1);
  });

  test('never hides it for good, until allowed again', () => {
    const prefs = neverSuggest(DEFAULT_RESTOCK_PREFS, 'milk');
    expect(suggest(h, { prefs })).toEqual([]);
    expect(neverSuggest(prefs, 'milk').never).toEqual(['milk']);
    expect(suggest(h, { prefs: allowAgain(prefs, 'milk') })).toHaveLength(1);
  });
});

describe('auto-add', () => {
  const h = [milk(ago(29, 23, 17, 11, 5))];

  test('off by default', () => {
    expect(DEFAULT_RESTOCK_PREFS.autoAdd).toBe(false);
    expect(normalizePrefs(null).autoAdd).toBe(false);
    expect(normalizePrefs({}).autoAdd).toBe(false);
    expect(autoAddPlan(suggest(h), DEFAULT_RESTOCK_PREFS)).toEqual([]);
  });

  test('when on, adds each food once per purchase cycle', () => {
    const on = { ...DEFAULT_RESTOCK_PREFS, autoAdd: true };
    const due = autoAddPlan(suggest(h), on);
    expect(due.map((s) => s.name)).toEqual(['milk']);
    expect(autoAddPlan(suggest(h), markAutoAdded(on, due))).toEqual([]);
  });
});

describe('on-device history', () => {
  test('keeps purchase days after removed rows are cleared, and prefs default off', async () => {
    const db = nodeDb();
    await migrate(db);
    expect((await getRestockPrefs(db)).autoAdd).toBe(false);
    for (const day of ago(18, 12, 6)) await repo.addItem(db, { name: 'milk', purchasedAt: day });
    await loadHistory(db);
    // Sync clears removed rows; the local log still has them.
    await db.runAsync('DELETE FROM items');
    const [h] = await loadHistory(db);
    expect(h.bought.sort()).toEqual(ago(18, 12, 6));
    await saveRestockPrefs(db, neverSuggest(DEFAULT_RESTOCK_PREFS, 'milk'));
    expect((await getRestockPrefs(db)).never).toEqual(['milk']);
  });
});

test('other suggestion lists leave out foods shown as running low', () => {
  const keep = withoutRestock(['milk']);
  expect([{ name: 'milk' }, { name: 'whole milk' }, { name: 'eggs' }].filter(keep).map((s) => s.name)).toEqual(['eggs']);
  expect([{ name: 'eggs' }].filter(withoutRestock([]))).toHaveLength(1);
});
