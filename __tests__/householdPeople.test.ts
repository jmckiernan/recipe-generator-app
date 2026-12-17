// Per-person profiles: people without an account (kids), portion sizes,
// dislikes (ranking only), "prefers mild", and allergies (always absolute).

import type { SQLiteDatabase } from 'expo-sqlite';
import {
  batchesFor,
  chosenEaters,
  cookingForLabel,
  effectiveAllergies,
  leftoverEstimate,
  otherEaters,
  parseFoodList,
  planTable,
  portionMultiplier,
  portionSummary,
  servingsFor,
  type Member,
  type Person,
} from '../src/domain/household';
import { isSpicy, recipeHasFood, tableNotes, tablePenalty, tasteScore, buildTaste } from '../src/domain/taste';
import { suggest } from '../src/domain/matcher';
import { buildCollections, sortByTable } from '../src/domain/collections';
import { syncTables, DEFAULT_SHARE } from '../src/domain/sharing';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';
import { categorize } from '../src/domain/shelfLife';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { listPeople, removePerson, savePerson } from '../src/db/people';
import { MissingTableError, syncOnce, type RemoteStore, type Table, type WireRow } from '../src/sync/engine';
import { prepareForHousehold, sqliteLocalStore } from '../src/sync/localStore';
import { toMember } from '../src/sync/householdApi';
import { nodeDb } from './support/nodeDb';

const TODAY = new Date('2026-12-13T12:00:00Z');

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

const sam: Person = { id: 'p-sam', name: 'Sam', allergies: ['Peanuts'], dislikes: ['mushrooms'], portion: 'child', mild: true };
const tot: Person = { id: 'p-tot', name: 'Tot', allergies: [], dislikes: [], portion: 'small', mild: false };
const members: Member[] = [
  { userId: 'me', displayName: 'Jay', allergies: ['shellfish'] },
  { userId: 'alex', displayName: 'Alex', allergies: ['dairy'], dislikes: ['olives'], portion: 'teen' },
];

describe('portions and servings', () => {
  it('uses the multipliers for each portion size', () => {
    expect(portionMultiplier('adult')).toBe(1);
    expect(portionMultiplier('teen')).toBe(1.25);
    expect(portionMultiplier('child')).toBe(0.6);
    expect(portionMultiplier('small')).toBe(0.4);
    expect(portionMultiplier(undefined)).toBe(1);
  });

  it('adds up servings and describes the table', () => {
    expect(servingsFor(['adult', 'adult', 'child'])).toBe(2.6);
    expect(servingsFor(['teen', 'teen', 'small'])).toBe(2.9);
    expect(portionSummary(['adult', 'child', 'adult', 'small', 'small'])).toBe('2 adults, 1 child, 2 small children');
  });

  it('picks a batch size that feeds everyone, with a little slack', () => {
    expect(batchesFor(2, 2.6)).toBe(2);
    expect(batchesFor(4, 2.6)).toBe(1);
    expect(batchesFor(4, 4.1)).toBe(1); // a tenth of a serving short is close enough
    expect(batchesFor(4, 4.6)).toBe(2);
    expect(batchesFor(undefined, 1)).toBe(1); // recipes without servings count as 2
    expect(batchesFor(2, undefined)).toBe(1);
    expect(batchesFor(1, 40)).toBe(12);
  });

  it('estimates leftovers', () => {
    expect(leftoverEstimate(4, 2.6)).toBe(1);
    expect(leftoverEstimate(4, 1.9)).toBe(2);
    expect(leftoverEstimate(2, 2.6)).toBe(0);
    expect(leftoverEstimate(4, undefined)).toBe(0);
  });
});

