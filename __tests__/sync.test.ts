// Household sync, end to end: two "phones", each with a real SQLite database
// (Node's built-in SQLite running the app's own migrations and repo functions),
// syncing through a fake server that stamps writes with its own clock like Supabase does.

import type { SQLiteDatabase } from 'expo-sqlite';
import { MIGRATIONS, migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { decideMerge, MissingTableError, syncOnce, type RemoteStore, type Table, type WireRow } from '../src/sync/engine';
import { prepareForHousehold, sqliteLocalStore } from '../src/sync/localStore';
import { nodeDb } from './support/nodeDb';
import { cookingForLabel, effectiveAllergies, isValidInviteCode, normalizeInviteCode, type Member } from '../src/domain/household';
import { amountAfterUse } from '../src/domain/inventory';
import { DEFAULT_SHARE, sharedTables, sharingSummary } from '../src/domain/sharing';
import type { Recipe } from '../src/domain/types';

/** In-memory stand-in for the Supabase tables, with a server clock. */
function fakeServer() {
  const tables: Record<Table, Map<string, WireRow>> = {
    items: new Map(),
    shopping: new Map(),
    recipes: new Map(),
    waste_log: new Map(),
    bookmarks: new Map(),
    household_people: new Map(),
    prices: new Map(),
    meals_out: new Map(),
  };
  let clock = Date.parse('2026-11-08T12:00:00.000Z');
  const remote: RemoteStore & { tables: typeof tables; offline: boolean } = {
    tables,
    offline: false,
    async upsert(table, rows) {
      if (remote.offline) throw new Error('offline');
      for (const r of rows) {
        clock += 1;
        tables[table].set(`${r.household_id}/${r.id}`, { ...r, updated_at: new Date(clock).toISOString() });
      }
    },
    async changedSince(table, hid, since, limit) {
      if (remote.offline) throw new Error('offline');
      return [...tables[table].values()]
        .filter((r) => r.household_id === hid && (r.updated_at ?? '') > since)
        .sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? ''))
        .slice(0, limit);
    },
  };
  return remote;
}

async function phone() {
  const db = nodeDb();
  await migrate(db);
  return { db, local: sqliteLocalStore(db) };
}

const HH = 'house-1';
const names = async (db: SQLiteDatabase) => (await repo.listItems(db)).map((i) => i.name).sort();

describe('local migration v4', () => {
  it('gives existing food and list items a UUID and marks them for upload', async () => {
    const db = nodeDb();
    // An install from before sync existed (schema v3) with food in it.
    for (const m of MIGRATIONS.slice(0, 3)) await db.execAsync(m);
    await db.execAsync('PRAGMA user_version = 3');
    await db.runAsync(
      "INSERT INTO items (name, category, location, count, qty_level, purchased_at, expires_at, expiry_estimated) VALUES ('milk','dairy','fridge',1,'full','2026-11-01','2026-11-08',1), ('egg','eggs','fridge',6,'full','2026-11-01','2026-11-29',1)",
    );
    await db.runAsync("INSERT INTO shopping (name, reason, checked, added_at) VALUES ('bread','',0,'2026-11-01')");
    await migrate(db);
    const rows = await db.getAllAsync<{ uid: string; dirty: number }>('SELECT uid, dirty FROM items');
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r.uid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(rows[0].uid).not.toBe(rows[1].uid);
    expect(rows.every((r) => r.dirty === 1)).toBe(true);
    expect((await db.getFirstAsync<{ uid: string }>('SELECT uid FROM shopping'))?.uid).toBeTruthy();
    expect(await names(db)).toEqual(['egg', 'milk']);
  });
});

