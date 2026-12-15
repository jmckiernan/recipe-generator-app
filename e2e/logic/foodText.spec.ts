// Reading typed food (quick add and the note reader), dates on food, and the numbers the
// app shows: amounts scaled for servings, units, oven temperatures, budgets, quotas.
// Pure functions from src/domain, without a browser. Random inputs are seeded.

import { expect, test } from '@playwright/test';
import { setLanguage } from '../../src/i18n/core';
import { aiRequestsLeft } from '../../src/domain/quota';
import { budgetMeter } from '../../src/domain/budget';
import { readFoodText, type FoodEntry } from '../../src/domain/foodText';
import { findDate, parseNoteLine } from '../../src/domain/noteParser';
import { estimateInterval } from '../../src/domain/restock';
import { formatQty, parseNum, scaleAmount } from '../../src/domain/scale';
import { addDays, daysUntil } from '../../src/domain/shelfLife';
import { convertTemperatures, displayAmount, servingsFactor } from '../../src/domain/units';
import { effectivePlan, yearlySavings } from '../../src/domain/plan';
import { bug } from '../support/fixtures';
import { pick, random } from './seeded';

const TODAY = new Date('2026-12-15T12:00:00');
const read = (text: string, today = TODAY) => readFoodText(text, { today }).map((e: FoodEntry) => `${e.name} · ${e.count}`);

test.afterEach(() => setLanguage('en'));

