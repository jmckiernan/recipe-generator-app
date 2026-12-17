// Meals out (domain/mealsOut, db/mealsOut): typed on the Spending page, kept apart from
// grocery prices and My food, compared with groceries month by month, and shared with the
// household along with My food.

import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { addMealOut, deleteMealOut, listMealsOut, setMealTotal } from '../src/db/mealsOut';
import { listPurchases } from '../src/db/prices';
import { MissingTableError, syncOnce, type RemoteStore, type Table, type WireRow } from '../src/sync/engine';
import { prepareForHousehold, sqliteLocalStore } from '../src/sync/localStore';
import { sharedTables, tablesFor } from '../src/domain/sharing';
import {
  cleanAmount,
  cleanDishes,
  cleanPeople,
  foodMonths,
  likelySaved,
  mealsByPlace,
  mealCategory,
  samePlace,
  newestFirst,
  otherCurrencyMeals,
  shareTrend,
  type FoodMonth,
  type MealOut,
} from '../src/domain/mealsOut';
import type { Purchase } from '../src/domain/prices';
import * as features from '../src/domain/features';
import * as serverFeatures from '../server/features';
import { nodeDb } from './support/nodeDb';

const today = new Date(2026, 11, 16);

function fakeServer() {
  const tables = Object.fromEntries(
    (['items', 'shopping', 'recipes', 'waste_log', 'bookmarks', 'household_people', 'prices', 'meals_out'] as Table[]).map((t) => [
      t,
      new Map<string, WireRow>(),
    ]),
  ) as Record<Table, Map<string, WireRow>>;
  let clock = Date.parse('2026-12-16T12:00:00.000Z');
  const server: RemoteStore & { tables: typeof tables } = {
    tables,
    async upsert(table, rows) {
      for (const r of rows) {
        clock += 1;
        tables[table].set(`${r.household_id}/${r.id}`, { ...r, updated_at: new Date(clock).toISOString() });
      }
    },
    async changedSince(table, hid, since, limit) {
      return [...tables[table].values()]
        .filter((r) => r.household_id === hid && (r.updated_at ?? '') > since)
        .sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? ''))
        .slice(0, limit);
    },
  };
  return server;
}

async function phone() {
  const db = nodeDb();
  await migrate(db);
  return { db, local: sqliteLocalStore(db) };
}

const HH = 'house-1';

const purchase = (boughtAt: string, paid: number, currency = 'USD'): Purchase => ({
  uid: `p-${boughtAt}-${paid}`,
  name: 'milk',
  paid,
  count: 1,
  boughtAt,
  source: 'receipt',
  currency,
});

const meal = (eatenAt: string, total: number, extra: Partial<MealOut> = {}): MealOut => ({
  uid: `m-${eatenAt}-${total}`,
  place: 'Chipotle',
  eatenAt,
  total,
  category: 'fast_food',
  people: 1,
  dishes: [],
  source: 'typed',
  currency: 'USD',
  ...extra,
});

describe('reading what a meal out says', () => {
  it('keeps amounts to the cent and drops anything that is not one', () => {
    expect(cleanAmount(24.849)).toBe(24.85);
    expect(cleanAmount(0)).toBeUndefined();
    expect(cleanAmount(-3)).toBeUndefined();
    expect(cleanAmount(10000)).toBeUndefined();
    expect(cleanAmount('12')).toBeUndefined();
  });

  it('keeps people between 1 and 50, and dishes short and few', () => {
    expect(cleanPeople(undefined)).toBe(1);
    expect(cleanPeople(0)).toBe(1);
    expect(cleanPeople(2.6)).toBe(3);
    expect(cleanPeople(500)).toBe(50);
    expect(cleanDishes(['  burrito   bowl ', '', 7, 'x'.repeat(100)])).toEqual(['burrito bowl', 'x'.repeat(80)]);
    expect(cleanDishes(Array.from({ length: 40 }, (_, i) => `d${i}`))).toHaveLength(30);
    expect(cleanDishes('bowl')).toEqual([]);
  });

  it('falls back to a restaurant for an unknown kind of place', () => {
    expect(mealCategory('fast_food')).toBe('fast_food');
    expect(mealCategory('groceries')).toBe('restaurant');
  });
});

