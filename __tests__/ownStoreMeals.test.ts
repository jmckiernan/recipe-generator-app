// Store meals of your own: "Mandarin Orange Chicken + Vegetable Fried Rice" from Trader
// Joe's, saved from the new-recipe form and shown with that store's built-in meals.

import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { buildUserRecipe, draftFrom, EMPTY_DRAFT, parseStoreProducts, withAiRecipe, type RecipeDraft } from '../src/domain/userRecipe';
import { rankStoreMeals, shoppingFor } from '../src/domain/storeMeals';
import { STORE_MEALS, exampleProducts, storeInfo } from '../src/data/storeMeals';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import { ingredientMatches } from '../src/domain/normalize';
import { categorize } from '../src/domain/shelfLife';
import type { InventoryItem, Recipe, StoreId } from '../src/domain/types';

const NOW = new Date('2026-12-15T12:00:00Z');
const brands = (s: StoreId) => storeInfo(s).brands;

type Param = string | number | null;
function nodeDb(): SQLiteDatabase {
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
  } as unknown as SQLiteDatabase;
}

let nextId = 1;
function item(name: string): InventoryItem {
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-10',
    expiresAt: '2026-12-30',
    expiryEstimated: true,
  };
}

const tjDraft = (extra: Partial<RecipeDraft> = {}): RecipeDraft => ({
  ...EMPTY_DRAFT,
  title: 'Orange chicken fried rice bowls',
  store: 'trader-joes',
  products: "1 bag Trader Joe's Mandarin Orange Chicken\nVegetable Fried Rice",
  ingredients: 'green onions\neggs (optional)',
  ...extra,
});

describe('products you buy at the store', () => {
  it('keeps the product as you typed it, with the amount apart, and matches it by its plain name', () => {
    const [chicken, rice] = parseStoreProducts("1 bag Trader Joe's Mandarin Orange Chicken\nVegetable Fried Rice (optional)", brands('trader-joes'));
    expect(chicken).toEqual({ name: 'mandarin orange chicken', use: 'all', product: "Trader Joe's Mandarin Orange Chicken", amount: '1 bag' });
    expect(rice).toEqual({ name: 'vegetable fried rice', use: 'all', product: 'Vegetable Fried Rice', optional: true });
  });

  it("leaves the store's own brand out of the name, so the food you bought there counts", () => {
    const [chicken] = parseStoreProducts('Kirkland Signature Rotisserie Chicken', brands('costco'));
    expect(chicken.product).toBe('Kirkland Signature Rotisserie Chicken');
    expect(ingredientMatches('rotisserie chicken', chicken.name)).toBe(true);
    const [pesto] = parseStoreProducts('Good & Gather Basil Pesto', brands('target'));
    expect(pesto.name).toBe('basil pesto');
    const [gyoza] = parseStoreProducts('Trader Joe’s Chicken Gyoza Potstickers', brands('trader-joes'));
    expect(gyoza.name).toBe('chicken gyoza potsticker');
    // Another store's brand is part of the name.
    expect(parseStoreProducts('Kirkland Signature Rotisserie Chicken', brands('trader-joes'))[0].name).toContain('kirkland');
  });

  it('reads package amounts, one line with commas, and never splits a product at "and"', () => {
    const ps = parseStoreProducts('2 boxes Cauliflower Gnocchi, Chicken and Broccoli Stir Fry', brands('trader-joes'));
    expect(ps.map((p) => p.product)).toEqual(['Cauliflower Gnocchi', 'Chicken and Broccoli Stir Fry']);
    expect(ps[0].amount).toBe('2 boxes');
  });

  it('keeps a product that is only the store name, and drops empty and repeated lines', () => {
    const ps = parseStoreProducts("Trader Joe's\n\n  \nMandarin Orange Chicken\nmandarin orange chicken", brands('trader-joes'));
    expect(ps.map((p) => p.product)).toEqual(["Trader Joe's", 'Mandarin Orange Chicken']);
  });

  it("has a store's own products as the example to type", () => {
    expect(exampleProducts('trader-joes')).toHaveLength(2);
    expect(exampleProducts('costco')[0]).toMatch(/Kirkland/);
  });
});

