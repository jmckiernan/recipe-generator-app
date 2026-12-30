// Food photos on My food: replace a place or combine with it, keep a replaced food's dates, and undo.

import { addReceipt } from '../src/db/prices';
import * as repo from '../src/db/repo';
import { migrate } from '../src/db/schema';
import { foodEntries } from '../src/domain/inventory';
import { askAbout, entryFor, mergeRows, type PhotoRow } from '../src/domain/photoStock';
import type { Location } from '../src/domain/types';
import { prepareForHousehold, sqliteLocalStore } from '../src/sync/localStore';
import { nodeDb } from './support/nodeDb';

async function open() {
  const db = nodeDb();
  await migrate(db);
  return db;
}
type Db = Awaited<ReturnType<typeof open>>;
let n = 0;
const row = (name: string, over: Partial<PhotoRow> = {}): PhotoRow => ({ key: `r${n++}`, name, amount: '', count: 1, location: 'fridge', keep: true, ...over });
const answered = async (db: Db, r: PhotoRow, how: 'add' | 'replace'): Promise<PhotoRow> => {
  const e = askAbout(r, foodEntries(await repo.listItems(db)), new Set());
  if (!e) throw new Error(`nothing to ask about ${r.name}`);
  return { ...r, same: { entry: e.key, how } };
};
const list = async (db: Db) => (await repo.listItems(db)).map((i) => `${i.location} ${i.name} ${i.count}`).sort();
/** Every column of the live rows, apart from the sync bookkeeping that an undo has to touch. */
const live = async (db: Db) =>
  (await db.getAllAsync<Record<string, unknown>>('SELECT * FROM items WHERE deleted = 0 ORDER BY uid')).map(({ id: _i, updated_at: _u, dirty: _d, ...r }) => r);

async function stocked() {
  const db = await open();
  await repo.addItems(db, [
    { name: 'milk', count: 2, location: 'fridge', purchasedAt: '2026-12-20', expiresAt: '2026-12-27', brand: 'Horizon' },
    { name: 'yogurt', location: 'fridge' },
    { name: 'peas', location: 'freezer' },
    { name: 'rice', location: 'pantry' },
  ]);
  return db;
}

describe('Replace', () => {
  test('clears only the places set to Replace', async () => {
    const db = await stocked();
    await repo.savePhotoFood(db, [row('spinach')], ['fridge']);
    expect(await list(db)).toEqual(['freezer peas 1', 'fridge spinach 1', 'pantry rice 1']);
    await repo.savePhotoFood(db, [row('corn', { location: 'freezer' }), row('pasta', { location: 'pantry' })], ['freezer', 'pantry']);
    expect(await list(db)).toEqual(['freezer corn 1', 'fridge spinach 1', 'pantry pasta 1']);
  });

  test('a food that was there already keeps its dates and brand, in the photo’s amount', async () => {
    const db = await stocked();
    await repo.savePhotoFood(db, [row('Whole milk', { amount: 'half full' })], ['fridge']);
    const milk = (await repo.listItems(db)).filter((i) => i.location === 'fridge');
    expect(milk).toHaveLength(1);
    expect(milk[0]).toMatchObject({ name: 'milk', count: 1, qtyLevel: 'half', purchasedAt: '2026-12-20', expiresAt: '2026-12-27', brand: 'Horizon' });
  });

  test('nothing is logged as used or tossed', async () => {
    const db = await stocked();
    await repo.savePhotoFood(db, [row('spinach')], ['fridge']);
    expect(await repo.wasteStats(db)).toEqual({ used: 0, tossed: 0 });
  });

  test('unticked rows aren’t added', async () => {
    const db = await stocked();
    await repo.savePhotoFood(db, [row('spinach'), row('beer', { keep: false })], ['fridge']);
    expect(await list(db)).toEqual(['freezer peas 1', 'fridge spinach 1', 'pantry rice 1']);
  });
});

describe('Combine', () => {
  test('more of it is another purchase; a replacement sets the amount; the rest stays', async () => {
    const db = await stocked();
    await repo.savePhotoFood(db, [await answered(db, row('milk'), 'add'), await answered(db, row('yogurt', { count: 3 }), 'replace')], []);
    expect(await list(db)).toEqual(['freezer peas 1', 'fridge milk 1', 'fridge milk 2', 'fridge yogurt 3', 'pantry rice 1']);
  });

  test('replacing several purchases keeps the ones that last longest', async () => {
    const db = await open();
    await repo.addItems(db, [
      { name: 'milk', location: 'fridge', expiresAt: '2027-01-01' },
      { name: 'milk', count: 2, location: 'fridge', expiresAt: '2027-01-08' },
    ]);
    await repo.savePhotoFood(db, [await answered(db, row('milk', { count: 2 }), 'replace')], []);
    expect((await repo.listItems(db)).map((i) => [i.expiresAt, i.count])).toEqual([['2027-01-08', 2]]);
  });
});