describe('two phones in one household', () => {
  it('shares food, partial use, deletes, the shopping list, and recipes', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();

    // A had food before creating the household; B had some too. Both merge in.
    await repo.addItem(a.db, { name: 'onion', count: 2 });
    await repo.addItem(a.db, { name: 'milk' });
    await repo.addItem(b.db, { name: 'tortilla' });
    await prepareForHousehold(a.db);
    await prepareForHousehold(b.db);
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH);
    await syncOnce(a.local, server, HH);
    expect(await names(a.db)).toEqual(['milk', 'onion', 'tortilla']);
    expect(await names(b.db)).toEqual(['milk', 'onion', 'tortilla']);

    // B uses half an onion; A sees "1 + ½".
    const onionB = (await repo.listItems(b.db)).find((i) => i.name === 'onion')!;
    await repo.applyChanges(b.db, [amountAfterUse(onionB, 'half')]);
    await syncOnce(b.local, server, HH);
    await syncOnce(a.local, server, HH);
    const onionA = (await repo.listItems(a.db)).find((i) => i.name === 'onion')!;
    expect([onionA.count, onionA.qtyLevel]).toEqual([2, 'half']);

    // A finishes the milk; it disappears on B too, and deleted rows get cleaned up.
    const milkA = (await repo.listItems(a.db)).find((i) => i.name === 'milk')!;
    await repo.removeItem(a.db, milkA, 'used');
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH);
    expect(await names(b.db)).toEqual(['onion', 'tortilla']);
    expect((await b.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM items WHERE deleted = 1'))?.n).toBe(0);
    // ...and B's food report knows A used it.
    expect(await repo.wasteLog(b.db)).toEqual([expect.objectContaining({ name: 'milk', outcome: 'used' })]);

    // Shopping list: A adds, B checks it off at the store, A sees it checked.
    await repo.addToShopping(a.db, [{ name: 'eggs', reason: 'for frittata' }]);
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH);
    const eggsB = (await repo.listShopping(b.db)).find((s) => s.name === 'eggs')!;
    expect(eggsB.reason).toBe('for frittata');
    await repo.setShoppingChecked(b.db, eggsB.id, true);
    await syncOnce(b.local, server, HH);
    await syncOnce(a.local, server, HH);
    expect((await repo.listShopping(a.db)).find((s) => s.name === 'eggs')?.checked).toBe(true);

    // Recipes saved on one phone show up on the other.
    await repo.saveRecipe(b.db, {
      id: 'web-x-tacos', title: 'Tacos', minutes: 20, kind: 'recipe', tags: [], steps: ['Cook.'],
      ingredients: [{ name: 'tortilla', use: 'some' }], sourceUrl: 'https://example.com/tacos',
    });
    await syncOnce(b.local, server, HH);
    await syncOnce(a.local, server, HH);
    expect((await repo.listSavedRecipes(a.db)).map((r) => r.title)).toEqual(['Tacos']);
  });

  it('the edit that reaches the server last wins, and both phones end up the same', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    await repo.addItem(a.db, { name: 'cheese', count: 3 });
    await prepareForHousehold(a.db);
    await syncOnce(a.local, server, HH);
    await prepareForHousehold(b.db);
    await syncOnce(b.local, server, HH);

    // Both edit the same cheese while offline.
    const ca = (await repo.listItems(a.db))[0];
    const cb = (await repo.listItems(b.db))[0];
    await repo.updateItem(a.db, ca.id, { count: 1 });
    await repo.updateItem(b.db, cb.id, { count: 2 });
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH); // B uploads last
    await syncOnce(a.local, server, HH);
    expect((await repo.listItems(a.db))[0].count).toBe(2);
    expect((await repo.listItems(b.db))[0].count).toBe(2);
  });

  it('keeps working offline and catches up later without losing edits', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    await prepareForHousehold(a.db);
    await prepareForHousehold(b.db);
    server.offline = true;
    await repo.addItem(a.db, { name: 'salmon' });
    await expect(syncOnce(a.local, server, HH)).rejects.toThrow('offline');
    expect(await names(a.db)).toEqual(['salmon']); // still on the phone, still marked for upload
    server.offline = false;
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH);
    expect(await names(b.db)).toEqual(['salmon']);
  });

  it('an edit made during an upload is not marked as uploaded', async () => {
    const server = fakeServer();
    const a = await phone();
    await repo.addItem(a.db, { name: 'lemon' });
    await prepareForHousehold(a.db);
    const pending = await a.local.pending('items', HH);
    // The user edits the lemon after we read it but before the upload finishes.
    const lemon = (await repo.listItems(a.db))[0];
    await new Promise((r) => setTimeout(r, 2));
    await repo.updateItem(a.db, lemon.id, { count: 4 });
    await server.upsert('items', pending.map((p) => p.row));
    await a.local.markClean('items', pending.map((p) => ({ id: p.row.id, stamp: p.stamp })));
    expect((await a.local.pending('items', HH)).map((p) => p.row.count)).toEqual([4]);
  });
});

