// SQLite transactions run one at a time. expo-sqlite (like Node's SQLite here)
// refuses a second BEGIN while one is open, which broke Create household while
// the first launch was still saving the recipe bank.

import { migrate } from '../src/db/schema';
import { addItem, deleteItems } from '../src/db/repo';
import { inTransaction } from '../src/db/transaction';
import { applyBankRows, type BankRow } from '../src/sync/bank';
import { prepareForHousehold } from '../src/sync/localStore';
import { nodeDb } from './support/nodeDb';

const bankRow = (i: number): BankRow => ({
  id: `bulk-${i}`,
  recipe: {
    id: `bulk-${i}`,
    source: 'bank',
    title: `Bulk dish ${i}`,
    minutes: 20,
    kind: 'recipe',
    tags: ['dinner'],
    ingredients: [{ name: 'onions', use: 'all' }],
    steps: ['Cook it.'],
  },
  status: 'published',
  variant_of: null,
  variant: null,
  updated_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
});

async function phone() {
  const db = nodeDb();
  await migrate(db);
  return db;
}

describe('one transaction at a time', () => {
  test('a household can be created while the recipe bank is still saving', async () => {
    const db = await phone();
    await addItem(db, { name: 'milk', quantity: 1, location: 'fridge' } as Parameters<typeof addItem>[1]);
    const rows = Array.from({ length: 300 }, (_, i) => bankRow(i));

    const [saved] = await Promise.all([applyBankRows(db, rows), prepareForHousehold(db)]);

    expect(saved).toBe(300);
    expect((await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM bank_recipes'))?.n).toBe(300);
    // Your food is marked to merge into the household.
    expect((await db.getAllAsync<{ dirty: number }>('SELECT dirty FROM items')).map((r) => r.dirty)).toEqual([1]);
  });

  test('two edits started together both land', async () => {
    const db = await phone();
    for (const name of ['milk', 'eggs', 'rice']) {
      await addItem(db, { name, quantity: 1, location: 'fridge' } as Parameters<typeof addItem>[1]);
    }
    const ids = (await db.getAllAsync<{ id: number }>('SELECT id FROM items ORDER BY id')).map((r) => r.id);
    await Promise.all([deleteItems(db, [ids[0]]), deleteItems(db, [ids[1]])]);
    expect((await db.getAllAsync<{ deleted: number }>('SELECT deleted FROM items ORDER BY id')).map((r) => r.deleted)).toEqual([
      1, 1, 0,
    ]);
  });

  test('they run in the order they were started, and a failed one does not hold up the next', async () => {
    const db = await phone();
    const order: string[] = [];
    const step = (name: string, fail = false) =>
      inTransaction(db, async () => {
        order.push(`${name} start`);
        await db.runAsync("INSERT INTO settings (key, value) VALUES (?, 'x')", name);
        await Promise.resolve();
        if (fail) throw new Error(`${name} failed`);
        order.push(`${name} end`);
      });

    const results = await Promise.allSettled([step('a'), step('b', true), step('c')]);

    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled']);
    expect((results[1] as PromiseRejectedResult).reason.message).toBe('b failed');
    expect(order).toEqual(['a start', 'a end', 'b start', 'c start', 'c end']);
    // b rolled back; a and c were kept.
    const keys = (await db.getAllAsync<{ key: string }>("SELECT key FROM settings WHERE key IN ('a', 'b', 'c') ORDER BY key")).map(
      (r) => r.key,
    );
    expect(keys).toEqual(['a', 'c']);
  });

  test('separate connections do not wait for each other', async () => {
    const one = await phone();
    const two = await phone();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const slow = inTransaction(one, () => held);
    let otherDone = false;
    await inTransaction(two, async () => {
      await two.runAsync("INSERT INTO settings (key, value) VALUES ('k', 'v')");
    }).then(() => (otherDone = true));
    expect(otherDone).toBe(true);
    release();
    await slow;
  });
});
