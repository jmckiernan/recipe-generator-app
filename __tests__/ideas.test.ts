// Your own recipes and ideas, bookmarks ("want to cook"), and likes feeding the taste profile.

import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { buildUserRecipe, draftFrom, EMPTY_DRAFT, isIdea, minutesLabel, parseSteps, parseUserIngredients } from '../src/domain/userRecipe';
import { buildTaste, LIKE_STARS, tasteScore, withLikes } from '../src/domain/taste';
import { suggest } from '../src/domain/matcher';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import { amountFor } from '../src/data/amounts';
import { nameForAmount } from '../src/domain/scale';
import type { InventoryItem, Profile, Rating, Recipe, RecipeMark } from '../src/domain/types';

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

const profile: Profile = {
  likes: [],
  dislikes: [],
  allergies: [],
  staples: DEFAULT_STAPLES,
  favoriteRestaurants: [],
  favoriteSites: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
};

const NOW = new Date('2026-12-12T12:00:00Z');

describe('adding your own recipe or idea', () => {
  test('just a name is an idea: no steps, unknown time, saved as yours', () => {
    const r = buildUserRecipe({ ...EMPTY_DRAFT, title: '  Avocado toast   with pickled onions ' }, undefined, NOW);
    expect(r.title).toBe('Avocado toast with pickled onions');
    expect(r.id).toMatch(/^user-avocado-toast-with-pickled-onions-/);
    expect(r.source).toBe('user');
    expect(r.ingredients).toEqual([]);
    expect(isIdea(r)).toBe(true);
    expect(r.minutes).toBe(0);
    expect(minutesLabel(r)).toBe('');
    expect(r.notes).toBeUndefined();
  });

  test('ingredients typed on one line with commas become separate ingredients', () => {
    const ings = parseUserIngredients('sourdough bread, avocado and pickled red onions');
    expect(ings.map((i) => i.name)).toEqual(['sourdough bread', 'avocado', 'pickled red onion']);
  });

  test('a food with "and" in its name stays one food on a one-line list', () => {
    expect(parseUserIngredients('milk, half and half and eggs').map((i) => i.name)).toEqual(['milk', 'half and half', 'egg']);
    expect(parseUserIngredients('mac and cheese, hot dogs').map((i) => i.name)).toEqual(['mac and cheese', 'hot dog']);
    expect(parseUserIngredients('salt and pepper, hot sauce').map((i) => i.name)).toEqual(['salt', 'pepper', 'hot sauce']);
  });

  test('one ingredient per line keeps the amount you wrote', () => {
    const ings = parseUserIngredients('- 2 slices sourdough\n1 avocado\n¼ cup pickled red onion\nflaky salt (optional)');
    expect(ings).toEqual([
      expect.objectContaining({ name: 'sourdough', amount: '2 slices' }),
      expect.objectContaining({ name: 'avocado', amount: '1' }),
      expect.objectContaining({ name: 'pickled red onion', amount: '¼ cup', use: 'some' }),
      expect.objectContaining({ name: 'flaky salt', optional: true }),
    ]);
  });

  test('steps drop their numbering; two or more steps make it a real recipe', () => {
    expect(parseSteps('1. Toast the bread\n2) Mash the avocado\n\nStep 3: Top with onions')).toEqual([
      'Toast the bread',
      'Mash the avocado',
      'Top with onions',
    ]);
    const r = buildUserRecipe(
      { ...EMPTY_DRAFT, title: 'Toast', steps: 'Toast\nTop', minutes: '10', servings: '1', notes: 'Café on 5th' },
      undefined,
      NOW,
    );
    expect(r.kind).toBe('recipe');
    expect(r.minutes).toBe(10);
    expect(minutesLabel(r)).toBe('10 min');
    expect(r.servings).toBe(1);
    expect(r.notes).toBe('Café on 5th');
  });

  test('editing keeps the id, and unchanged ingredients keep their details', () => {
    const original: Recipe = {
      id: 'user-toast-abc',
      title: 'Toast',
      minutes: 0,
      kind: 'assembly',
      tags: ['breakfast'],
      cuisine: 'American',
      ingredients: [{ name: 'bread', use: 'half', amount: '2 slices' }],
      steps: [],
      source: 'user',
    };
    const d = draftFrom(original);
    const edited = buildUserRecipe({ ...d, steps: 'Toast it\nButter it' }, original, NOW);
    expect(edited.id).toBe('user-toast-abc');
    expect(edited.ingredients).toBe(original.ingredients);
    expect(edited.tags).toEqual(['breakfast']);
    expect(edited.cuisine).toBe('American');
    expect(edited.kind).toBe('recipe');
    // Changing the ingredients re-reads them.
    const changed = buildUserRecipe({ ...d, ingredients: 'bread\nbutter' }, original, NOW);
    expect(changed.ingredients.map((i) => i.name)).toEqual(['bread', 'butter']);
  });

  test('an AI-written recipe without an id gets a new one', () => {
    const ai: Recipe = { id: '', title: 'Toast', minutes: 5, kind: 'assembly', tags: [], ingredients: [], steps: ['Toast'], source: 'user' };
    expect(buildUserRecipe(draftFrom(ai), ai, NOW).id).toMatch(/^user-toast-/);
  });

  test('an idea with no ingredients is never suggested for tonight', () => {
    const idea = buildUserRecipe({ ...EMPTY_DRAFT, title: 'Avocado toast' }, undefined, NOW);
    const fridge: InventoryItem[] = [
      {
        id: 1,
        name: 'avocado',
        category: 'produce',
        location: 'fridge',
        count: 1,
        qtyLevel: 'full',
        purchasedAt: '2026-12-10',
        expiresAt: '2026-12-20',
        expiryEstimated: true,
      },
    ];
    expect(suggest([idea], fridge, profile, [], { canBuy: 3 }, NOW)).toEqual([]);
  });
});