describe('Undo', () => {
  test.each<[string, Location[]]>([
    ['one place', ['fridge']],
    ['every place', ['fridge', 'freezer', 'pantry']],
  ])('puts back every detail after replacing %s, and keeps food added since', async (_name, places) => {
    const db = await stocked();
    await addReceipt(db, { store: 'Safeway', date: '2026-12-22', lines: [{ name: 'butter', count: 1, price: 4.99 }] });
    const before = await live(db);
    await repo.savePhotoFood(db, [row('milk'), row('spinach')], places);
    expect(await repo.getPhotoUndo(db)).toMatchObject({ replaced: places, foods: 2 });
    await repo.undoPhotoFood(db);
    expect(await live(db)).toEqual(before);
    expect(await repo.getPhotoUndo(db)).toBeNull();

    await repo.savePhotoFood(db, [row('spinach')], places);
    await repo.addItem(db, { name: 'salsa', location: 'fridge' });
    await repo.undoPhotoFood(db);
    expect((await list(db)).filter((x) => !x.includes('salsa'))).toHaveLength(before.length);
    expect(await list(db)).toContain('fridge salsa 1');
  });

  test('works after household sync has uploaded and purged the removed rows, and uploads again', async () => {
    const db = await stocked();
    const before = await live(db);
    await repo.savePhotoFood(db, [row('spinach')], ['fridge']);
    await db.runAsync('UPDATE items SET dirty = 0');
    await sqliteLocalStore(db).purgeDeleted();
    await repo.undoPhotoFood(db);
    expect(await live(db)).toEqual(before);
    const pending = await sqliteLocalStore(db).pending('items', 'h1');
    expect(pending.map((p) => [p.row.name, p.row.deleted]).sort()).toEqual([['milk', false], ['spinach', true], ['yogurt', false]]);
  });

  test('is gone after 7 days, after Keep it, and after joining another household', async () => {
    const db = await stocked();
    await repo.savePhotoFood(db, [row('spinach')], ['fridge']);
    await db.runAsync("UPDATE settings SET value = json_set(value, '$.at', ?) WHERE key = 'photo_undo'", new Date(Date.now() - 8 * 864e5).toISOString());
    expect(await repo.getPhotoUndo(db)).toBeNull();
    await repo.savePhotoFood(db, [row('kale')], ['fridge']);
    await repo.forgetPhotoUndo(db);
    expect(await repo.getPhotoUndo(db)).toBeNull();
    await repo.savePhotoFood(db, [row('leek')], ['fridge']);
    await prepareForHousehold(db);
    expect(await repo.getPhotoUndo(db)).toBeNull();
  });
});

describe('what it asks about', () => {
  test('the same food in the same place, however it’s written; not in a place being replaced', async () => {
    const entries = foodEntries(await repo.listItems(await stocked()));
    expect(askAbout(row('Whole milk'), entries, new Set())?.name).toBe('milk');
    expect(askAbout(row('milk'), entries, new Set(['fridge']))).toBeUndefined();
    expect(askAbout(row('milk', { location: 'freezer' }), entries, new Set())).toBeUndefined();
    expect(askAbout(row('milk', { keep: false }), entries, new Set())).toBeUndefined();
    expect(askAbout(row('oat milk'), entries, new Set())).toBeUndefined();
  });

  test('a plain name means the one kind there is, and none when there are two', async () => {
    const db = await open();
    await repo.addItem(db, { name: 'cheddar cheese', location: 'fridge' });
    expect(entryFor(foodEntries(await repo.listItems(db)), 'cheese', 'fridge')?.name).toBe('cheddar cheese');
    await repo.addItem(db, { name: 'parmesan cheese', location: 'fridge' });
    expect(entryFor(foodEntries(await repo.listItems(db)), 'cheese', 'fridge')).toBeUndefined();
  });

  test('two photos of one place list a food once, with the larger count', () => {
    const merged = mergeRows([row('milk'), row('eggs')], [row('milk', { count: 2, amount: 'half full' }), row('ham')]);
    expect(merged.map((r) => [r.name, r.count, r.amount])).toEqual([['milk', 2, 'half full'], ['eggs', 1, ''], ['ham', 1, '']]);
  });
});