describe('groceries vs eating out', () => {
  it('adds each month up, with eating out as a share of all food money', () => {
    const rows = foodMonths(
      [purchase('2026-12-02', 60), purchase('2026-12-09', 40), purchase('2026-11-05', 75), purchase('2026-12-03', 9, 'EUR')],
      [meal('2026-12-04', 24.85), meal('2026-12-10', 25.15), meal('2026-11-20', 25), meal('2025-11-20', 99), meal('2026-12-11', 30, { currency: 'CAD' })],
      today,
    );
    expect(rows).toHaveLength(12);
    expect(rows[0].month).toBe('2026-01');
    const dec = rows[11];
    expect(dec).toEqual({ month: '2026-12', groceries: 100, eatingOut: 50, meals: 2, share: 33 });
    expect(rows[10]).toEqual({ month: '2026-11', groceries: 75, eatingOut: 25, meals: 1, share: 25 });
    // A month with nothing spent has no share.
    expect(rows[5].share).toBeUndefined();
  });

  it('says which way the eating-out share is heading once there are earlier months to go on', () => {
    const row = (month: string, share?: number): FoodMonth => ({ month, groceries: 0, eatingOut: 0, meals: 0, share });
    expect(shareTrend([row('2026-10', 40), row('2026-11', 30), row('2026-12', 20)])).toEqual({ now: 20, before: 35, months: 2, direction: 'down' });
    expect(shareTrend([row('2026-10', 20), row('2026-11', 30), row('2026-12', 40)])?.direction).toBe('up');
    expect(shareTrend([row('2026-10', 30), row('2026-11', 31), row('2026-12', 32)])?.direction).toBe('same');
    // Not enough to go on: only one earlier month, or nothing this month.
    expect(shareTrend([row('2026-10'), row('2026-11', 30), row('2026-12', 20)])).toBeUndefined();
    expect(shareTrend([row('2026-10', 40), row('2026-11', 30), row('2026-12')])).toBeUndefined();
  });

  it('lists meals newest first and counts those in other currencies', () => {
    const list = [meal('2026-12-01', 10), meal('2026-12-09', 12, { currency: 'EUR' }), meal('2026-12-05', 8)];
    expect(newestFirst(list).map((m) => m.eatenAt)).toEqual(['2026-12-09', '2026-12-05', '2026-12-01']);
    expect(otherCurrencyMeals(list)).toEqual([{ currency: 'EUR', meals: 1 }]);
  });
});

describe('a meal out on the phone', () => {
  it('is saved, fixed and taken out without touching My food or grocery prices', async () => {
    const { db } = await phone();
    const uid = await addMealOut(
      db,
      { place: '  Chipotle ', total: 24.849, eatenAt: '2026-12-14', tax: 1.95, tip: 3, category: 'fast_food', how: 'takeout', people: 2, dishes: ['burrito bowl'] },
      today,
    );
    expect(uid).toBeTruthy();
    expect(await repo.listItems(db)).toEqual([]);
    expect(await listPurchases(db)).toEqual([]);

    let meals = await listMealsOut(db);
    expect(meals).toEqual([
      {
        uid,
        place: 'Chipotle',
        eatenAt: '2026-12-14',
        total: 24.85,
        tax: 1.95,
        tip: 3,
        category: 'fast_food',
        how: 'takeout',
        people: 2,
        dishes: ['burrito bowl'],
        source: 'typed',
        currency: 'USD',
      },
    ]);

    await setMealTotal(db, uid!, 26.85);
    await setMealTotal(db, uid!, 0); // not a total: nothing changes
    meals = await listMealsOut(db);
    expect(meals[0].total).toBe(26.85);

    await deleteMealOut(db, uid!);
    expect(await listMealsOut(db)).toEqual([]);
  });

  it('needs a place and a total, and dates an unlikely day today', async () => {
    const { db } = await phone();
    expect(await addMealOut(db, { place: ' ', total: 10 }, today)).toBeUndefined();
    expect(await addMealOut(db, { place: 'Cafe', total: 0 }, today)).toBeUndefined();
    await addMealOut(db, { place: 'Cafe', total: 4.5, eatenAt: '2031-01-01' }, today);
    const [m] = await listMealsOut(db);
    expect(m).toMatchObject({ place: 'Cafe', eatenAt: '2026-12-16', category: 'restaurant', people: 1, dishes: [], source: 'typed' });
  });
});

