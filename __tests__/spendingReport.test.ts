// The Spending report (domain/spendingReport): months, kinds of food, foods, stores,
// tossed food and observations, from prices and the used/tossed log.

import { setLanguage } from '../src/i18n';
import { setPriceBook } from '../src/domain/cost';
import type { LogEvent } from '../src/domain/insights';
import type { Purchase } from '../src/domain/prices';
import {
  buildSpendIndex,
  byCategory,
  byStore,
  defaultMonth,
  isDelivery,
  lastMonths,
  monthlyAverage,
  monthOfTimestamp,
  monthRows,
  observations,
  observationText,
  shiftMonth,
  topFoods,
  tossedBySection,
  usualText,
} from '../src/domain/spendingReport';
import { addTypedPrice, deletePurchase, listPurchases } from '../src/db/prices';
import { migrate } from '../src/db/schema';
import { nodeDb } from './support/nodeDb';

const today = new Date(2026, 11, 16, 12); // Dec 16, 2026, local time

let n = 0;
function buy(name: string, paid: number, boughtAt: string, extra: Partial<Purchase> = {}): Purchase {
  n += 1;
  return { uid: `p${n}`, name, paid, count: 1, boughtAt, source: 'receipt', currency: 'USD', receipt: `r-${boughtAt}-${extra.store ?? ''}`, ...extra };
}

/** Local noon on a day, as the log saves it (an ISO timestamp). */
const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).toISOString();
const toss = (name: string, loggedAt: string, extra: Partial<LogEvent> = {}): LogEvent => ({ name, outcome: 'tossed', loggedAt, count: 1, qtyLevel: 'full', ...extra });

afterEach(() => {
  setLanguage('en');
  setPriceBook([]);
});

describe('months', () => {
  it('lists the last 12 months, oldest first, across a new year', () => {
    const m = lastMonths(today);
    expect(m).toHaveLength(12);
    expect(m[0]).toBe('2026-01');
    expect(m[11]).toBe('2026-12');
    expect(lastMonths(new Date(2026, 0, 5), 3)).toEqual(['2025-11', '2025-12', '2026-01']);
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });

  it('puts a price in the month of its printed day: the last day of one month and the first of the next', () => {
    const ix = buildSpendIndex([buy('milk', 4, '2026-11-30'), buy('eggs', 5, '2026-12-01'), buy('bread', 3, '2026-12-31')], today);
    const rows = monthRows(ix);
    expect(rows.map((r) => [r.month, r.spent])).toEqual([
      ['2026-11', 4],
      ['2026-12', 8],
    ]);
  });

  it('leaves out prices older than the 12 months, and future-dated ones', () => {
    const ix = buildSpendIndex([buy('milk', 4, '2025-12-31'), buy('eggs', 5, '2026-01-01'), buy('bread', 3, '2027-01-02')], today);
    expect(monthRows(ix)[0]).toMatchObject({ month: '2026-01', spent: 5 });
    expect(monthRows(ix).reduce((s, r) => s + r.spent, 0)).toBe(5);
  });

  it('reads a log timestamp in local time: just after midnight on the 1st is the new month', () => {
    // Whatever the time zone the tests run in, these are local times.
    expect(monthOfTimestamp(at(2026, 12, 1, 0, 30))).toBe('2026-12');
    expect(monthOfTimestamp(at(2026, 11, 30, 23, 30))).toBe('2026-11');
    expect(monthOfTimestamp('not a date')).toBeUndefined();
    const log = [toss('milk', at(2026, 12, 1, 0, 30)), toss('eggs', at(2026, 11, 30, 23, 30))];
    expect(tossedBySection(log, ['2026-12']).map((s) => s.count)).toEqual([1]);
  });

  it('shows empty months between ones with prices, and leaves them and this month out of the usual month', () => {
    const ix = buildSpendIndex([buy('milk', 100, '2026-08-10'), buy('milk', 200, '2026-10-10'), buy('milk', 50, '2026-12-02')], today);
    expect(monthRows(ix).map((r) => r.spent)).toEqual([100, 0, 200, 0, 50]);
    expect(monthlyAverage(ix)).toEqual({ average: 150, months: 2 });
  });

  it('with no prices: just this month, no usual month, and it opens on this month', () => {
    const ix = buildSpendIndex([], today);
    expect(monthRows(ix)).toEqual([{ month: '2026-12', spent: 0, lines: 0, trips: 0, typed: 0 }]);
    expect(monthlyAverage(ix)).toBeUndefined();
    expect(defaultMonth(ix)).toBe('2026-12');
    expect(byCategory(ix, { kind: 'month', month: '2026-12' })).toMatchObject({ total: 0, categories: [] });
    expect(topFoods(ix, { kind: 'last', months: 12 })).toEqual([]);
    expect(observations(ix, [], today)).toEqual([]);
  });

  it('opens on the latest month with prices when this month has none', () => {
    const ix = buildSpendIndex([buy('milk', 4, '2026-10-03')], today);
    expect(defaultMonth(ix)).toBe('2026-10');
  });
});