describe('merge rules', () => {
  it('never overwrites an unsent local edit', () => {
    expect(decideMerge({ dirty: true }, { deleted: false })).toBe('skip');
    expect(decideMerge({ dirty: true }, { deleted: true })).toBe('skip');
    expect(decideMerge({ dirty: false }, { deleted: false })).toBe('update');
    expect(decideMerge({ dirty: false }, { deleted: true })).toBe('delete');
    expect(decideMerge(undefined, { deleted: false })).toBe('insert');
    expect(decideMerge(undefined, { deleted: true })).toBe('skip');
  });
});

describe('cooking for: whose allergies count', () => {
  const members: Member[] = [
    { userId: 'me', displayName: 'Jay', allergies: ['shellfish'] },
    { userId: 'sam', displayName: 'Sam', allergies: ['Peanuts', 'dairy'] },
    { userId: 'kai', displayName: 'Kai', allergies: ['gluten'] },
  ];
  const mine = ['shellfish'];
  it('everyone (default) combines all allergies', () => {
    expect(effectiveAllergies(mine, members, undefined, 'me').sort()).toEqual(['dairy', 'gluten', 'peanuts', 'shellfish']);
    expect(effectiveAllergies(mine, members, 'everyone', 'me').sort()).toEqual(['dairy', 'gluten', 'peanuts', 'shellfish']);
  });
  it('just me uses only mine', () => {
    expect(effectiveAllergies(mine, members, 'me', 'me')).toEqual(['shellfish']);
  });
  it('specific people adds theirs to mine', () => {
    expect(effectiveAllergies(mine, members, ['kai'], 'me').sort()).toEqual(['gluten', 'shellfish']);
    expect(cookingForLabel(['kai'], members, 'me')).toBe('Me + Kai');
  });
  it('works without a household', () => {
    expect(effectiveAllergies(mine, [], 'everyone', undefined)).toEqual(['shellfish']);
  });
});

describe('invite codes', () => {
  it('accepts what people type', () => {
    expect(normalizeInviteCode(' k7q-2mx ')).toBe('K7Q2MX');
    expect(isValidInviteCode('k7q 2mx')).toBe(true);
    expect(isValidInviteCode('abc')).toBe(false);
  });
});