describe('likes build your taste profile; bookmarks do not', () => {
  const mark = (over: Partial<RecipeMark>): RecipeMark => ({
    recipeId: 'r1',
    bookmarked: false,
    liked: false,
    tags: ['breakfast'],
    ingredients: ['avocado', 'pickled red onion'],
    markedAt: NOW.toISOString(),
    ...over,
  });

  test('a like counts like a 4½-star rating', () => {
    const ratings: Rating[] = [{ recipeId: 'x', stars: 2, tags: ['soup'], ingredients: ['leek'] }];
    const merged = withLikes(ratings, [mark({ liked: true }), mark({ recipeId: 'r2', bookmarked: true })]);
    expect(merged).toHaveLength(2);
    expect(merged[1]).toEqual({ recipeId: 'r1', stars: LIKE_STARS, tags: ['breakfast'], ingredients: ['avocado', 'pickled red onion'] });
    // No likes: the same array back.
    expect(withLikes(ratings, [mark({ bookmarked: true })])).toBe(ratings);
  });

  test('liking a dish lifts similar recipes', () => {
    const similar: Recipe = {
      id: 's',
      title: 'Avocado egg toast',
      minutes: 10,
      kind: 'assembly',
      tags: ['breakfast'],
      ingredients: [{ name: 'avocado', use: 'all' }],
      steps: [],
    };
    const before = tasteScore(similar, buildTaste(profile, []));
    const afterBookmark = tasteScore(similar, buildTaste(profile, withLikes([], [mark({ bookmarked: true })])));
    const afterLike = tasteScore(similar, buildTaste(profile, withLikes([], [mark({ liked: true })])));
    expect(afterBookmark).toBe(before);
    expect(afterLike).toBeGreaterThan(before);
  });
});

describe('bookmarks and likes in the database', () => {
  const recipe: Recipe = {
    id: 'user-avocado-toast',
    title: 'Avocado toast with pickled onions',
    minutes: 0,
    kind: 'assembly',
    tags: [],
    ingredients: [{ name: 'avocado', use: 'all' }],
    steps: [],
    source: 'user',
  };

  test('bookmark and like are set separately and stay independent', async () => {
    const db = nodeDb();
    await migrate(db);
    await repo.setMark(db, recipe, { bookmarked: true });
    expect(await repo.listMarks(db)).toEqual([
      expect.objectContaining({ recipeId: recipe.id, bookmarked: true, liked: false, ingredients: ['avocado'] }),
    ]);
    await repo.setMark(db, recipe, { liked: true });
    expect(await repo.listMarks(db)).toEqual([expect.objectContaining({ bookmarked: true, liked: true })]);
    await repo.setMark(db, recipe, { bookmarked: false });
    expect(await repo.listMarks(db)).toEqual([expect.objectContaining({ bookmarked: false, liked: true })]);
    await repo.setMark(db, recipe, { liked: false });
    expect(await repo.listMarks(db)).toEqual([]);
  });

  test('deleting your recipe removes it and its marks and rating', async () => {
    const db = nodeDb();
    await migrate(db);
    await repo.saveRecipe(db, recipe);
    await repo.setMark(db, recipe, { bookmarked: true, liked: true });
    await repo.rateRecipe(db, recipe, 5);
    await repo.deleteRecipe(db, recipe.id);
    expect(await repo.listSavedRecipes(db)).toEqual([]);
    expect(await repo.listMarks(db)).toEqual([]);
    expect(await repo.listRatings(db)).toEqual([]);
  });
});

describe('default amounts', () => {
  test('an ingredient that is its own unit is not named twice ("1 avocado", not "1 avocado avocado")', () => {
    expect(amountFor('user-x', 'avocado', 2)).toBe('1');
    expect(`${amountFor('user-x', 'egg', 2)} ${nameForAmount(amountFor('user-x', 'egg', 2), 'egg')}`).toBe('2 eggs');
    expect(amountFor('user-x', 'spinach', 2)).toBe('2 cups');
  });

  test('a name every object has is no table entry: no amount, not "¼ undefined"', () => {
    for (const name of ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']) {
      expect([name, amountFor('user-x', name, 2)]).toEqual([name, undefined]);
      expect([name, amountFor(name, 'egg', 2)]).toEqual([name, '2']);
    }
    expect(amountFor('grilled-cheese', 'butter', 2)).toBe('1 tbsp');
  });
});