describe('the same meal twice', () => {
  it('knows a place by its name, whatever the store number or capitals', () => {
    expect(samePlace('CHIPOTLE #1234', 'Chipotle')).toBe(true);
    expect(samePlace('Chipotle Mexican Grill', 'chipotle')).toBe(true);
    expect(samePlace('Chipotle', 'Panera')).toBe(false);
    expect(samePlace('', '')).toBe(false);
  });

  it('finds a meal saved on the same day at the same place for about the same total', () => {
    const saved = [meal('2026-12-16', 34.95), meal('2026-12-10', 12)];
    expect(likelySaved(saved, { place: 'CHIPOTLE 1234', eatenAt: '2026-12-16', total: 34.95 })?.total).toBe(34.95);
    // The emailed copy with the tip added
    expect(likelySaved(saved, { place: 'Chipotle', eatenAt: '2026-12-16', total: 35.5 })).toBeTruthy();
    expect(likelySaved(saved, { place: 'Chipotle', eatenAt: '2026-12-15', total: 34.95 })).toBeUndefined();
    expect(likelySaved(saved, { place: 'Chipotle', eatenAt: '2026-12-16', total: 50 })).toBeUndefined();
    expect(likelySaved(saved, { place: 'Panera', eatenAt: '2026-12-16', total: 34.95 })).toBeUndefined();
  });
});

describe('where the eating-out money went', () => {
  it('groups visits by restaurant, most spent first, for the months asked', () => {
    const meals = [
      meal('2026-12-16', 34.95, { uid: 'a', place: 'CHIPOTLE #1234' }),
      meal('2026-12-02', 20, { uid: 'b' }),
      meal('2026-11-20', 15, { uid: 'c' }),
      meal('2026-12-10', 30, { uid: 'd', place: 'Thai Basil' }),
      meal('2026-12-11', 99, { uid: 'e', place: 'Paris Bistro', currency: 'EUR' }),
    ];
    const dec = mealsByPlace(meals, ['2026-12']);
    expect(dec.total).toBe(84.95);
    expect(dec.places.map((p) => [p.place, p.spent, p.share, p.meals.map((m) => m.uid)])).toEqual([
      ['CHIPOTLE #1234', 54.95, 65, ['a', 'b']],
      ['Thai Basil', 30, 35, ['d']],
    ]);
    expect(mealsByPlace(meals, ['2026-11', '2026-12']).places[0]).toMatchObject({ spent: 69.95, meals: [{ uid: 'a' }, { uid: 'b' }, { uid: 'c' }] });
    expect(mealsByPlace(meals, ['2026-10'])).toEqual({ total: 0, places: [] });
  });
});