describe('food report details', () => {
  it('shares where tossed food was, its date, how much was left and why', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    await repo.addItem(a.db, { name: 'spinach', location: 'fridge', count: 1, qtyLevel: 'half', expiresAt: '2026-11-20', opened: true });
    const spinach = (await repo.listItems(a.db))[0];
    const uid = await repo.removeItem(a.db, spinach, 'tossed');
    await repo.setTossReason(a.db, [uid], 'forgot');
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH);
    const entry = { name: 'spinach', outcome: 'tossed', location: 'fridge', opened: true, expiresAt: '2026-11-20', count: 1, qtyLevel: 'half', reason: 'forgot' };
    expect(await repo.wasteLog(a.db)).toEqual([expect.objectContaining(entry)]);
    expect(await repo.wasteLog(b.db)).toEqual([expect.objectContaining(entry)]);

    // B changes the answer; A gets it.
    const uidB = (await b.db.getFirstAsync<{ uid: string }>('SELECT uid FROM waste_log'))!.uid;
    expect(uidB).toBe(uid);
    await repo.setTossReason(b.db, [uid], 'went-bad');
    await syncOnce(b.local, server, HH);
    await syncOnce(a.local, server, HH);
    expect((await repo.wasteLog(a.db))[0].reason).toBe('went-bad');
  });

  it('never sends a value the household database would refuse', async () => {
    const server = fakeServer();
    const a = await phone();
    await repo.addItem(a.db, { name: 'milk', expiresAt: '2026-11-20' });
    const uid = await repo.removeItem(a.db, (await repo.listItems(a.db))[0], 'tossed');
    // Junk that reached this phone some other way (an item synced from an old or odd phone).
    await a.db.runAsync(
      "UPDATE waste_log SET location = 'garage', qty_level = 'lots', count = -2, expires_at = 'soon', reason = ? WHERE uid = ?",
      'x'.repeat(40),
      uid,
    );
    await syncOnce(a.local, server, HH);
    expect([...server.tables.waste_log.values()][0]).toMatchObject({
      name: 'milk',
      location: null,
      qty_level: null,
      count: null,
      expires_at: null,
      reason: null,
    });
  });

  it('a reason only goes on tossed food', async () => {
    const a = await phone();
    await repo.addItem(a.db, { name: 'milk' });
    const uid = await repo.removeItem(a.db, (await repo.listItems(a.db))[0], 'used');
    await repo.setTossReason(a.db, [uid], 'forgot');
    expect((await repo.wasteLog(a.db))[0].reason).toBeUndefined();
  });

  it('keeps them on the phone when the household database has no columns for them', async () => {
    const server = fakeServer();
    const a = await phone();
    await repo.addItem(a.db, { name: 'milk', location: 'fridge', expiresAt: '2026-11-20' });
    await repo.removeItem(a.db, (await repo.listItems(a.db))[0], 'tossed');
    const upsert = server.upsert.bind(server);
    // A server without 0021: it stores the row without the details.
    server.upsert = (t, rows) =>
      upsert(
        t,
        t === 'waste_log' ? rows.map(({ location: _l, opened: _o, expires_at: _e, count: _c, qty_level: _q, reason: _r, ...r }) => r) : rows,
      );
    await syncOnce(a.local, server, HH);
    await syncOnce(a.local, server, HH);
    expect([...server.tables.waste_log.values()][0]).not.toHaveProperty('location');
    expect(await repo.wasteLog(a.db)).toEqual([expect.objectContaining({ name: 'milk', location: 'fridge', expiresAt: '2026-11-20' })]);

    // Another phone gets the entry without details.
    const b = await phone();
    await syncOnce(b.local, server, HH);
    expect(await repo.wasteLog(b.db)).toEqual([{ name: 'milk', outcome: 'tossed', loggedAt: expect.any(String) }]);
  });
});

describe('household database not updated yet', () => {
  it('skips a table the server does not have and uploads it later', async () => {
    const server = fakeServer();
    const a = await phone();
    await repo.addItem(a.db, { name: 'milk' });
    const milk = (await repo.listItems(a.db))[0];
    await repo.removeItem(a.db, milk, 'tossed');
    const upsert = server.upsert.bind(server);
    const changed = server.changedSince.bind(server);
    server.upsert = async (t, rows) => {
      if (t === 'waste_log') throw new MissingTableError('relation "public.waste_log" does not exist');
      return upsert(t, rows);
    };
    server.changedSince = async (t, ...rest) => {
      if (t === 'waste_log') throw new MissingTableError('relation "public.waste_log" does not exist');
      return changed(t, ...rest);
    };
    await syncOnce(a.local, server, HH); // no error
    expect(server.tables.items.size).toBe(1);
    expect(server.tables.waste_log.size).toBe(0);
    server.upsert = upsert;
    server.changedSince = changed;
    await syncOnce(a.local, server, HH);
    expect([...server.tables.waste_log.values()][0]).toMatchObject({ name: 'milk', outcome: 'tossed' });
  });
});

