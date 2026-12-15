// Collections you make yourself: stored on the device (db/userCollections), shown next
// to the built-in ones (domain/userCollections), and the built-in ones stay as they are.

import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import {
  createUserCollection,
  deleteUserCollection,
  listUserCollections,
  setInCollection,
  updateUserCollection,
} from '../src/db/userCollections';
import {
  buildUserCollections,
  cleanCollectionFields,
  collectionIdeasRequest,
  collectionsWith,
  DEFAULT_COLLECTION_ICON,
  MAX_COLLECTION_NAME,
  type UserCollection,
} from '../src/domain/userCollections';
import { buildCollections, sortEntries, type CollectionSort } from '../src/domain/collections';
import { setLanguage, t } from '../src/i18n';
import { categorize } from '../src/domain/shelfLife';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Recipe } from '../src/domain/types';
import { nodeDb } from './support/nodeDb';

const TODAY = new Date('2026-12-15T12:00:00Z');

function recipe(id: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: id,
    minutes: 30,
    kind: 'recipe',
    tags: [],
    ingredients: [{ name: 'chicken breast', use: 'all' }],
    steps: ['Cook.'],
    source: 'bank',
    ...extra,
  };
}

function item(name: string): InventoryItem {
  return {
    id: Math.floor(Math.random() * 1e9),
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

function mine(recipeIds: string[], extra: Partial<UserCollection> = {}): UserCollection {
  return { id: 'c1', name: 'Sunday dinners', icon: '🍲', note: 'Slow and cozy', createdAt: '2026-12-01', recipeIds, ...extra };
}

const input = (recipes: Recipe[], extra: { allergies?: string[]; inventory?: InventoryItem[] } = {}) => {
  const byId = new Map(recipes.map((r) => [r.id, r]));
  return {
    findRecipe: (id: string) => byId.get(id),
    inventory: extra.inventory ?? [],
    staples: DEFAULT_STAPLES,
    allergies: extra.allergies ?? [],
    expiryWarnDays: 3,
    today: TODAY,
  };
};

afterEach(() => setLanguage('en'));

describe('your collections, as the Collections screen shows them', () => {
  test('in the order you added them, newest first, marked as yours', () => {
    const [c] = buildUserCollections([mine(['b', 'a'])], input([recipe('a'), recipe('b')]));
    expect(c.entries.map((e) => e.recipe.id)).toEqual(['b', 'a']);
    expect(c).toMatchObject({ id: 'c1', title: 'Sunday dinners', blurb: 'Slow and cozy', icon: '🍲', mine: true });
  });

  test('a recipe that no longer exists is left out, and one added twice shows once', () => {
    const [c] = buildUserCollections([mine(['gone', 'a', 'a'])], input([recipe('a')]));
    expect(c.entries.map((e) => e.recipe.id)).toEqual(['a']);
  });

  test('an empty collection is still there, with nothing to make', () => {
    const [c] = buildUserCollections([mine([])], input([]));
    expect(c.entries).toEqual([]);
    expect(c.canMakeNow).toBe(0);
  });

  test('no icon saved: the default one', () => {
    const [c] = buildUserCollections([mine([], { icon: '' })], input([]));
    expect(c.icon).toBe(DEFAULT_COLLECTION_ICON);
  });

  test('one with an allergen stays, goes last, says so and never counts as makeable', () => {
    const nutty = recipe('satay', { ingredients: [{ name: 'chicken breast', use: 'all' }, { name: 'peanut butter', use: 'some' }] });
    const plain = recipe('roast');
    const [c] = buildUserCollections(
      [mine(['satay', 'roast'])],
      input([nutty, plain], { allergies: ['peanuts'], inventory: [item('chicken breast'), item('peanut butter')] }),
    );
    expect(c.entries.map((e) => [e.recipe.id, !!e.unsafe, e.canMake])).toEqual([
      ['roast', false, true],
      ['satay', true, false],
    ]);
    expect(c.canMakeNow).toBe(1);
  });

  test('whatever the sort, an allergen recipe stays last', () => {
    const [c] = buildUserCollections(
      [mine(['aaa', 'zzz'])],
      input([recipe('aaa', { minutes: 5, ingredients: [{ name: 'shrimp', use: 'all' }] }), recipe('zzz', { minutes: 50 })], {
        allergies: ['shellfish'],
      }),
    );
    for (const by of ['default', 'can-make', 'quickest', 'az'] as CollectionSort[]) {
      expect(sortEntries(c.entries, by).map((e) => e.recipe.id)).toEqual(['zzz', 'aaa']);
    }
  });

  test('which of your collections a recipe is in', () => {
    const list = [mine(['a', 'b']), mine(['b'], { id: 'c2' }), mine([], { id: 'c3' })];
    expect([...collectionsWith(list, 'b')]).toEqual(['c1', 'c2']);
    expect(collectionsWith(list, 'x').size).toBe(0);
  });

  test('built-in collections are never yours to change', () => {
    const many = Array.from({ length: 8 }, (_, i) => recipe(`q-${i}`, { minutes: 10 }));
    const built = buildCollections({ recipes: many, inventory: [], staples: DEFAULT_STAPLES, allergies: [], expiryWarnDays: 3, today: TODAY });
    expect(built.length).toBeGreaterThan(0);
    expect(built.every((c) => !c.mine)).toBe(true);
    expect(built.flatMap((c) => c.entries).every((e) => !e.unsafe)).toBe(true);
  });
});

describe('name, icon and note', () => {
  test('trimmed, spaces squeezed, cut to length; an unknown icon becomes the default', () => {
    expect(cleanCollectionFields({ name: '  Sunday   dinners ', icon: '🍲', note: ' cozy  ' })).toEqual({ name: 'Sunday dinners', icon: '🍲', note: 'cozy' });
    expect(cleanCollectionFields({ name: 'x'.repeat(100) }).name).toHaveLength(MAX_COLLECTION_NAME);
    expect(cleanCollectionFields({ name: 'A', icon: '<b>' }).icon).toBe(DEFAULT_COLLECTION_ICON);
  });
});

describe('asking the AI for ideas that fit a collection', () => {
  test('says the name, the note, what you asked for and what is in it already', () => {
    const ask = collectionIdeasRequest({ name: 'Sunday dinners', note: 'slow and cozy' }, ['Pot roast', 'Lasagna'], 'no pork');
    expect(ask).toContain('"Sunday dinners" (slow and cozy)');
    expect(ask).toContain('Also: no pork.');
    expect(ask).toContain('It already has: Pot roast; Lasagna. Suggest different dishes in the same spirit.');
  });

  test('never longer than the server takes, keeping whole titles', () => {
    const titles = Array.from({ length: 80 }, (_, i) => `A rather long recipe title number ${i}`);
    const ask = collectionIdeasRequest({ name: 'x'.repeat(60), note: 'y'.repeat(200) }, titles, 'z'.repeat(100));
    expect(ask.length).toBeLessThanOrEqual(500);
    const listed = ask.split('It already has: ')[1];
    if (listed) for (const title of listed.replace(/\. Suggest.*$/, '').split('; ')) expect(titles).toContain(title);
  });

  test('an empty collection: just its name', () => {
    expect(collectionIdeasRequest({ name: 'Party food', note: '' }, [])).toBe('Recipes for my own recipe collection called "Party food". Every recipe must fit it.');
  });
});

describe('stored on this device', () => {
  async function fresh() {
    const db = nodeDb();
    await migrate(db);
    return db;
  }

  test('make one, fill it, take one out', async () => {
    const db = await fresh();
    const id = await createUserCollection(db, { name: ' Sunday dinners ', icon: '🍲', note: 'cozy' }, ['pot-roast']);
    await setInCollection(db, id, 'lasagna', true);
    await setInCollection(db, id, 'lasagna', true);
    await setInCollection(db, id, 'stew', true);
    let [c] = await listUserCollections(db);
    expect(c).toMatchObject({ id, name: 'Sunday dinners', icon: '🍲', note: 'cozy' });
    expect(c.recipeIds).toEqual(['stew', 'lasagna', 'pot-roast']);
    await setInCollection(db, id, 'lasagna', false);
    [c] = await listUserCollections(db);
    expect(c.recipeIds).toEqual(['stew', 'pot-roast']);
  });

  test('rename and change its icon; a name is required', async () => {
    const db = await fresh();
    const id = await createUserCollection(db, { name: 'Party' });
    await updateUserCollection(db, id, { name: 'Party food', icon: '🎉', note: 'For a crowd' });
    expect((await listUserCollections(db))[0]).toMatchObject({ name: 'Party food', icon: '🎉', note: 'For a crowd' });
    await expect(updateUserCollection(db, id, { name: '   ' })).rejects.toThrow();
    await expect(createUserCollection(db, { name: '' })).rejects.toThrow();
  });

  test('a recipe can be in several; deleting a collection leaves the recipes and the others alone', async () => {
    const db = await fresh();
    await repo.saveRecipe(db, recipe('user-pie', { source: 'user' }));
    const a = await createUserCollection(db, { name: 'A' }, ['user-pie']);
    const b = await createUserCollection(db, { name: 'B' }, ['user-pie']);
    await deleteUserCollection(db, a);
    const left = await listUserCollections(db);
    expect(left.map((c) => [c.id, c.recipeIds])).toEqual([[b, ['user-pie']]]);
    expect((await repo.listSavedRecipes(db)).map((r) => r.id)).toEqual(['user-pie']);
    // Nothing left behind for the deleted one.
    expect(await db.getAllAsync('SELECT * FROM user_collection_recipes WHERE collection_id = ?', a)).toEqual([]);
  });

  test('no adding to a collection that is gone', async () => {
    const db = await fresh();
    await setInCollection(db, 'nope', 'lasagna', true);
    expect(await db.getAllAsync('SELECT * FROM user_collection_recipes')).toEqual([]);
  });

  test('deleting one of your recipes takes it out of your collections', async () => {
    const db = await fresh();
    await repo.saveRecipe(db, recipe('user-pie', { source: 'user' }));
    const id = await createUserCollection(db, { name: 'Pies' }, ['user-pie', 'bank-tart']);
    await repo.deleteRecipe(db, 'user-pie');
    expect((await listUserCollections(db)).find((c) => c.id === id)!.recipeIds).toEqual(['bank-tart']);
  });

  test('the tables survive the app starting again', async () => {
    const db = await fresh();
    const id = await createUserCollection(db, { name: 'Keep me' }, ['a']);
    await migrate(db);
    expect((await listUserCollections(db)).map((c) => [c.id, c.recipeIds])).toEqual([[id, ['a']]]);
  });
});

describe('in Spanish', () => {
  test('headings and counts', () => {
    setLanguage('es');
    expect(t('library.myCollections.yoursTitle')).toBe('Tus colecciones');
    expect(t('library.myCollections.inCollections', { count: 1 })).toBe('📁 En 1 colección');
    expect(t('library.myCollections.inCollections', { count: 3 })).toBe('📁 En 3 colecciones');
  });
});
