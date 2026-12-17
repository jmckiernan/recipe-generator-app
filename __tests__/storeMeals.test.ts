// Store meals: the built-in Trader Joe's and Costco lists, how they match your food,
// allergy filtering of packaged products, and the store-grouped shopping list.

import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { STORE_MEALS, STORES, listStores, storeForBrand, storeMealsFor, storeProducts } from '../src/data/storeMeals';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import { groupByStore, listName, mealsUsing, rankStoreMeals, shoppingFor, viewStoreMeal } from '../src/domain/storeMeals';
import { ingredientMatches } from '../src/domain/normalize';
import { suggest } from '../src/domain/matcher';
import { violatesAllergies } from '../src/domain/taste';
import { makeVariant } from '../src/domain/variants';
import { categorize } from '../src/domain/shelfLife';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { syncOnce, type RemoteStore, type Table, type WireRow } from '../src/sync/engine';
import { sqliteLocalStore, type Db } from '../src/sync/localStore';
import type { InventoryItem, Profile, Recipe, ShoppingItem } from '../src/domain/types';

const TODAY = new Date('2026-11-07T12:00:00');

let nextId = 1;
function item(name: string, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-11-01',
    expiresAt: '2026-11-20',
    expiryEstimated: true,
    ...extra,
  };
}

const profile: Profile = {
  likes: [],
  dislikes: [],
  allergies: [],
  staples: DEFAULT_STAPLES,
  favoriteRestaurants: [],
  favoriteSites: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
};

const meal = (id: string): Recipe => {
  const r = STORE_MEALS.find((m) => m.id === id);
  if (!r) throw new Error(`no store meal ${id}`);
  return r;
};