describe('choosing what to share', () => {
  const recipe = (id: string, extra: Partial<Recipe> = {}): Recipe => ({
    id, title: id, minutes: 10, kind: 'recipe', tags: [], steps: ['Cook.'], ingredients: [{ name: 'egg', use: 'some' }], ...extra,
  });
  const bookmarked = async (db: SQLiteDatabase) => (await repo.listMarks(db)).filter((m) => m.bookmarked).map((m) => m.recipeId);
  const liked = async (db: SQLiteDatabase) => (await repo.listMarks(db)).filter((m) => m.liked).map((m) => m.recipeId);

  it('defaults to sharing everything except the Want to cook list', () => {
    expect(sharedTables(undefined)).toEqual(['items', 'prices', 'meals_out', 'shopping', 'recipes', 'waste_log']);
    expect(sharedTables({ bookmarks: true, food: false })).toEqual(['shopping', 'recipes', 'waste_log', 'bookmarks']);
    expect(DEFAULT_SHARE.bookmarks).toBe(false);
    expect(sharingSummary(undefined)).toBe('Sharing my food, shopping list, saved recipes and food history');
    expect(sharingSummary({ food: false, shopping: false, recipes: false, history: false })).toBe('Sharing nothing');
    expect(sharingSummary({ bookmarks: true })).toBe('Sharing everything');
    expect(sharingSummary({ food: false, recipes: false, history: false })).toBe('Sharing shopping list');
  });

  it('shares bookmarks both ways, including removals, and never likes', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    const both = sharedTables({ bookmarks: true });
    await prepareForHousehold(a.db);
    await prepareForHousehold(b.db);

    // A bookmarks one recipe, likes another, and bookmarks + likes a third.
    await repo.setMark(a.db, recipe('grilled-cheese'), { bookmarked: true });
    await repo.setMark(a.db, recipe('pancakes'), { liked: true });
    await repo.setMark(a.db, recipe('tacos'), { bookmarked: true, liked: true });
    await syncOnce(a.local, server, HH, both);
    await syncOnce(b.local, server, HH, both);
    expect((await bookmarked(b.db)).sort()).toEqual(['grilled-cheese', 'tacos']);
    expect(await liked(b.db)).toEqual([]);
    expect([...server.tables.bookmarks.values()].map((r) => r.id).sort()).toEqual(['grilled-cheese', 'tacos']);

    // B takes tacos off the list; A's like on tacos stays.
    await repo.setMark(b.db, recipe('tacos'), { bookmarked: false });
    await syncOnce(b.local, server, HH, both);
    await syncOnce(a.local, server, HH, both);
    expect(await bookmarked(a.db)).toEqual(['grilled-cheese']);
    expect((await liked(a.db)).sort()).toEqual(['pancakes', 'tacos']);
    // B's now-empty row is cleaned up once the removal is sent.
    expect((await b.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM recipe_marks WHERE recipe_id = ?', 'tacos'))?.n).toBe(0);

    // Bookmarking it again brings it back for both.
    await repo.setMark(a.db, recipe('tacos'), { bookmarked: true });
    await syncOnce(a.local, server, HH, both);
    await syncOnce(b.local, server, HH, both);
    expect((await bookmarked(b.db)).sort()).toEqual(['grilled-cheese', 'tacos']);

    // Liking doesn't upload anything.
    const before = server.tables.bookmarks.get(`${HH}/grilled-cheese`)?.updated_at;
    await repo.setMark(a.db, recipe('grilled-cheese'), { liked: true });
    expect(await a.local.pending('bookmarks', HH)).toEqual([]);
    await syncOnce(a.local, server, HH, both);
    expect(server.tables.bookmarks.get(`${HH}/grilled-cheese`)?.updated_at).toBe(before);
  });

  it('removes a shared bookmark when its saved recipe is deleted', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    const both = sharedTables({ bookmarks: true });
    const r = recipe('web-1', { source: 'web', title: 'Soup' });
    await repo.saveRecipe(a.db, r);
    await repo.setMark(a.db, r, { bookmarked: true });
    await syncOnce(a.local, server, HH, both);
    await syncOnce(b.local, server, HH, both);
    expect(await bookmarked(b.db)).toEqual(['web-1']);

    await repo.deleteRecipe(a.db, 'web-1');
    await syncOnce(a.local, server, HH, both);
    await syncOnce(b.local, server, HH, both);
    expect(await bookmarked(b.db)).toEqual([]);
    expect(await repo.listSavedRecipes(b.db)).toEqual([]);
  });

  it("keeps something you don't share on your phone, and doesn't bring in the household's", async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    const bTables = sharedTables({ food: false }); // B shares the list but not food
    await repo.addItem(a.db, { name: 'milk' });
    await repo.addItem(b.db, { name: 'secret chocolate' });
    await repo.setMark(b.db, recipe('pancakes'), { bookmarked: true }); // bookmarks are off by default
    await prepareForHousehold(a.db);
    await prepareForHousehold(b.db);
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH, bTables);
    await syncOnce(a.local, server, HH, sharedTables(undefined));
    expect(await names(a.db)).toEqual(['milk']);
    expect(await names(b.db)).toEqual(['secret chocolate']);
    expect(server.tables.bookmarks.size).toBe(0);

    // Shared things still flow for B.
    await repo.addToShopping(a.db, [{ name: 'bread' }]);
    await syncOnce(a.local, server, HH, sharedTables(undefined));
    await syncOnce(b.local, server, HH, bTables);
    expect((await repo.listShopping(b.db)).map((s) => s.name)).toEqual(['bread']);

    // B starts sharing food and bookmarks: what's on B's phone goes up, and B gets the household's.
    await prepareForHousehold(b.db, ['items', 'bookmarks']);
    await syncOnce(b.local, server, HH, sharedTables({ bookmarks: true }));
    await syncOnce(a.local, server, HH, sharedTables({ bookmarks: true }));
    expect(await names(b.db)).toEqual(['milk', 'secret chocolate']);
    expect(await names(a.db)).toEqual(['milk', 'secret chocolate']);
    expect(await bookmarked(a.db)).toEqual(['pancakes']);
  });

  it("reports a shared table the household database doesn't have yet", async () => {
    const server = fakeServer();
    const a = await phone();
    const changed = server.changedSince.bind(server);
    server.upsert = async (t) => {
      if (t === 'bookmarks') throw new MissingTableError('Could not find the table public.bookmarks in the schema cache');
    };
    server.changedSince = async (t, ...rest) => {
      if (t === 'bookmarks') throw new MissingTableError('Could not find the table public.bookmarks in the schema cache');
      return changed(t, ...rest);
    };
    await repo.setMark(a.db, recipe('pancakes'), { bookmarked: true });
    const r = await syncOnce(a.local, server, HH, sharedTables({ bookmarks: true }));
    expect(r.missing).toEqual(['bookmarks']);
    expect((await a.local.pending('bookmarks', HH)).map((p) => p.row.id)).toEqual(['pancakes']); // waits to upload
  });
});