describe('a single receipt', () => {
  const receipt = [
    buy('chicken breast', 12, '2026-12-05', { receipt: 'r1', store: 'Aldi' }),
    buy('spinach', 3, '2026-12-05', { receipt: 'r1', store: 'Aldi' }),
    buy('milk', 4.5, '2026-12-05', { receipt: 'r1', store: 'Aldi' }),
  ];

  it('is one trip to one store, split by kind of food', () => {
    const ix = buildSpendIndex(receipt, today);
    expect(monthRows(ix)).toEqual([{ month: '2026-12', spent: 19.5, lines: 3, trips: 1, typed: 0 }]);
    const cats = byCategory(ix, { kind: 'month', month: '2026-12' });
    expect(cats.total).toBe(19.5);
    expect(cats.partial).toBe(true);
    expect(cats.categories.map((c) => [c.section, c.spent, c.share])).toEqual([
      ['meat', 12, 62],
      ['dairy', 4.5, 23],
      ['vegetables', 3, 15],
    ]);
    expect(cats.categories[0].groups).toEqual([{ group: 'poultry', spent: 12, share: 100 }]);
    // No past months to compare with.
    expect(cats.categories[0].usual).toBeUndefined();
    expect(usualText(cats.categories[0])).toBeUndefined();
    const stores = byStore(ix, { kind: 'month', month: '2026-12' });
    expect(stores.inStore).toEqual([{ key: 'aldi', name: 'Aldi', delivery: false, spent: 19.5, trips: 1, perTrip: 19.5, share: 100 }]);
    expect(stores.delivery).toEqual([]);
    expect(monthlyAverage(ix)).toBeUndefined();
  });
});

describe('kinds of food against your usual month', () => {
  const prices = [
    ...['2026-09', '2026-10', '2026-11'].flatMap((m) => [buy('ground beef', 100, `${m}-05`), buy('milk', 20, `${m}-05`)]),
    buy('ground beef', 142, '2026-12-05'),
    buy('milk', 20, '2026-12-05'),
  ];

  it('says how much more or less a kind of food is than usual', () => {
    const ix = buildSpendIndex(prices, today);
    const cats = byCategory(ix, { kind: 'month', month: '2026-12' });
    const meat = cats.categories.find((c) => c.section === 'meat')!;
    expect(meat).toMatchObject({ spent: 142, share: 88, usual: 100, diff: 42 });
    expect(usualText(meat)).toBe('$42.00 more than your usual month');
    expect(usualText(cats.categories.find((c) => c.section === 'dairy')!)).toBe('about your usual month');
    // A past month is compared with the other past months.
    const nov = byCategory(ix, { kind: 'month', month: '2026-11' }).categories.find((c) => c.section === 'meat')!;
    expect(nov).toMatchObject({ spent: 100, usual: 100, diff: 0 });
    expect(byCategory(ix, { kind: 'month', month: '2026-11' }).partial).toBe(false);
  });

  it('keeps a kind you usually buy but didn’t this month, at $0', () => {
    const ix = buildSpendIndex([...prices.slice(0, 6), buy('milk', 20, '2026-12-05')], today);
    const meat = byCategory(ix, { kind: 'month', month: '2026-12' }).categories.find((c) => c.section === 'meat')!;
    expect(meat).toMatchObject({ spent: 0, usual: 100, diff: -100 });
    expect(usualText(meat)).toBe('$100.00 less than your usual month');
  });

  it('over 3 and 12 months gives a month’s worth, and no usual', () => {
    const ix = buildSpendIndex(prices, today);
    const three = byCategory(ix, { kind: 'last', months: 3 });
    expect(three.total).toBe(402);
    expect(three.monthsWithPrices).toBe(3);
    expect(three.categories[0]).toMatchObject({ section: 'meat', spent: 342, perMonth: 114 });
    expect(three.categories[0].usual).toBeUndefined();
    expect(byCategory(ix, { kind: 'last', months: 12 }).total).toBe(522);
  });
});

