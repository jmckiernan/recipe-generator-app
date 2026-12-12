// "Cook later" bookmarks: the list logic, and storage through the app's own
// migrations and repo functions on Node's built-in SQLite.

import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { MIGRATIONS, migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { cookLaterList, missingLabel } from '../src/domain/bookmarks';
import { categorize } from '../src/domain/shelfLife';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Recipe } from '../src/domain/types';

const TODAY = new Date('2026-12-12T12:00:00');

type Param = string | number | null;
function nodeDb(): SQLiteDatabase {
  const d = new DatabaseSync(':memory:');
  const args = (p: unknown[]): Param[] => (p.length === 1 && Array.isArray(p[0]) ? (p[0] as Param[]) : (p as Param[]));
  const db = {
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
  };
  return db as unknown as SQLiteDatabase;
}

let nextId = 1;
function item(name: string, daysLeft = 5): InventoryItem {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + daysLeft);
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-10',
    expiresAt: d.toISOString().slice(0, 10),
    expiryEstimated: true,
  };
}

function recipe(id: string, ingredients: string[], extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: id,
    minutes: 20,
    kind: 'recipe',
    tags: [],
    ingredients: ingredients.map((name) => ({ name })),
    steps: ['Cook it.'],
    ...extra,
  };
}

describe('cookLaterList', () => {
  const omelet = recipe('omelet', ['egg', 'salt', 'cheddar cheese']);
  const pasta = recipe('pasta', ['pasta', 'tomato', 'garlic', 'basil']);
  const pbj = recipe('pbj', ['bread', 'peanut butter', 'jam']);
  const all = [omelet, pasta, pbj];
  const find = (id: string) => all.find((r) => r.id === id);
  const fridge = [item('egg'), item('cheddar cheese'), item('pasta'), item('bread'), item('peanut butter'), item('jam')];

  it('puts what you can make now first, keeping bookmark order otherwise', () => {
    const list = cookLaterList(['pasta', 'omelet', 'pbj'], find, fridge, DEFAULT_STAPLES, [], TODAY);
    expect(list.map((e) => e.recipe.id)).toEqual(['omelet', 'pbj', 'pasta']);
    expect(list[0].missing).toEqual([]);
    expect(list[2].missing).toEqual(expect.arrayContaining(['tomato', 'basil']));
  });

  it('does not count staples or expired food as missing / on hand', () => {
    const list = cookLaterList(['omelet'], find, [item('egg', -1), item('cheddar cheese')], DEFAULT_STAPLES, [], TODAY);
    // salt is a staple; the egg has gone off.
    expect(list[0].missing).toEqual(['egg']);
  });

  it('skips bookmarks whose recipe is gone', () => {
    expect(cookLaterList(['deleted', 'pbj'], find, fridge, DEFAULT_STAPLES, [], TODAY).map((e) => e.recipe.id)).toEqual(['pbj']);
  });

  it('flags recipes with an allergen and sorts them last', () => {
    const list = cookLaterList(['pbj', 'omelet'], find, fridge, DEFAULT_STAPLES, ['peanut'], TODAY);
    expect(list.map((e) => [e.recipe.id, e.unsafe])).toEqual([
      ['omelet', false],
      ['pbj', true],
    ]);
  });
});

describe('missingLabel', () => {
  it('reads naturally', () => {
    expect(missingLabel([])).toBe('Ready now');
    expect(missingLabel(['eggs'])).toBe('Need eggs');
    expect(missingLabel(['eggs', 'milk'])).toBe('Need 2: eggs, milk');
    expect(missingLabel(['a', 'b', 'c', 'd'])).toBe('Need 4: a, b, c, …');
  });
});

describe('bookmark storage', () => {
  it('adds, lists newest first, ignores repeats, and removes', async () => {
    const db = nodeDb();
    await migrate(db);
    const a = recipe('builtin-a', ['egg'], { source: 'builtin' });
    const b = recipe('builtin-b', ['egg'], { source: 'builtin' });
    await repo.setBookmarked(db, a, true);
    await new Promise((r) => setTimeout(r, 5));
    await repo.setBookmarked(db, b, true);
    await repo.setBookmarked(db, a, true); // already there: keeps its place
    expect(await repo.listBookmarks(db)).toEqual(['builtin-b', 'builtin-a']);
    await repo.setBookmarked(db, b, false);
    expect(await repo.listBookmarks(db)).toEqual(['builtin-a']);
    // Bookmarked again: back at the top.
    await new Promise((r) => setTimeout(r, 5));
    await repo.setBookmarked(db, b, true);
    expect(await repo.listBookmarks(db)).toEqual(['builtin-b', 'builtin-a']);
  });

  it('saves an unsaved AI idea when it is bookmarked, so it survives a restart', async () => {
    const db = nodeDb();
    await migrate(db);
    const idea = recipe('ai-123', ['tofu', 'rice'], { source: 'ai', title: 'Crispy tofu bowl' });
    await repo.setBookmarked(db, idea, true);
    expect((await repo.listSavedRecipes(db)).map((r) => r.title)).toEqual(['Crispy tofu bowl']);
    expect(await repo.listBookmarks(db)).toEqual(['ai-123']);
  });

  it('upgrades an existing install without touching its data', async () => {
    const db = nodeDb();
    for (const m of MIGRATIONS.slice(0, 6)) await db.execAsync(m);
    await db.execAsync('PRAGMA user_version = 6');
    await repo.addItem(db, { name: 'milk' });
    await migrate(db);
    expect((await repo.listItems(db)).map((i) => i.name)).toEqual(['milk']);
    expect(await repo.listBookmarks(db)).toEqual([]);
  });

  it('keeps bookmarks made before they could be shared, ready to upload', async () => {
    const db = nodeDb();
    for (const m of MIGRATIONS.slice(0, 7)) await db.execAsync(m);
    await db.execAsync('PRAGMA user_version = 7');
    await db.runAsync("INSERT INTO bookmarks (recipe_id, added_at) VALUES ('grilled-cheese', '2026-12-01T00:00:00Z')");
    await migrate(db);
    expect(await repo.listBookmarks(db)).toEqual(['grilled-cheese']);
    expect((await db.getFirstAsync<{ dirty: number }>('SELECT dirty FROM bookmarks'))?.dirty).toBe(1);
  });
});