describe('repairing a database a test build left behind', () => {
  it('adds what was skipped and moves old Cook later bookmarks over', async () => {
    const db = nodeDb();
    // A browser that opened a test build of the first Cook later version:
    // its own v7 (a bookmarks table) ran instead of this app's v7 (shopping.store).
    for (const m of MIGRATIONS.slice(0, 6)) await db.execAsync(m);
    await db.execAsync(`CREATE TABLE bookmarks (recipe_id TEXT PRIMARY KEY NOT NULL, added_at TEXT NOT NULL);
      INSERT INTO bookmarks VALUES ('grilled-cheese', '2026-12-12T18:00:00.000Z');
      PRAGMA user_version = 7;`);

    await migrate(db);

    await repo.addToShopping(db, [{ name: 'curry sauce', store: 'trader-joes' }]);
    expect((await repo.listShopping(db)).map((s) => s.name)).toEqual(['curry sauce']);
    expect((await repo.listMarks(db)).map((m) => [m.recipeId, m.bookmarked])).toEqual([['grilled-cheese', true]]);
    expect(await db.getFirstAsync("SELECT name FROM sqlite_master WHERE name = 'bookmarks'")).toBeNull();
    // Safe to run again.
    await migrate(db);
    expect((await repo.listMarks(db)).length).toBe(1);
  });

  it('leaves a normal database as it was', async () => {
    const db = nodeDb();
    await migrate(db);
    const v = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(v?.user_version).toBe(MIGRATIONS.length);
    await migrate(db);
    const cols = (await db.getAllAsync<{ name: string }>('PRAGMA table_info(recipe_marks)')).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['updated_at', 'dirty']));
  });
});