describe('who you are cooking for', () => {
  it('lists other members and people without an account, never you', () => {
    const others = otherEaters(members, [sam], 'me');
    expect(others.map((e) => [e.id, e.hasAccount])).toEqual([
      ['alex', true],
      ['p-sam', false],
    ]);
    expect(others[0]).toMatchObject({ portion: 'teen', dislikes: ['olives'], mild: false });
  });

  it('chooses everyone, just me, or picked ids', () => {
    const others = otherEaters(members, [sam, tot], 'me');
    expect(chosenEaters('everyone', others)).toHaveLength(3);
    expect(chosenEaters(undefined, others)).toHaveLength(3);
    expect(chosenEaters('me', others)).toHaveLength(0);
    expect(chosenEaters(['p-tot', 'gone'], others).map((e) => e.name)).toEqual(['Tot']);
  });

  it("always avoids the allergies of people without an account you're cooking for", () => {
    expect(effectiveAllergies(['shellfish'], members, 'everyone', 'me', [sam])).toEqual(['shellfish', 'dairy', 'peanuts']);
    expect(effectiveAllergies(['shellfish'], members, ['p-sam'], 'me', [sam])).toEqual(['shellfish', 'peanuts']);
    expect(effectiveAllergies(['shellfish'], members, 'me', 'me', [sam])).toEqual(['shellfish']);
    // Without a household: just you and the kids.
    expect(effectiveAllergies([], [], 'everyone', undefined, [sam])).toEqual(['peanuts']);
  });

  it('labels the row with people too', () => {
    expect(cookingForLabel(['p-sam', 'alex'], members, 'me', [sam])).toBe('Me + Alex, Sam');
  });

  it('plans the table: allergies, soft preferences, servings', () => {
    const t = planTable({ allergies: ['shellfish'], portion: 'adult' }, members, [sam, tot], 'everyone', 'me');
    expect(t.allergies).toEqual(['shellfish', 'dairy', 'peanuts']);
    expect(t.prefs.dislikes).toEqual([
      { who: 'Alex', food: 'olives' },
      { who: 'Sam', food: 'mushrooms' },
    ]);
    expect(t.prefs.mild).toEqual(['Sam']);
    expect(t.servings).toBe(3.3); // 1 + 1.25 + 0.6 + 0.4 (floating point rounded)
    expect(t.summary).toBe('1 adult, 1 teen, 1 child, 1 small child');

    const mine = planTable({ allergies: [], mild: true, portion: 'small' }, [], [], 'everyone', undefined);
    expect(mine).toMatchObject({ allergies: [], prefs: { dislikes: [], mild: ['you'] }, servings: 0.4 });
  });

  it('reads comma lists of foods', () => {
    expect(parseFoodList(' Mushrooms, olives ;; kale,mushrooms ')).toEqual(['mushrooms', 'olives', 'kale']);
  });
});