describe('saving a store meal of your own', () => {
  it('is your recipe from that store: its products first, marked for the shelf, then the rest', () => {
    const r = buildUserRecipe(tjDraft(), undefined, NOW, brands('trader-joes'));
    expect(r.source).toBe('user');
    expect(r.id).toMatch(/^user-orange-chicken-fried-rice-bowls-/);
    expect(r.store).toBe('trader-joes');
    expect(r.ingredients.map((i) => [i.name, i.product])).toEqual([
      ['mandarin orange chicken', "Trader Joe's Mandarin Orange Chicken"],
      ['vegetable fried rice', 'Vegetable Fried Rice'],
      ['green onion', undefined],
      ['egg', undefined],
    ]);
    expect(r.ingredients[3].optional).toBe(true);
  });

  it('lists a food once when you also typed it below the products', () => {
    const r = buildUserRecipe(tjDraft({ ingredients: 'vegetable fried rice\ngreen onions' }), undefined, NOW, brands('trader-joes'));
    expect(r.ingredients.filter((i) => i.name === 'vegetable fried rice')).toEqual([expect.objectContaining({ product: 'Vegetable Fried Rice' })]);
  });

  it('ignores the products box for a recipe with no store', () => {
    const r = buildUserRecipe({ ...EMPTY_DRAFT, title: 'Toast', products: 'Mandarin Orange Chicken', ingredients: 'bread' }, undefined, NOW);
    expect(r.store).toBeUndefined();
    expect('store' in r).toBe(false);
    expect(r.ingredients.map((i) => i.name)).toEqual(['bread']);
  });

  it('opens for editing with the products in their own box, and saves back unchanged', () => {
    const r = buildUserRecipe(tjDraft(), undefined, NOW, brands('trader-joes'));
    const d = draftFrom(r);
    expect(d.store).toBe('trader-joes');
    expect(d.products).toBe("1 bag Trader Joe's Mandarin Orange Chicken\nVegetable Fried Rice");
    expect(d.ingredients).toBe('green onion\negg (optional)');
    expect(buildUserRecipe(d, r, NOW, brands('trader-joes'))).toEqual(r);
  });

  it('keeps details on products you left as they were, and reads them again when you change them or the store', () => {
    const r = buildUserRecipe(tjDraft(), undefined, NOW, brands('trader-joes'));
    const withAllergen: Recipe = { ...r, ingredients: r.ingredients.map((i, n) => (n === 0 ? { ...i, contains: ['soy'] } : i)) };
    const d = draftFrom(withAllergen);
    expect(buildUserRecipe({ ...d, steps: 'Heat\nServe' }, withAllergen, NOW).ingredients[0].contains).toEqual(['soy']);
    const changed = buildUserRecipe({ ...d, products: `${d.products}\nCauliflower Gnocchi` }, withAllergen, NOW, brands('trader-joes'));
    expect(changed.ingredients.map((i) => i.product).filter(Boolean)).toHaveLength(3);
    expect(changed.ingredients[0].contains).toBeUndefined();
    const moved = buildUserRecipe({ ...d, store: 'aldi' }, withAllergen, NOW, brands('aldi'));
    expect(moved.store).toBe('aldi');
    expect(moved.id).toBe(r.id);
  });

  it("takes the AI's recipe without listing your products twice", () => {
    const ai: Recipe = {
      id: 'ai-x',
      title: 'Orange chicken bowls',
      minutes: 20,
      kind: 'recipe',
      tags: [],
      ingredients: [
        { name: 'mandarin orange chicken', use: 'all' },
        { name: 'fried rice', use: 'all' },
        { name: 'green onion', use: 'some', amount: '2' },
        { name: 'sesame seeds', use: 'some', optional: true },
      ],
      steps: ['Bake the chicken.', 'Heat the rice.', 'Top with green onions.'],
      source: 'ai',
    };
    const d = withAiRecipe(tjDraft({ notes: 'Friday night' }), ai, brands('trader-joes'));
    expect(d.title).toBe('Orange chicken fried rice bowls');
    expect(d.notes).toBe('Friday night');
    expect(d.store).toBe('trader-joes');
    expect(d.products).toBe(tjDraft().products);
    expect(d.ingredients).toBe('2 green onion\nsesame seeds (optional)');
    expect(d.steps).toBe(ai.steps.join('\n'));
    expect(d.minutes).toBe('20');
    // Not a store meal: everything the AI listed.
    expect(withAiRecipe({ ...EMPTY_DRAFT, title: 'Bowls' }, ai).ingredients.split('\n')).toHaveLength(4);
  });
});

