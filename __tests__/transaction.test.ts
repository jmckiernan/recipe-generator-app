// SQLite transactions run one at a time. expo-sqlite (like Node's SQLite here)
// refuses a second BEGIN while one is open, which broke Create household while
// the first launch was still saving the recipe bank.

import { migrate } from '../src/db/schema';
import { addItem, addItems, deleteItems } from '../src/db/repo';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { gateConnection, inTransaction } from '../src/db/transaction';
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
      inTransaction(db, async (tx) => {
        order.push(`${name} start`);
        await tx.runAsync("INSERT INTO settings (key, value) VALUES (?, 'x')", name);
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
    await inTransaction(two, async (tx) => {
      await tx.runAsync("INSERT INTO settings (key, value) VALUES ('k', 'v')");
    }).then(() => (otherDone = true));
    expect(otherDone).toBe(true);
    release();
    await slow;
  });
});

describe('nothing else runs inside an open transaction', () => {
  const names = async (db: ReturnType<typeof nodeDb>) =>
    (await db.getAllAsync<{ name: string }>('SELECT name FROM items WHERE deleted = 0 ORDER BY name')).map((r) => r.name);

  test('food added while the recipe bank saves is kept if the app closes right after', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'fridgechef-')), 'app.db');
    const db = nodeDb(file);
    gateConnection(db); // as the app does when the database opens
    await migrate(db);
    const saving = applyBankRows(db, Array.from({ length: 300 }, (_, i) => bankRow(i))).catch((e: Error) => e);
    // Let the save get going: its transaction is open and a few rows are in.
    for (let i = 0; i < 20; i++) await Promise.resolve();
    // The food shows as soon as this resolves.
    await addItem(db, { name: 'chicken', quantity: 1, location: 'fridge' } as Parameters<typeof addItem>[1]);
    // The page closes now: anything not committed is gone.
    db.closeSync();
    await saving;
    expect(await names(nodeDb(file))).toEqual(['chicken']);
  });

  test('a list of food added while the recipe bank saves goes in at once, between two of its batches', async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'fridgechef-')), 'app.db');
    const db = nodeDb(file);
    gateConnection(db);
    await migrate(db);
    const saving = applyBankRows(db, Array.from({ length: 300 }, (_, i) => bankRow(i))).catch((e: Error) => e);
    for (let i = 0; i < 20; i++) await Promise.resolve();
    const list = Array.from({ length: 29 }, (_, i) => ({ name: `food ${String(i).padStart(2, '0')}` }));
    await addItems(db, list as Parameters<typeof addItems>[1]);
    // It waited for the batch that was open, not for the whole save.
    const saved = await nodeDb(file).getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM bank_recipes');
    expect(saved?.n).toBeLessThan(300);
    // The page closes now: the whole list is kept.
    db.closeSync();
    await saving;
    expect(await names(nodeDb(file))).toEqual(list.map((f) => f.name));
  });

  test('a list that fails partway saves none of it', async () => {
    const db = await phone();
    const list = [{ name: 'milk' }, { name: null }, { name: 'eggs' }] as unknown as Parameters<typeof addItems>[1];
    await expect(addItems(db, list)).rejects.toThrow();
    expect(await names(db)).toEqual([]);
  });
});

describe('the gate', () => {
  test('a transaction starts after statements already running, and later statements wait for it', async () => {
    const log: string[] = [];
    let release!: () => void;
    const fake = {
      async execAsync(sql: string) {
        log.push(sql);
      },
      async runAsync(sql: string) {
        log.push(`start ${sql}`);
        if (sql === 'slow') await new Promise<void>((r) => (release = r));
        log.push(`end ${sql}`);
        return { changes: 0, lastInsertRowId: 0 };
      },
      async getAllAsync() {
        return [];
      },
      async getFirstAsync() {
        return null;
      },
    } as unknown as Parameters<typeof gateConnection>[0];
    gateConnection(fake);
    const slow = fake.runAsync('slow');
    await Promise.resolve();
    const tx = inTransaction(fake, async (t) => {
      await t.runAsync('inside');
    });
    const after = fake.runAsync('after');
    for (let i = 0; i < 10; i++) await Promise.resolve();
    expect(log).toEqual(['start slow']);
    release();
    await Promise.all([slow, tx, after]);
    expect(log).toEqual(['start slow', 'end slow', 'BEGIN', 'start inside', 'end inside', 'COMMIT', 'start after', 'end after']);
  });

  test('every transaction in the app goes through inTransaction', () => {
    const root = join(__dirname, '..');
    const files = (readdirSync(join(root, 'src'), { recursive: true }) as string[])
      .map((f) => join('src', f).split(sep).join('/'))
      .filter((f) => /\.tsx?$/.test(f));
    expect(files).toContain('src/db/transaction.ts');
    const direct = files.filter(
      (f) => f !== 'src/db/transaction.ts' && /withTransactionAsync\(|withExclusiveTransactionAsync\(|['"`]BEGIN\b/.test(readFileSync(join(root, f), 'utf8')),
    );
    expect(direct).toEqual([]);
  });
});