describe('foods and stores', () => {
  it('ranks foods by money spent, with times bought', () => {
    const ix = buildSpendIndex(
      [
        buy('chicken breasts', 10, '2026-12-01', { receipt: 'a' }),
        buy('boneless chicken breast', 12, '2026-12-08', { receipt: 'b' }),
        buy('milk', 4, '2026-12-08', { receipt: 'b' }),
      ],
      today,
    );
    expect(topFoods(ix, { kind: 'month', month: '2026-12' })).toEqual([
      { key: 'chicken breast', name: 'boneless chicken breast', section: 'meat', spent: 22, times: 2, share: 85 },
      { key: 'milk', name: 'milk', section: 'dairy', spent: 4, times: 1, share: 15 },
    ]);
  });

  it('keeps delivery apart from shopping in the store', () => {
    expect(isDelivery('Safeway · Instacart')).toBe(true);
    expect(isDelivery('Instacart')).toBe(true);
    expect(isDelivery('Amazon Fresh')).toBe(true);
    expect(isDelivery('Safeway')).toBe(false);
    expect(isDelivery(undefined)).toBe(false);
    const ix = buildSpendIndex(
      [
        buy('milk', 30, '2026-12-01', { receipt: 'a', store: 'Safeway' }),
        buy('eggs', 10, '2026-12-09', { receipt: 'b', store: 'SAFEWAY' }),
        buy('milk', 60, '2026-12-03', { receipt: 'c', store: 'Safeway · Instacart' }),
        buy('apples', 5, '2026-12-04', { receipt: undefined, source: 'typed' }),
      ],
      today,
    );
    const s = byStore(ix, { kind: 'month', month: '2026-12' });
    expect(s.inStore.map((r) => [r.name, r.spent, r.trips, r.perTrip])).toEqual([
      ['Safeway', 40, 2, 20],
      ['', 5, 1, 5], // no store given: last
    ]);
    expect(s.delivery.map((r) => [r.name, r.spent, r.trips])).toEqual([['Safeway · Instacart', 60, 1]]);
    expect(s).toMatchObject({ inStoreTotal: 45, deliveryTotal: 60, deliveryShare: 57 });
  });
});

describe('typed prices, other currencies and deleted prices', () => {
  it('counts typed prices as trips by day and store, and says how many were typed', () => {
    const ix = buildSpendIndex(
      [
        buy('milk', 4, '2026-12-02', { receipt: undefined, source: 'typed', store: 'Aldi' }),
        buy('eggs', 5, '2026-12-02', { receipt: undefined, source: 'typed', store: 'aldi' }),
        buy('bread', 3, '2026-12-03', { receipt: undefined, source: 'typed', store: 'Aldi' }),
      ],
      today,
    );
    expect(monthRows(ix)).toEqual([{ month: '2026-12', spent: 12, lines: 3, trips: 2, typed: 3 }]);
  });

  it('leaves other currencies out of every figure and tallies them by currency', () => {
    const ix = buildSpendIndex(
      [
        buy('milk', 4, '2026-12-02'),
        buy('lait', 5.25, '2026-12-03', { currency: 'CAD' }),
        buy('pain', 3.1, '2026-12-03', { currency: 'CAD' }),
        buy('leche', 40, '2026-11-03', { currency: 'MXN' }),
        buy('old', 9, '2024-01-03', { currency: 'CAD' }),
      ],
      today,
    );
    // November has only a price in pesos: the months start in December.
    expect(monthRows(ix).map((r) => r.spent)).toEqual([4]);
    expect(byCategory(ix, { kind: 'last', months: 12 }).total).toBe(4);
    expect(ix.other).toEqual([
      { currency: 'CAD', lines: 2, spent: 8.35 },
      { currency: 'MXN', lines: 1, spent: 40 },
    ]);
  });

  it('a price taken out is gone from the report', async () => {
    const db = nodeDb();
    await migrate(db);
    await addTypedPrice(db, { name: 'chicken breast', paid: 9.5, store: 'Aldi' }, today);
    await addTypedPrice(db, { name: 'milk', paid: 4, store: 'Aldi' }, today);
    let ix = buildSpendIndex(await listPurchases(db), today);
    expect(monthRows(ix)[0].spent).toBe(13.5);
    const chicken = (await listPurchases(db)).find((p) => p.name === 'chicken breast')!;
    await deletePurchase(db, chicken.uid);
    ix = buildSpendIndex(await listPurchases(db), today);
    expect(monthRows(ix)[0]).toMatchObject({ spent: 4, lines: 1 });
    expect(byCategory(ix, { kind: 'month', month: '2026-12' }).categories.map((c) => c.section)).toEqual(['dairy']);
  });
});