describe('spicy, dislikes and ranking', () => {
  const tacos = recipe('tacos', { ingredients: [{ name: 'ground beef', use: 'all' }, { name: 'jalapeño', use: 'some' }] });
  const curry = recipe('curry', { tags: ['spicy'] });
  const stew = recipe('stew', { ingredients: [{ name: 'beef', use: 'all' }, { name: 'cremini mushrooms', use: 'all' }] });
  const plain = recipe('plain', { ingredients: [{ name: 'chicken breast', use: 'all' }, { name: 'bell pepper', use: 'some' }] });

  it('spots spicy recipes from tags, titles and hot ingredients', () => {
    expect(isSpicy(tacos)).toBe(true);
    expect(isSpicy(curry)).toBe(true);
    expect(isSpicy(recipe('Spicy noodles'))).toBe(true);
    expect(isSpicy(recipe('x', { ingredients: [{ name: 'red pepper flakes', use: 'some' }] }))).toBe(true);
    expect(isSpicy(recipe('x', { ingredients: [{ name: 'sriracha', use: 'some' }] }))).toBe(true);
    expect(isSpicy(plain)).toBe(false);
    expect(isSpicy(recipe('x', { ingredients: [{ name: 'chives', use: 'some' }] }))).toBe(false);
    expect(isSpicy(recipe('Hot chocolate'))).toBe(false);
  });

  it('finds disliked foods in ingredients and tags', () => {
    expect(recipeHasFood(stew, 'mushrooms')).toBe(true);
    expect(recipeHasFood(stew, 'mushroom')).toBe(true);
    expect(recipeHasFood(plain, 'mushrooms')).toBe(false);
    expect(recipeHasFood(recipe('x', { tags: ['seafood'] }), 'seafood')).toBe(true);
  });

  const prefs = { dislikes: [{ who: 'Sam', food: 'mushrooms' }], mild: ['Sam'] };

  it('penalizes dislikes and spice, and says why', () => {
    expect(tablePenalty(plain, prefs)).toBe(0);
    expect(tablePenalty(stew, prefs)).toBeGreaterThan(0);
    expect(tablePenalty(tacos, prefs)).toBeGreaterThan(0);
    expect(tableNotes(stew, prefs)).toEqual(["Sam doesn't like mushrooms"]);
    expect(tableNotes(tacos, prefs)).toEqual(['Spicy: Sam prefers mild']);
    expect(tableNotes(tacos, { dislikes: [], mild: ['you', 'Sam'] })).toEqual(['Spicy: You and Sam prefer mild']);
    expect(tableNotes(plain, prefs)).toEqual([]);
    expect(tableNotes(stew, undefined)).toEqual([]);
  });

  it('feeds into taste scores through the planning profile', () => {
    const profile = { ...repo.DEFAULT_PROFILE, cookingForPrefs: prefs } as Profile;
    expect(tasteScore(stew, buildTaste(profile, []))).toBeLessThan(tasteScore(stew, buildTaste(repo.DEFAULT_PROFILE, [])));
  });

  it('ranks disliked and spicy recipes lower on Tonight, with a note, but keeps them', () => {
    const inv = [item('chicken breast'), item('beef'), item('ground beef'), item('cremini mushrooms'), item('jalapeño'), item('bell pepper')];
    const profile: Profile = { ...repo.DEFAULT_PROFILE, cookingForPrefs: prefs };
    const out = suggest([stew, tacos, plain], inv, profile, [], { canBuy: 0 }, TODAY);
    expect(out.map((s) => s.recipe.id)[0]).toBe('plain');
    expect(out.map((s) => s.recipe.id).sort()).toEqual(['plain', 'stew', 'tacos']);
    expect(out.find((s) => s.recipe.id === 'stew')!.reasons).toContain("Sam doesn't like mushrooms");
  });

  it("never shows a recipe with a kid's allergen, however much you like it", () => {
    const pb = recipe('pb', { ingredients: [{ name: 'peanut butter', use: 'some' }, { name: 'bread', use: 'some' }] });
    const t = planTable({ allergies: [] }, [], [sam], 'everyone', undefined);
    const profile: Profile = { ...repo.DEFAULT_PROFILE, likes: ['peanut butter'], allergies: t.allergies, cookingForPrefs: t.prefs };
    expect(suggest([pb], [item('peanut butter'), item('bread')], profile, [], { canBuy: 3 }, TODAY)).toEqual([]);
    expect(buildCollections({ recipes: [pb], inventory: [], staples: DEFAULT_STAPLES, allergies: t.allergies, expiryWarnDays: 3 })).toEqual([]);
  });

  it('puts disliked recipes last in collections, keeping the order otherwise', () => {
    const list = [stew, plain, tacos, recipe('b')];
    expect(sortByTable(list, prefs).map((r) => r.id)).toEqual(['plain', 'b', 'stew', 'tacos']);
    const quick = Array.from({ length: 8 }, (_, i) => recipe(`q${i}`, { minutes: 10 }));
    const cs = buildCollections({
      recipes: [{ ...stew, minutes: 10 }, ...quick],
      inventory: [],
      staples: DEFAULT_STAPLES,
      allergies: [],
      expiryWarnDays: 3,
      tablePrefs: prefs,
      today: TODAY,
    });
    const weeknight = cs.find((c) => c.id === 'weeknight-20')!;
    expect(weeknight.entries[weeknight.entries.length - 1].recipe.id).toBe('stew');
  });
});

describe('members from the household database', () => {
  it('reads dislikes, portion and mild when the 0010 columns exist', () => {
    expect(toMember({ user_id: 'u', display_name: 'A', allergies: null, dislikes: ['kale'], portion: 'teen', mild: true })).toEqual({
      userId: 'u',
      displayName: 'A',
      allergies: [],
      dislikes: ['kale'],
      portion: 'teen',
      mild: true,
    });
  });

  it('falls back to adult with no dislikes before the update', () => {
    expect(toMember({ user_id: 'u', display_name: 'A', allergies: ['egg'] })).toMatchObject({
      allergies: ['egg'],
      dislikes: [],
      portion: 'adult',
      mild: false,
    });
    expect(toMember({ user_id: 'u', display_name: 'A', allergies: [], portion: 'giant' }).portion).toBe('adult');
  });
});