test.describe('quick add', () => {
  // [typed, foods it should add (name · count), finding if it doesn't today]
  const CASES: [string, string[], string?][] = [
    ['2 onions, milk, half a bag of spinach, a dozen eggs', ['onion · 2', 'milk · 1', 'spinach · 1', 'egg · 12']],
    ['2 onions, milk, half a bag of spinach and a dozen eggs', ['onion · 2', 'milk · 1', 'spinach · 1', 'egg · 12']],
    ['dos pimientos, leche, media bolsa de espinacas y una docena de huevos', ['pimiento · 2', 'leche · 1', 'espinaca · 1', 'huevo · 12']],
    ['3 cans of tomatoes', ['tomato · 3']],
    ['two dozen eggs', ['egg · 24']],
    ['couple apples', ['apple · 2']],
    ['half and half', ['half and half · 1']],
    ['milk\neggs\nbread', ['milk · 1', 'egg · 1', 'bread · 1']],
    ['', []],
    ['   ', []],
    [',,, ;', []],
    // E2E-030: amounts with units, fractions, decimals, signs; date words; markup.
    ['1.5 kg rice', ['rice · 1'], 'E2E-030'],
    ['½ cup milk', ['milk · 1'], 'E2E-030'],
    ['1/2 lb butter', ['butter · 1'], 'E2E-030'],
    ['1 1/2 cups flour', ['flour · 1'], 'E2E-030'],
    ['1,5 kg rice', ['rice · 1'], 'E2E-030'],
    ['-3 eggs', ['egg · 1'], 'E2E-030'],
    ['<b>milk</b>', ['milk · 1'], 'E2E-030'],
    ['chicken use by tomorrow', ['chicken · 1'], 'E2E-030'],
    // E2E-031: the same food twice in one go.
    ['milk, milk', ['milk · 2'], 'E2E-031'],
    // E2E-046: everyday ways of saying how many.
    ['a couple of apples', ['apple · 2'], 'E2E-046'],
    ['a couple apples', ['apple · 2'], 'E2E-046'],
    ['a few carrots', ['carrot · 3'], 'E2E-046'],
    ['a half dozen eggs', ['egg · 6'], 'E2E-046'],
    ['twelve eggs', ['egg · 12'], 'E2E-046'],
    ['doce huevos', ['huevo · 12'], 'E2E-046'],
    ['eggs x2', ['egg · 2'], 'E2E-046'],
    ['eggs (2)', ['egg · 2'], 'E2E-046'],
    ['2-3 eggs', ['egg · 2'], 'E2E-046'],
    ['2 to 3 eggs', ['egg · 2'], 'E2E-046'],
    ['a', [], 'E2E-046'],
    ['the', [], 'E2E-046'],
    ['12', [], 'E2E-046'],
  ];
  for (const [typed, want, finding] of CASES) {
    test(`${JSON.stringify(typed)} → ${want.length ? want.join(', ') : 'nothing'}`, () => {
      if (finding) bug(finding);
      expect(read(typed)).toEqual(want);
    });
  }

  test('a very long name is kept to a sane length', () => {
    bug('E2E-033');
    for (const e of readFoodText('cheese '.repeat(120), { today: TODAY })) expect(e.name.length).toBeLessThanOrEqual(120);
  });

  test('random lists of foods come back one entry per food, with their counts (seeded)', () => {
    const rnd = random(2026);
    const FOODS: [string, string][] = [['onions', 'onion'], ['carrots', 'carrot'], ['milk', 'milk'], ['eggs', 'egg'], ['apples', 'apple'], ['potatoes', 'potato'], ['tomatoes', 'tomato'], ['lemons', 'lemon'], ['spinach', 'spinach'], ['rice', 'rice'], ['bread', 'bread'], ['avocados', 'avocado']];
    const SEPS = [', ', ' and ', '; ', ' + ', ','];
    for (let i = 0; i < 300; i++) {
      const n = 1 + Math.floor(rnd() * 5);
      const chosen = [...FOODS].sort(() => rnd() - 0.5).slice(0, n);
      const counts = chosen.map(() => 1 + Math.floor(rnd() * 9));
      const typed = chosen.map(([plural], j) => `${counts[j]} ${plural}`).reduce((acc, s, j) => (j ? acc + pick(rnd, SEPS) + s : s), '');
      expect.soft(read(typed), typed).toEqual(chosen.map(([, single], j) => `${single} · ${counts[j]}`));
    }
  });

  test('random text never throws, and never makes a nameless food or an odd count (seeded)', () => {
    const rnd = random(99);
    const bits = ['2', '½', '1/2', 'a', 'dozen', 'of', 'and', ',', '\n', ' ', 'milk', 'eggs', 'best by', 'Jan 4', '12/31', 'opened', 'frozen', '🍕', 'é', '-', '.', '<b>', '"', 'y', 'bolsa de', 'kg', 'oz'];
    for (let i = 0; i < 1000; i++) {
      const typed = Array.from({ length: Math.floor(rnd() * 10) }, () => pick(rnd, bits)).join(rnd() < 0.5 ? ' ' : '');
      let foods: FoodEntry[] = [];
      expect(() => (foods = readFoodText(typed, { today: TODAY })), JSON.stringify(typed)).not.toThrow();
      for (const f of foods) {
        expect.soft(f.name.trim(), JSON.stringify(typed)).not.toBe('');
        expect.soft(Number.isInteger(f.count) && f.count >= 1, `${JSON.stringify(typed)} count ${f.count}`).toBe(true);
        if (f.expiresAt) expect.soft(f.expiresAt, JSON.stringify(typed)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });
});

test.describe('dates on food', () => {
  const at = (iso: string) => new Date(`${iso}T12:00:00`);
  const dateOf = (text: string, today: string) => parseNoteLine(text, { today: at(today) })?.expiresAt;

  test('a date later this month or early next year gets the right year', () => {
    expect(dateOf('milk best by Jan 3', '2026-12-30')).toBe('2027-01-03');
    expect(dateOf('milk best by 1/3', '2026-12-30')).toBe('2027-01-03');
    expect(dateOf('milk best by Dec 31', '2026-12-30')).toBe('2026-12-31');
    expect(dateOf('eggs best by Feb 29 2028', '2026-12-15')).toBe('2028-02-29');
  });

  test('a date that passed a few days ago is in the past', () => {
    expect(dateOf('milk best by Dec 14', '2026-12-15')).toBe('2026-12-14');
    expect(dateOf('milk best by Nov 30', '2026-12-15')).toBe('2026-11-30');
  });

  test('a date that passed a few days ago across New Year is last year\'s, not next year\'s', () => {
    // E2E-047: on Jan 2, "best by Dec 30" means three days ago, not in a year.
    bug('E2E-047');
    expect.soft(dateOf('milk best by Dec 30', '2027-01-02')).toBe('2026-12-30');
    expect.soft(dateOf('milk best by 12/30', '2027-01-02')).toBe('2026-12-30');
    expect.soft(dateOf('yogurt use by Dec 28', '2027-01-10')).toBe('2026-12-28');
  });

  test('impossible dates are not used', () => {
    for (const text of ['milk best by Feb 30', 'milk best by Dec 32', 'milk best by 13/45', 'milk best by 0/0', 'milk best by Feb 29 2027']) {
      const n = parseNoteLine(text, { today: TODAY });
      expect.soft(n?.dateKind, text).toBe('estimated');
    }
  });

  test('Spanish reads dates day first', () => {
    setLanguage('es');
    expect(dateOf('leche caduca 05/01', '2026-12-30')).toBe('2027-01-05');
    expect(dateOf('leche consumir antes del 3 de enero', '2026-12-30')).toBe('2027-01-03');
  });

  test('random dates near month and year ends come back as written (seeded)', () => {
    const rnd = random(31);
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    for (let i = 0; i < 300; i++) {
      const y = 2026 + Math.floor(rnd() * 3);
      const m = Math.floor(rnd() * 12);
      const last = new Date(y, m + 1, 0).getDate();
      const d = pick(rnd, [1, 2, 28, last - 1, last]);
      const want = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      expect.soft(findDate(`best by ${MONTHS[m]} ${d}, ${y}`, TODAY)?.date, want).toBe(want);
      expect.soft(findDate(`best by ${m + 1}/${d}/${y}`, TODAY)?.date, want).toBe(want);
    }
  });

  test('days left and added days agree across daylight saving, month and year ends (seeded)', () => {
    const tz = process.env.TZ;
    for (const zone of ['America/New_York', 'Europe/London', 'Australia/Sydney', 'Pacific/Auckland', 'UTC']) {
      process.env.TZ = zone;
      const rnd = random(zone.length);
      for (let i = 0; i < 300; i++) {
        const start = addDays('2026-01-01', Math.floor(rnd() * 800));
        const n = Math.floor(rnd() * 400) - 200;
        const hour = pick(rnd, ['00:00:01', '00:30:00', '12:00:00', '23:59:59']);
        expect.soft(daysUntil(addDays(start, n), new Date(`${start}T${hour}`)), `${zone} ${start} ${hour} + ${n}`).toBe(n);
      }
    }
    process.env.TZ = tz;
  });
});

test.describe('amounts and units', () => {
  test('fractions read and print the kitchen way', () => {
    expect(parseNum('1 1/2')).toBe(1.5);
    expect(parseNum('½')).toBe(0.5);
    expect(parseNum('1½')).toBe(1.5);
    expect(formatQty(4.5)).toBe('4½');
    expect(formatQty(1 / 3)).toBe('⅓');
    expect(formatQty(2.2)).toBe('2.2');
  });

  test('servings: zero, negative or missing never scale by nonsense', () => {
    expect(servingsFactor(0, 4)).toBe(1);
    expect(servingsFactor(-2, 4)).toBe(1);
    expect(servingsFactor(Number.NaN, 4)).toBe(1);
    expect(servingsFactor(3, 0)).toBe(1.5);
    expect(servingsFactor(3, undefined)).toBe(1.5);
    expect(servingsFactor(8, 4)).toBe(2);
  });

  test('halving keeps units right: "2 cups" is "1 cup", "2 cans" is "1 can"', () => {
    expect(displayAmount('2 cups', 'flour', 0.5, 'us')).toBe('1 cup');
    expect(displayAmount('2 cans', 'black beans', 0.5, 'us')).toBe('1 can');
    expect(displayAmount('4 cloves', 'garlic', 0.25, 'us')).toBe('1 clove');
  });

  test('halving "2 (15-oz) cans" makes "1 (15-oz) can"', () => {
    bug('E2E-049');
    expect(displayAmount('2 (15-oz) cans', 'beans', 0.5, 'us')).toBe('1 (15-oz) can');
  });

  test('scaled amounts are never NaN, Infinity or negative (seeded)', () => {
    const rnd = random(5);
    const AMOUNTS = ['1 cup', '1 1/2 cups', '½ tsp', '2 tbsp', '3', '1 lb', '8 oz', '250 g', '1 (15-oz) can', 'a pinch', '2-3 cloves', '1 large head', 'to taste', ''];
    const FOODS = ['flour', 'milk', 'salt', 'oil', 'eggs', 'chicken', 'pasta', 'butter', 'black beans', 'garlic', 'onion'];
    for (let i = 0; i < 1000; i++) {
      const amount = pick(rnd, AMOUNTS);
      const food = pick(rnd, FOODS);
      const factor = pick(rnd, [0.125, 0.25, 1 / 3, 0.5, 0.75, 1, 1.5, 2, 3, 4, 10, 25]);
      const system = rnd() < 0.5 ? 'us' : 'metric';
      const shown = displayAmount(amount, food, factor, system);
      expect.soft(shown, `${amount} ${food} ×${factor} ${system}`).not.toMatch(/NaN|Infinity|undefined|(?:^|\s)-\d/);
      expect.soft(scaleAmount(amount, factor), `${amount} ×${factor}`).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  test('oven temperatures convert both ways, ranges too', () => {
    expect(convertTemperatures('Bake at 350°F for 20 min', 'metric')).toBe('Bake at 175°C for 20 min');
    expect(convertTemperatures('Heat to 180°C', 'us')).toBe('Heat to 350°F');
    expect(convertTemperatures('Roast at 400-425°F', 'metric')).toMatch(/^Roast at \d+-\d+°C$/);
    expect(convertTemperatures('Bake at 350°F', 'us')).toBe('Bake at 350°F');
  });

  test('a temperature below zero converts with its sign', () => {
    // E2E-049: "-18°C" becomes "-64°F" (18°C is 64°F; -18°C is about 0°F).
    bug('E2E-049');
    expect(convertTemperatures('Freeze at -18°C', 'us')).toBe('Freeze at 0°F');
  });
});

test.describe('money, limits and restocking', () => {
  test('the budget bar is full at most, and "over" only above the budget', () => {
    expect(budgetMeter(75, 75)).toMatchObject({ share: 1, over: false });
    expect(budgetMeter(80, 75)).toMatchObject({ share: 1, over: true });
    expect(budgetMeter(-10, 75)).toMatchObject({ spend: 0, share: 0, over: false });
    expect(budgetMeter(50, 0)).toMatchObject({ share: 0, over: false });
    expect(budgetMeter(50).label).not.toMatch(/NaN|undefined/);
  });

  test('AI requests left never goes below zero', () => {
    expect(aiRequestsLeft({ used: 5, limit: 3 })).toBe(aiRequestsLeft({ used: 3, limit: 3 }));
    expect(aiRequestsLeft({ used: 0, limit: 0 })).toBeUndefined();
    expect(aiRequestsLeft({ used: 1, limit: 3 })).toMatch(/2 of 3/);
  });

  test('yearly savings in whole months, or none', () => {
    expect(yearlySavings(3.99, 39.99)).toMatch(/2 months/);
    expect(yearlySavings(3.99, 47.88)).toBeNull();
    expect(yearlySavings(0, 10)).toBeNull();
  });

  test('a paid plan ends the moment its paid time does', () => {
    const now = new Date('2026-12-15T12:00:00Z');
    expect(effectivePlan({ plan: 'paid', paid_until: null } as never, now)).toBe('paid');
    expect(effectivePlan({ plan: 'paid', paid_until: '2026-12-15T11:59:59Z' } as never, now)).toBe('free');
    expect(effectivePlan({ plan: 'paid', paid_until: '2026-12-15T12:00:01Z' } as never, now)).toBe('paid');
    expect(effectivePlan({ plan: 'paid', paid_until: 'garbage' } as never, now)).toBe('free');
  });

  test('restock: buying every week reads as weekly, whatever the order or repeats (seeded)', () => {
    const rnd = random(3);
    for (let i = 0; i < 100; i++) {
      const start = addDays('2026-01-01', Math.floor(rnd() * 300));
      const dates = Array.from({ length: 4 + Math.floor(rnd() * 6) }, (_, k) => addDays(start, k * 7));
      const noisy = [...dates, dates[0], dates[1], 'garbage', ''].sort(() => rnd() - 0.5);
      expect.soft(estimateInterval(noisy)?.days, noisy.join(' ')).toBe(7);
    }
    expect(estimateInterval([])).toBeUndefined();
    expect(estimateInterval(['2026-01-01', '2026-01-01', '2026-01-01'])).toBeUndefined();
  });
});