describe('tossed food by kind', () => {
  it('costs what was paid when it came off a receipt, by how much was left', () => {
    const chicken = buy('chicken breast', 12, '2026-12-01', { uid: 'c1' });
    setPriceBook([chicken]);
    const log: LogEvent[] = [
      toss('chicken breast', at(2026, 12, 10), { priceId: 'c1', qtyLevel: 'half' }),
      toss('spinach', at(2026, 11, 10)),
      { name: 'milk', outcome: 'used', loggedAt: at(2026, 12, 2) },
      toss('lettuce', at(2026, 6, 10)), // before the 3 months
    ];
    const out = tossedBySection(log, lastMonths(today, 3));
    expect(out[0]).toEqual({ section: 'meat', cost: 6, count: 1 });
    expect(out[1]).toMatchObject({ section: 'vegetables', count: 1 });
    expect(out).toHaveLength(2);
  });
});

describe('observations', () => {
  it('the kind of food that grew the most lately', () => {
    const before = ['2026-05', '2026-06', '2026-07', '2026-08'].map((m) => buy('ground beef', 60, `${m}-05`));
    const recent = ['2026-09', '2026-10', '2026-11'].map((m) => buy('ground beef', 110, `${m}-05`));
    const milk = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map((m) => buy('milk', 20, `${m}-06`));
    const ix = buildSpendIndex([...before, ...recent, ...milk], today);
    const obs = observations(ix, [], today);
    expect(obs[0]).toEqual({ kind: 'growing', section: 'meat', recent: 110, before: 60 });
    expect(observationText(obs[0])).toMatch(/is up: about \$110\.00 a month lately, against \$60\.00 before\.$/);
  });

  it('a food bought and tossed again and again', () => {
    const ix = buildSpendIndex(
      [buy('spinach', 4, '2026-10-01', { receipt: 'a' }), buy('spinach', 4, '2026-11-01', { receipt: 'b' }), buy('spinach', 4, '2026-12-01', { receipt: 'c' })],
      today,
    );
    const log = [toss('spinach', at(2026, 10, 9)), toss('spinach', at(2026, 11, 9)), toss('milk', at(2026, 11, 9))];
    const obs = observations(ix, log, today).find((o) => o.kind === 'boughtTossed')!;
    expect(obs).toMatchObject({ kind: 'boughtTossed', name: 'spinach', bought: 3, tossed: 2 });
    expect(observationText(obs)).toMatch(/^spinach: bought 3 times, and tossed 2 times \(about \$[\d.]+\)\./);
  });

  it('paying more than usual for the same pack', () => {
    const prices = [
      buy('greek yogurt', 5, '2026-09-01', { size: '32 oz' }),
      buy('greek yogurt', 5.2, '2026-10-01', { size: '32 oz' }),
      buy('greek yogurt', 1.5, '2026-11-01', { size: '5.3 oz' }), // another size: not compared
      buy('greek yogurt', 6.5, '2026-12-10', { size: '32 oz' }),
    ];
    const ix = buildSpendIndex(prices, today);
    const obs = observations(ix, [], today).find((o) => o.kind === 'pricier');
    expect(obs).toEqual({ kind: 'pricier', name: 'greek yogurt', last: 6.5, usual: 5.1, pct: 27 });
    expect(observationText(obs!)).toBe('greek yogurt cost $6.50 last time, 27% more than the $5.10 you usually pay for the same size.');
    // A small rise isn't worth a mention.
    const small = buildSpendIndex([...prices.slice(0, 3), buy('greek yogurt', 5.4, '2026-12-10', { size: '32 oz' })], today);
    expect(observations(small, [], today).find((o) => o.kind === 'pricier')).toBeUndefined();
  });

  it('per pound for food sold by weight', () => {
    const prices = [
      buy('ground beef', 10, '2026-10-01', { weightLb: 2 }),
      buy('ground beef', 5, '2026-11-01', { weightLb: 1 }),
      buy('ground beef', 9, '2026-12-10', { weightLb: 1.2 }),
    ];
    const obs = observations(buildSpendIndex(prices, today), [], today).find((o) => o.kind === 'pricier');
    expect(obs).toMatchObject({ last: 7.5, usual: 5, pct: 50 });
  });

  it('delivery’s share, and the kind most money goes to', () => {
    const ix = buildSpendIndex(
      [
        buy('ground beef', 80, '2026-11-05', { store: 'Kroger' }),
        buy('milk', 20, '2026-11-06', { store: 'Kroger · Instacart' }),
        buy('apples', 10, '2026-12-06', { store: 'Kroger' }),
      ],
      today,
    );
    const obs = observations(ix, [], today);
    expect(obs).toContainEqual({ kind: 'delivery', share: 18, total: 20 });
    expect(obs).toContainEqual({ kind: 'topCategory', section: 'meat', share: 73 });
  });

  it('in Spanish', () => {
    setLanguage('es');
    expect(observationText({ kind: 'delivery', share: 18, total: 20 })).toBe('Los pedidos a domicilio y en línea fueron el 18% de tus gastos este año ($20.00).');
    expect(observationText({ kind: 'boughtTossed', name: 'espinacas', bought: 1, tossed: 1, cost: 4 })).toBe(
      'espinacas: comprado una vez, y tirado una vez (aprox. $4.00). Comprar menos cada vez puede ayudar.',
    );
    expect(usualText({ diff: 38, usual: 104 })).toBe('$38.00 más que tu mes típico');
  });
});