describe('meals out in the household', () => {
  it('go with My food when you choose what to share', () => {
    expect(tablesFor('food')).toEqual(['items', 'prices', 'meals_out']);
    expect(sharedTables({ food: false })).not.toContain('meals_out');
  });

  it('are shared with the other phone, including fixes and removals', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    await prepareForHousehold(a.db);
    await prepareForHousehold(b.db);

    const uid = await addMealOut(a.db, { place: 'Chipotle', total: 24.85, eatenAt: '2026-12-14', category: 'fast_food', how: 'delivery', dishes: ['bowl'] }, today);
    await syncOnce(a.local, server, HH);
    const wire = [...server.tables.meals_out.values()][0];
    expect(wire).toMatchObject({ id: uid, household_id: HH, place: 'Chipotle', total: 24.85, category: 'fast_food', how: 'delivery', dishes: ['bowl'], deleted: false });

    await syncOnce(b.local, server, HH);
    expect(await listMealsOut(b.db)).toEqual(await listMealsOut(a.db));

    await setMealTotal(b.db, uid!, 22);
    await syncOnce(b.local, server, HH);
    await syncOnce(a.local, server, HH);
    expect((await listMealsOut(a.db))[0].total).toBe(22);

    await deleteMealOut(a.db, uid!);
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH);
    expect(await listMealsOut(b.db)).toEqual([]);
  });

  it('never takes a value the household database would refuse from another phone', async () => {
    const server = fakeServer();
    const b = await phone();
    await prepareForHousehold(b.db);
    server.tables.meals_out.set(`${HH}/x`, {
      id: 'x',
      household_id: HH,
      place: 'Diner',
      eaten_at: '2026-12-01T00:00:00Z',
      total: '18.40',
      tip: 0,
      category: 'groceries',
      how: 'drive',
      people: 0,
      dishes: 'not a list',
      source: 'guess',
      currency: 'USD',
      deleted: false,
      updated_at: '2026-12-16T12:00:01.000Z',
    });
    await syncOnce(b.local, server, HH);
    expect(await listMealsOut(b.db)).toEqual([
      { uid: 'x', place: 'Diner', eatenAt: '2026-12-01', total: 18.4, category: 'restaurant', people: 1, dishes: [], source: 'typed', currency: 'USD' },
    ]);
  });

  it('stay on the phone until the household database has the table', async () => {
    const server = fakeServer();
    const a = await phone();
    await prepareForHousehold(a.db);
    await addMealOut(a.db, { place: 'Cafe', total: 6 }, today);
    const missing: RemoteStore = {
      async upsert(t, rows) {
        if (t === 'meals_out') throw new MissingTableError('relation "public.meals_out" does not exist');
        return server.upsert(t, rows);
      },
      async changedSince(t, hid, since, limit) {
        if (t === 'meals_out') throw new MissingTableError('relation "public.meals_out" does not exist');
        return server.changedSince(t, hid, since, limit);
      },
    };
    const r = await syncOnce(a.local, missing, HH);
    expect(r.missing).toEqual(['meals_out']);
    expect(server.tables.meals_out.size).toBe(0);
    // Once it's there, the meal goes up.
    await syncOnce(a.local, server, HH);
    expect(server.tables.meals_out.size).toBe(1);
  });
});

describe('the Eating out feature', () => {
  it('starts free and on, with the same list on the server, and never counts as AI', () => {
    expect(features.DEFAULT_FEATURE_ACCESS.eating_out).toBe('free');
    expect(features.DEFAULT_FEATURE_SWITCHES.eating_out).toBe('on');
    expect(serverFeatures.DEFAULT_FEATURE_ACCESS.eating_out).toBe('free');
    expect(features.featureName('eating_out')).toBe('Eating out');
    const flags = { tester: false, aiBlocked: true };
    expect(features.featureBlock(features.DEFAULT_FEATURE_ACCESS, features.DEFAULT_FEATURE_SWITCHES, 'eating_out', 'free', flags)).toBeUndefined();
  });

  it('can be made paid or switched off by the admin', () => {
    const access = features.parseFeatureAccess({ eating_out: 'paid' });
    expect(features.featureBlock(access, features.DEFAULT_FEATURE_SWITCHES, 'eating_out', 'free', undefined)).toBe('paid');
    expect(features.featureBlock(access, features.DEFAULT_FEATURE_SWITCHES, 'eating_out', 'paid', undefined)).toBeUndefined();
    const off = features.parseFeatureSwitches({ eating_out: 'off' });
    expect(features.featureBlock(features.DEFAULT_FEATURE_ACCESS, off, 'eating_out', 'paid', undefined)).toBe('off');
  });
});