describe('people without an account on this device and in the household', () => {
  function fakeServer() {
    const tables = Object.fromEntries(
      (['items', 'shopping', 'recipes', 'waste_log', 'bookmarks', 'household_people', 'prices', 'meals_out'] as Table[]).map((t) => [t, new Map<string, WireRow>()]),
    ) as Record<Table, Map<string, WireRow>>;
    let clock = Date.parse('2026-12-13T12:00:00.000Z');
    const server: RemoteStore & { tables: typeof tables; missingPeople: boolean } = {
      tables,
      missingPeople: false,
      async upsert(table, rows) {
        if (table === 'household_people' && server.missingPeople) throw new MissingTableError('Could not find the table');
        for (const r of rows) tables[table].set(r.id, { ...r, updated_at: new Date((clock += 1)).toISOString() });
      },
      async changedSince(table, _hid, since, limit) {
        if (table === 'household_people' && server.missingPeople) throw new MissingTableError('Could not find the table');
        return [...tables[table].values()]
          .filter((r) => (r.updated_at ?? '') > since)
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

  it('adds, edits and removes people on the device', async () => {
    const { db } = await phone();
    const id = await savePerson(db, { name: ' Sam ', allergies: ['peanuts'], dislikes: ['mushrooms'], portion: 'child', mild: true });
    expect(await listPeople(db)).toEqual([{ id, name: 'Sam', allergies: ['peanuts'], dislikes: ['mushrooms'], portion: 'child', mild: true }]);
    await savePerson(db, { id, name: 'Sammy', allergies: [], dislikes: [], portion: 'teen', mild: false });
    expect((await listPeople(db))[0]).toMatchObject({ name: 'Sammy', portion: 'teen', mild: false });
    await removePerson(db, id);
    expect(await listPeople(db)).toEqual([]);
  });

  it('syncs people to another phone, including removals', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    const id = await savePerson(a.db, { name: 'Sam', allergies: ['peanuts'], dislikes: ['mushrooms'], portion: 'child', mild: true });
    await syncOnce(a.local, server, 'h1', syncTables(DEFAULT_SHARE));
    expect([...server.tables.household_people.values()][0]).toMatchObject({ id, name: 'Sam', allergies: ['peanuts'], portion: 'child', mild: true });
    await syncOnce(b.local, server, 'h1', syncTables(DEFAULT_SHARE));
    expect(await listPeople(b.db)).toEqual([{ id, name: 'Sam', allergies: ['peanuts'], dislikes: ['mushrooms'], portion: 'child', mild: true }]);

    // Any member can change them.
    await savePerson(b.db, { id, name: 'Sam', allergies: ['peanuts', 'egg'], dislikes: [], portion: 'child', mild: true });
    await syncOnce(b.local, server, 'h1', syncTables(DEFAULT_SHARE));
    await syncOnce(a.local, server, 'h1', syncTables(DEFAULT_SHARE));
    expect((await listPeople(a.db))[0].allergies).toEqual(['peanuts', 'egg']);

    await removePerson(a.db, id);
    await syncOnce(a.local, server, 'h1', syncTables(DEFAULT_SHARE));
    await syncOnce(b.local, server, 'h1', syncTables(DEFAULT_SHARE));
    expect(await listPeople(b.db)).toEqual([]);
  });

  it('keeps working on the device before the household database has the table, then uploads', async () => {
    const server = fakeServer();
    server.missingPeople = true;
    const a = await phone();
    await repo.addItem(a.db, { name: 'milk' });
    await savePerson(a.db, { name: 'Sam', allergies: ['peanuts'], dislikes: [], portion: 'child', mild: false });
    const r = await syncOnce(a.local, server, 'h1', syncTables(DEFAULT_SHARE));
    expect(r.missing).toEqual(['household_people']);
    expect(server.tables.items.size).toBe(1); // everything else still syncs
    expect(await listPeople(a.db)).toHaveLength(1); // still on the phone

    server.missingPeople = false; // the user ran 0010
    await syncOnce(a.local, server, 'h1', syncTables(DEFAULT_SHARE));
    expect(server.tables.household_people.size).toBe(1);
  });

  it('uploads people added before joining a household', async () => {
    const server = fakeServer();
    const a = await phone();
    await savePerson(a.db, { name: 'Tot', allergies: [], dislikes: [], portion: 'small', mild: false });
    await syncOnce(a.local, server, 'h1', syncTables(DEFAULT_SHARE));
    await prepareForHousehold(a.db);
    await syncOnce(a.local, server, 'h2', syncTables(DEFAULT_SHARE));
    expect([...server.tables.household_people.values()].map((r) => r.household_id)).toContain('h2');
  });

  it('always syncs people, whatever you share', () => {
    const none = { food: false, shopping: false, recipes: false, history: false, bookmarks: false };
    expect(syncTables(none)).toEqual(['household_people']);
    expect(syncTables(DEFAULT_SHARE)).toContain('items');
  });

  it("never stores who you're cooking for in the saved profile", async () => {
    const { db } = await phone();
    await repo.saveProfile(db as unknown as SQLiteDatabase, {
      ...repo.DEFAULT_PROFILE,
      portion: 'teen',
      mild: true,
      cookingForPrefs: { dislikes: [{ who: 'Sam', food: 'kale' }], mild: [] },
      cookingForServings: 3,
    });
    const p = await repo.getProfile(db as unknown as SQLiteDatabase);
    expect(p.portion).toBe('teen');
    expect(p.mild).toBe(true);
    expect(p.cookingForPrefs).toBeUndefined();
    expect(p.cookingForServings).toBeUndefined();
  });
});