describe('built-in store meals', () => {
  it("has a dozen meals for Trader Joe's and Costco and eight for each other store", () => {
    for (const s of STORES) {
      expect([s.id, STORE_MEALS.filter((r) => r.store === s.id).length]).toEqual([s.id, ['trader-joes', 'costco'].includes(s.id) ? 12 : 8]);
    }
    expect(STORES.map((s) => s.id)).toEqual(['trader-joes', 'costco', 'aldi', 'target', 'walmart', 'sprouts']);
  });

  it('uses ids no other built-in recipe has', () => {
    const ids = [...STORE_MEALS, ...BUILTIN_RECIPES].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('builds every meal from a store product and at least one more thing, with steps', () => {
    for (const r of STORE_MEALS) {
      // Pesto + pasta is a meal; most have two or three products.
      expect(storeProducts(r).length).toBeGreaterThanOrEqual(1);
      expect(r.ingredients.filter((i) => !i.optional).length).toBeGreaterThanOrEqual(2);
      expect(r.steps.length).toBeGreaterThan(0);
      expect(r.servings).toBeGreaterThan(0);
      for (const ing of storeProducts(r)) expect(ing.aisle).toBeTruthy();
    }
  });

  it('recognizes a product as that ingredient once you bring it home', () => {
    // The list entry is the product's shelf name; in My Food it must count as the ingredient.
    for (const r of STORE_MEALS) {
      for (const ing of storeProducts(r)) {
        expect([r.id, ingredientMatches(listName(ing), ing.name)]).toEqual([r.id, true]);
      }
      for (const a of r.addOns ?? []) {
        if (a.product) expect([r.id, ingredientMatches(a.product.toLowerCase(), a.name)]).toEqual([r.id, true]);
      }
    }
  });

  it('only includes the stores you shop at', () => {
    expect(storeMealsFor([])).toEqual([]);
    expect(storeMealsFor(['costco']).every((r) => r.store === 'costco')).toBe(true);
    expect(storeMealsFor(['costco', 'trader-joes'])).toHaveLength(24);
    expect(storeMealsFor(STORES.map((s) => s.id))).toHaveLength(STORE_MEALS.length);
  });
});

describe('matching store products with your food', () => {
  it("doesn't treat raw chicken or plain rice as the frozen dishes", () => {
    expect(ingredientMatches('chicken', 'orange chicken')).toBe(false);
    expect(ingredientMatches('rice', 'fried rice')).toBe(false);
    expect(ingredientMatches("trader joe's mandarin orange chicken", 'orange chicken')).toBe(true);
    expect(ingredientMatches('vegetable fried rice', 'fried rice')).toBe(true);
  });

  it("doesn't count chicken potstickers or mandu as chicken", () => {
    expect(ingredientMatches('chicken gyoza potstickers', 'chicken')).toBe(false);
    expect(ingredientMatches('bibigo chicken & vegetable mandu', 'chicken')).toBe(false);
    expect(ingredientMatches('chicken gyoza potstickers', 'potstickers')).toBe(true);
    // Marinated chicken is still chicken.
    expect(ingredientMatches('shawarma chicken thighs', 'chicken')).toBe(true);
  });

  it('suggests the Thai curry when you have chicken thighs and can buy two things', () => {
    const out = suggest([meal('tj-thai-curry-chicken')], [item('chicken thighs')], profile, [], { canBuy: 2 }, TODAY);
    expect(out).toHaveLength(1);
    expect(out[0].missing.sort()).toEqual(['stir fry vegetables', 'thai red curry sauce']);
  });

  it('shows what you have and ranks the meals you are closest to first', () => {
    const inv = [item('genova pesto'), item('pasta')];
    const { shown } = rankStoreMeals(STORE_MEALS, 'trader-joes', inv, profile, TODAY);
    expect(shown[0].recipe.id).toBe('tj-pesto-pasta');
    expect([shown[0].have, shown[0].total]).toEqual([2, 2]);
    const v = viewStoreMeal(meal('tj-thai-curry-chicken'), inv, DEFAULT_STAPLES, TODAY);
    expect(v.fromStore.map((l) => l.ing.product)).toEqual(['Thai Red Curry Sauce', 'Stir Fry Vegetables']);
    // Optional rice isn't counted.
    expect(v.plus.map((l) => l.ing.name)).toEqual(['chicken thigh']);
  });
});

describe('allergies and packaged products', () => {
  const hidden = (allergies: string[]) =>
    STORE_MEALS.filter((r) => violatesAllergies(r, allergies)).map((r) => r.id);

  it('hides pesto for tree nuts and dairy, satay for peanuts', () => {
    expect(hidden(['tree nuts'])).toEqual(expect.arrayContaining(['tj-pesto-pasta', 'costco-pesto-chicken-pasta', 'costco-pesto-salmon']));
    expect(hidden(['dairy'])).toEqual(expect.arrayContaining(['tj-pesto-pasta']));
    expect(hidden(['peanuts'])).toEqual(['tj-peanut-satay-noodles']);
  });

  it('hides wheat in dumplings, pizza dough, and sauces for gluten or wheat', () => {
    for (const a of ['gluten', 'wheat']) {
      expect(hidden([a])).toEqual(
        expect.arrayContaining(['tj-potsticker-stir-fry', 'tj-pizza-night', 'tj-soyaki-salmon-bowls', 'costco-mandu-stir-fry']),
      );
    }
  });

  it('counts hidden meals for the store page', () => {
    const { shown, hiddenForAllergies } = rankStoreMeals(STORE_MEALS, 'costco', [], { ...profile, allergies: ['fish'] }, TODAY);
    expect(hiddenForAllergies).toBe(3); // two salmon dinners and the Caesar (anchovy)
    expect(shown).toHaveLength(9);
  });

  it("keeps the store's product in the lighter version", () => {
    const v = makeVariant(meal('tj-shawarma-wraps'), 'lighter');
    expect(v.recipe.ingredients.map((i) => i.name)).toContain('shawarma chicken thighs');
  });
});

describe('store-grouped shopping list', () => {
  it('lists products by shelf name under the store, the protein too', () => {
    const r = meal('tj-thai-curry-chicken');
    const missing = r.ingredients.filter((i) => !i.optional);
    expect(shoppingFor(r, missing)).toEqual([
      { name: 'thai red curry sauce', reason: 'for Thai red curry chicken stir-fry', store: 'trader-joes' },
      { name: 'stir fry vegetables', reason: 'for Thai red curry chicken stir-fry', store: 'trader-joes' },
      { name: 'chicken thigh', reason: 'for Thai red curry chicken stir-fry', store: 'trader-joes' },
    ]);
    expect(shoppingFor(meal('costco-pesto-salmon'), [meal('costco-pesto-salmon').ingredients[1]])[0].name).toBe(
      'kirkland signature basil pesto',
    );
  });

  it('groups stores in the order they first appear, with "anywhere" last', () => {
    const it = (id: number, store?: ShoppingItem['store']): ShoppingItem => ({ id, name: `x${id}`, reason: '', checked: false, addedAt: '', store });
    const groups = groupByStore([it(1), it(2, 'costco'), it(3, 'trader-joes'), it(4, 'costco')]);
    expect(groups.map((g) => [g.store, g.items.map((i) => i.id)])).toEqual([
      ['costco', [2, 4]],
      ['trader-joes', [3]],
      [undefined, [1]],
    ]);
  });
});

// ---------- Database: the store is saved, shared, and becomes the brand ----------

type Param = string | number | null;
function nodeDb(): Db & SQLiteDatabase {
  const d = new DatabaseSync(':memory:');
  const args = (p: unknown[]): Param[] => (p.length === 1 && Array.isArray(p[0]) ? (p[0] as Param[]) : (p as Param[]));
  return {
    async execAsync(sql: string) {
      d.exec(sql);
    },
    async runAsync(sql: string, ...p: unknown[]) {
      const r = d.prepare(sql).run(...args(p));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async getAllAsync(sql: string, ...p: unknown[]) {
      return d.prepare(sql).all(...args(p));
    },
    async getFirstAsync(sql: string, ...p: unknown[]) {
      return d.prepare(sql).get(...args(p)) ?? null;
    },
    async withTransactionAsync(fn: () => Promise<void>) {
      d.exec('BEGIN');
      try {
        await fn();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as Db & SQLiteDatabase;
}

function fakeServer(): RemoteStore & { tables: Record<Table, Map<string, WireRow>> } {
  const tables: Record<Table, Map<string, WireRow>> = { items: new Map(), shopping: new Map(), recipes: new Map(), waste_log: new Map(), bookmarks: new Map(), household_people: new Map(), prices: new Map(), meals_out: new Map() };
  let clock = Date.parse('2026-11-08T12:00:00.000Z');
  return {
    tables,
    async upsert(table, rows) {
      for (const r of rows) tables[table].set(r.id, { ...r, updated_at: new Date((clock += 1)).toISOString() });
    },
    async changedSince(table, _hid, since, limit) {
      return [...tables[table].values()].filter((r) => (r.updated_at ?? '') > since).slice(0, limit);
    },
  };
}

describe('shopping list stores in the database', () => {
  it('saves the store, fills it in for an item already on the list, and shares it', async () => {
    const a = nodeDb();
    const b = nodeDb();
    await migrate(a);
    await migrate(b);
    await repo.addToShopping(a, [{ name: 'chicken thigh' }]);
    const added = await repo.addToShopping(a, [
      { name: 'thai red curry sauce', store: 'trader-joes' },
      { name: 'chicken thigh', store: 'trader-joes' },
    ]);
    expect(added).toBe(1);
    expect((await repo.listShopping(a)).map((i) => [i.name, i.store])).toEqual([
      ['chicken thigh', 'trader-joes'],
      ['thai red curry sauce', 'trader-joes'],
    ]);

    const server = fakeServer();
    await syncOnce(sqliteLocalStore(a), server, 'hh');
    await syncOnce(sqliteLocalStore(b), server, 'hh');
    expect((await repo.listShopping(b)).map((i) => i.store)).toEqual(['trader-joes', 'trader-joes']);

    // A household database without the column sends rows with no store: B keeps working.
    for (const r of server.tables.shopping.values()) delete r.store;
    await repo.addToShopping(b, [{ name: 'milk' }]);
    expect((await repo.listShopping(b)).find((i) => i.name === 'milk')?.store).toBeUndefined();
  });

  it('labels food with the store when you bring it home', async () => {
    const db = nodeDb();
    await migrate(db);
    await repo.addToShopping(db, [{ name: 'genova pesto', store: 'trader-joes' }, { name: 'milk' }]);
    for (const i of await repo.listShopping(db)) await repo.setShoppingChecked(db, i.id, true);
    await repo.moveCheckedToInventory(db);
    const food = await repo.listItems(db);
    expect(food.find((i) => i.name === 'genova pesto')?.brand).toBe("Trader Joe's");
    expect(food.find((i) => i.name === 'milk')?.brand).toBeUndefined();
  });
});

describe('store brands and scan-to-meals', () => {
  it('finds the store from a product’s brand', () => {
    expect(storeForBrand("Trader Joe's")).toBe('trader-joes');
    expect(storeForBrand('Kirkland Signature')).toBe('costco');
    expect(storeForBrand('Simply Nature')).toBe('aldi');
    expect(storeForBrand('Good & Gather')).toBe('target');
    expect(storeForBrand('Great Value')).toBe('walmart');
    expect(storeForBrand('Sprouts Farmers Market')).toBe('sprouts');
    expect(storeForBrand('Barilla')).toBeUndefined();
    expect(storeForBrand(undefined)).toBeUndefined();
  });

  it('lists store names in a sentence', () => {
    expect(listStores(['costco'])).toBe('Costco');
    expect(listStores(['trader-joes', 'costco'])).toBe("Trader Joe's and Costco");
    expect(listStores(['aldi', 'target', 'sprouts'])).toBe('Aldi, Target, and Sprouts');
  });

  it('finds store meals with a scanned product, its own store first', () => {
    const meals = mealsUsing(['pesto'], STORE_MEALS, { store: 'trader-joes' });
    expect(meals.length).toBeGreaterThan(0);
    expect(meals[0].store).toBe('trader-joes');
    expect(meals.every((r) => r.ingredients.some((i) => /pesto/i.test(i.name)))).toBe(true);
  });

  it('skips meals that break an allergy and respects the limit', () => {
    const all = mealsUsing(['pesto'], STORE_MEALS, { limit: 50 });
    const safe = mealsUsing(['pesto'], STORE_MEALS, { allergies: ['tree nuts'], limit: 50 });
    expect(safe.length).toBeLessThan(all.length);
    expect(mealsUsing(['pesto'], STORE_MEALS, { limit: 1 })).toHaveLength(1);
    expect(mealsUsing(['   '], STORE_MEALS)).toEqual([]);
  });
});