describe('a year of receipts', () => {
  it('builds the index and every figure quickly', () => {
    const foods = ['chicken breast', 'ground beef', 'milk', 'eggs', 'spinach', 'apples', 'bread', 'rice', 'cheddar cheese', 'yogurt', 'salmon', 'bananas', 'onions', 'pasta', 'coffee'];
    const stores = ['Aldi', 'Safeway', 'Safeway · Instacart', 'Costco'];
    const prices: Purchase[] = [];
    for (let i = 0; i < 6000; i++) {
      const d = new Date(2026, 0, 1 + (i % 350));
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const store = stores[i % stores.length];
      prices.push(buy(`${foods[i % foods.length]}${i % 7 === 0 ? 's' : ''}`, 1 + (i % 17), day, { store, receipt: `${day}|${store}` }));
    }
    const t0 = performance.now();
    const ix = buildSpendIndex(prices, today);
    const rows = monthRows(ix);
    monthlyAverage(ix);
    for (const m of rows) byCategory(ix, { kind: 'month', month: m.month });
    byCategory(ix, { kind: 'last', months: 12 });
    topFoods(ix, { kind: 'last', months: 12 });
    byStore(ix, { kind: 'last', months: 12 });
    observations(ix, [], today);
    const ms = performance.now() - t0;
    expect(rows).toHaveLength(12);
    expect(rows.reduce((s, r) => s + r.lines, 0)).toBe(6000);
    expect(byCategory(ix, { kind: 'last', months: 12 }).total).toBeCloseTo(prices.reduce((s, p) => s + p.paid, 0), 2);
    expect(ms).toBeLessThan(1000);
  });
});