describe('your store meals on the Store meals page', () => {
  const mine = buildUserRecipe(tjDraft(), undefined, NOW, brands('trader-joes'));
  const plan = { allergies: [], staples: DEFAULT_STAPLES };

  it("shows with that store's meals only, and counts what you have", () => {
    const tj = rankStoreMeals([mine, ...STORE_MEALS], 'trader-joes', [item('mandarin orange chicken')], plan, NOW).shown;
    const v = tj.find((x) => x.recipe.id === mine.id)!;
    expect(v.fromStore.map((l) => [l.ing.product, l.have])).toEqual([
      ["Trader Joe's Mandarin Orange Chicken", true],
      ['Vegetable Fried Rice', false],
    ]);
    expect(v.plus.map((l) => l.ing.name)).toEqual(['green onion']);
    expect([v.have, v.total]).toEqual([1, 3]);
    expect(rankStoreMeals([mine, ...STORE_MEALS], 'costco', [], plan, NOW).shown.some((x) => x.recipe.id === mine.id)).toBe(false);
  });

  it('puts what you need on the list under the store, by the product name', () => {
    const missing = mine.ingredients.filter((i) => !i.optional);
    expect(shoppingFor(mine, missing).map((s) => [s.name, s.store])).toEqual([
      ["trader joe's mandarin orange chicken", 'trader-joes'],
      ['vegetable fried rice', 'trader-joes'],
      ['green onion', 'trader-joes'],
    ]);
  });

  it('hides one that breaks an allergy', () => {
    const shrimp = buildUserRecipe(tjDraft({ title: 'Shrimp fried rice', products: 'Argentinian Red Shrimp\nVegetable Fried Rice' }), undefined, NOW, brands('trader-joes'));
    const r = rankStoreMeals([shrimp, ...STORE_MEALS], 'trader-joes', [], { ...plan, allergies: ['shellfish'] }, NOW);
    expect(r.shown.some((v) => v.recipe.id === shrimp.id)).toBe(false);
  });

  it('sorts a meal with nothing to count (only optional products) without breaking the order', () => {
    const extras = buildUserRecipe(tjDraft({ products: 'Mandarin Orange Chicken (optional)', ingredients: '' }), undefined, NOW, brands('trader-joes'));
    const { shown } = rankStoreMeals([extras, ...STORE_MEALS], 'trader-joes', [item('thai red curry sauce')], plan, NOW);
    expect(shown.find((v) => v.recipe.id === extras.id)?.total).toBe(0);
    const shares = shown.map((v) => (v.total ? v.have / v.total : 0));
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
  });

  it('keeps its store and products when saved and read back', async () => {
    const db = nodeDb();
    await migrate(db);
    await repo.saveRecipe(db, mine);
    const [back] = await repo.listSavedRecipes(db);
    expect(back.store).toBe('trader-joes');
    expect(back.ingredients.map((i) => i.product)).toEqual(mine.ingredients.map((i) => i.product));
    expect(draftFrom(back)).toEqual(draftFrom(mine));
  });
});
