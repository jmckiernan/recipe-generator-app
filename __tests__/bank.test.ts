// Recipe bank download: a "phone" with a real SQLite database (the app's own
// migrations) pulling from a fake server that stamps rows like Supabase does.

import { migrate } from '../src/db/schema';
import { MissingTableError } from '../src/sync/engine';
import {
  bankCheckDue,
  BANK_CHECK_EVERY_MS,
  combineRecipes,
  listBankRecipes,
  listBankUpdatedAt,
  parseBankRecipe,
  pullBank,
  type BankRemote,
  type BankRow,
} from '../src/sync/bank';
import { BUILTIN_RECIPES } from '../src/data/recipes';
import type { Recipe } from '../src/domain/types';
import { nodeDb } from './support/nodeDb';

const recipe = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  source: 'bank',
  title: `Recipe ${id}`,
  minutes: 20,
  kind: 'recipe',
  tags: ['dinner'],
  ingredients: [
    { name: 'Chicken Thighs', use: 'all' },
    { name: 'onions', use: 'half', amount: '1 large' },
  ],
  steps: ['Cook it.'],
  ...extra,
});

/** In-memory recipe_bank table that only hands out published and retired rows. */
function fakeBank() {
  const rows = new Map<string, BankRow & { status: BankRow['status'] | 'draft' }>();
  let clock = Date.parse('2026-12-01T12:00:00.000Z');
  let calls = 0;
  const server = {
    missing: false,
    offline: false,
    get calls() {
      return calls;
    },
    put(id: string, status: 'published' | 'retired' | 'draft', body: unknown, variant?: { of: string; kind: string }) {
      clock += 1000;
      rows.set(id, {
        id,
        recipe: body,
        status,
        variant_of: variant?.of ?? null,
        variant: variant?.kind ?? null,
        updated_at: new Date(clock).toISOString(),
      } as BankRow & { status: BankRow['status'] | 'draft' });
    },
    remote: {
      async changedSince(since, limit) {
        calls += 1;
        if (server.missing) throw new MissingTableError('relation "public.recipe_bank" does not exist');
        if (server.offline) throw new Error('offline');
        return [...rows.values()]
          .filter((r) => r.status !== 'draft' && r.updated_at > since)
          .sort((a, b) => a.updated_at.localeCompare(b.updated_at))
          .slice(0, limit) as BankRow[];
      },
    } as BankRemote,
  };
  return server;
}

async function phone() {
  const db = nodeDb();
  await migrate(db);
  return db;
}

describe('recipe bank download', () => {
  test('first download stores published recipes and their versions, not drafts', async () => {
    const db = await phone();
    const bank = fakeBank();
    bank.put('stir-fry', 'published', recipe('stir-fry', { mainProtein: 'Chicken Thighs', activeMinutes: 10 }));
    bank.put('stir-fry-quick', 'published', recipe('stir-fry-quick', { variantOf: 'stir-fry', variant: 'quick' }), {
      of: 'stir-fry',
      kind: 'quick',
    });
    bank.put('not-ready', 'draft', recipe('not-ready'));

    expect(await pullBank(db, bank.remote)).toBe(2);
    const { recipes, variants } = await listBankRecipes(db);
    expect(recipes.map((r) => r.id)).toEqual(['stir-fry']);
    expect([...variants.keys()]).toEqual(['stir-fry-quick']);
    expect(variants.get('stir-fry-quick')?.variantOf).toBe('stir-fry');

    // Names come down ready for the matcher.
    const r = recipes[0];
    expect(r.source).toBe('bank');
    expect(r.ingredients.map((i) => i.name)).toEqual(['chicken thigh', 'onion']);
    expect(r.ingredients[1].amount).toBe('1 large');
    expect(r.mainProtein).toBe('chicken thigh');
    expect(r.activeMinutes).toBe(10);

    // Server timestamps of main dishes, for "New this week" on Collections.
    const at = await listBankUpdatedAt(db);
    expect([...at.keys()]).toEqual(['stir-fry']);
    expect(at.get('stir-fry')).toBe('2026-12-01T12:00:01.000Z');
  });

  test('later downloads pick up edits and drop retired recipes', async () => {
    const db = await phone();
    const bank = fakeBank();
    bank.put('a', 'published', recipe('a'));
    bank.put('b', 'published', recipe('b'));
    await pullBank(db, bank.remote);

    bank.put('a', 'published', recipe('a', { title: 'Better A' }));
    bank.put('b', 'retired', recipe('b'));
    bank.put('c', 'published', recipe('c'));
    await pullBank(db, bank.remote);

    const { recipes } = await listBankRecipes(db);
    expect(recipes.map((r) => [r.id, r.title])).toEqual([
      ['a', 'Better A'],
      ['c', 'Recipe c'],
    ]);
  });

  test('nothing new means nothing changed (the app skips its reload)', async () => {
    const db = await phone();
    const bank = fakeBank();
    bank.put('a', 'published', recipe('a'));
    expect(await pullBank(db, bank.remote)).toBe(1);
    // The re-read overlap brings 'a' back, unchanged: not counted.
    const before = await listBankRecipes(db);
    expect(await pullBank(db, bank.remote)).toBe(0);
    expect(await listBankRecipes(db)).toEqual(before);
    // A real edit is counted.
    bank.put('a', 'published', recipe('a', { title: 'Edited' }));
    expect(await pullBank(db, bank.remote)).toBe(1);
  });

  test('a phone that dropped a new field downloads the whole bank once, and keeps it', async () => {
    const db = await phone();
    const bank = fakeBank();
    bank.put('soup', 'published', recipe('soup', { baby: { ok: true, tips: ['Mash the beans.'] } }));
    bank.put('ribs', 'published', recipe('ribs'));
    await pullBank(db, bank.remote);
    // An older app version stored the row without the review, and is up to date with the server.
    const stored = await db.getFirstAsync<{ json: string }>('SELECT json FROM bank_recipes WHERE id = ?', 'soup');
    const { baby: _dropped, ...old } = JSON.parse(stored!.json) as Recipe;
    await db.runAsync('UPDATE bank_recipes SET json = ? WHERE id = ?', JSON.stringify(old), 'soup');
    await db.runAsync("UPDATE settings SET value = '1' WHERE key = 'bank_fields'");
    const calls = bank.calls;
    expect(await pullBank(db, bank.remote)).toBe(1);
    expect(bank.calls).toBeGreaterThan(calls);
    expect((await listBankRecipes(db)).recipes.find((r) => r.id === 'soup')?.baby).toEqual({ ok: true, tips: ['Mash the beans.'] });
    // Only once: next time it's back to "since last time", and nothing changed.
    expect(await pullBank(db, bank.remote)).toBe(0);
  });

  test('a bad row is skipped, and removes any old good copy', async () => {
    const db = await phone();
    const bank = fakeBank();
    bank.put('good', 'published', recipe('good'));
    bank.put('later-bad', 'published', recipe('later-bad'));
    await pullBank(db, bank.remote);

    bank.put('no-steps', 'published', recipe('no-steps', { steps: [] }));
    bank.put('wrong-id', 'published', recipe('something-else'));
    bank.put('later-bad', 'published', { title: 'broken' });
    await pullBank(db, bank.remote);

    expect((await listBankRecipes(db)).recipes.map((r) => r.id)).toEqual(['good']);
  });

  test('downloads more than one page', async () => {
    const db = await phone();
    const bank = fakeBank();
    for (let i = 0; i < 1203; i += 1) bank.put(`r-${String(i).padStart(4, '0')}`, 'published', recipe(`r-${String(i).padStart(4, '0')}`));
    expect(await pullBank(db, bank.remote)).toBe(1203);
    expect((await listBankRecipes(db)).recipes).toHaveLength(1203);
  });

  test('a server without the bank table yet is not an error', async () => {
    const db = await phone();
    const bank = fakeBank();
    bank.missing = true;
    await expect(pullBank(db, bank.remote)).resolves.toBe(0);
    expect((await listBankRecipes(db)).recipes).toEqual([]);
  });

  test('offline keeps the old copy and tries again next time', async () => {
    const db = await phone();
    const bank = fakeBank();
    bank.put('a', 'published', recipe('a'));
    await pullBank(db, bank.remote, new Date('2026-12-01T00:00:00Z'));
    bank.offline = true;
    await expect(pullBank(db, bank.remote, new Date('2026-12-02T00:00:00Z'))).rejects.toThrow('offline');
    expect((await listBankRecipes(db)).recipes).toHaveLength(1);
    // The failed attempt doesn't count as a check.
    expect(await bankCheckDue(db, new Date('2026-12-02T00:00:01Z'))).toBe(true);
  });

  test('checks at most every few hours', async () => {
    const db = await phone();
    const bank = fakeBank();
    const t0 = new Date('2026-12-01T08:00:00Z');
    expect(await bankCheckDue(db, t0)).toBe(true);
    await pullBank(db, bank.remote, t0);
    expect(await bankCheckDue(db, new Date(t0.getTime() + 60_000))).toBe(false);
    expect(await bankCheckDue(db, new Date(t0.getTime() + BANK_CHECK_EVERY_MS))).toBe(true);
    // A phone clock set backwards doesn't block checks forever.
    expect(await bankCheckDue(db, new Date('2026-11-01T00:00:00Z'))).toBe(true);
  });
});

describe('parseBankRecipe', () => {
  const row = (body: unknown): BankRow => ({
    id: 'x',
    recipe: body,
    status: 'published',
    variant_of: null,
    variant: null,
    updated_at: '2026-12-01T00:00:00Z',
  });

  test('fills defaults and keeps the new fields', () => {
    const r = parseBankRecipe(
      row({
        id: 'x',
        title: 'X',
        minutes: 15,
        ingredients: [{ name: 'eggs', use: 'all' }],
        steps: ['Go.'],
        nutrition: { kcal: 400, protein: 35, carbs: 20, fat: 15 },
      }),
    );
    expect(r).toMatchObject({ kind: 'recipe', tags: [], source: 'bank', nutrition: { protein: 35 } });
    expect(r?.ingredients[0].name).toBe('egg');
  });

  test("keeps the baby-friendly review, and drops a bad one without losing the recipe", () => {
    const base = { id: 'x', title: 'X', minutes: 15, ingredients: [{ name: 'eggs', use: 'all' }], steps: ['Go.'] };
    const good = parseBankRecipe(row({ ...base, baby: { ok: true, tips: ['Mash it.'], tipsEs: ['Hazlo puré.'] } }));
    expect(good?.baby).toEqual({ ok: true, tips: ['Mash it.'], tipsEs: ['Hazlo puré.'] });
    expect(parseBankRecipe(row({ ...base, baby: { ok: false } }))?.baby).toEqual({ ok: false });
    const bad = parseBankRecipe(row({ ...base, baby: { tips: 'mash it' } }));
    expect(bad).toMatchObject({ id: 'x', title: 'X' });
    expect(bad?.baby).toBeUndefined();
  });

  test.each([
    ['no title', { id: 'x', minutes: 5, ingredients: [{ name: 'egg', use: 'all' }], steps: ['a'] }],
    ['bad use', { id: 'x', title: 'X', minutes: 5, ingredients: [{ name: 'egg', use: 'lots' }], steps: ['a'] }],
    ['zero minutes', { id: 'x', title: 'X', minutes: 0, ingredients: [{ name: 'egg', use: 'all' }], steps: ['a'] }],
    ['not an object', 'hello'],
  ])('rejects %s', (_label, body) => {
    expect(parseBankRecipe(row(body))).toBeUndefined();
  });
});

describe('combineRecipes', () => {
  const r = (id: string, title: string): Recipe => ({ id, title, minutes: 5, kind: 'recipe', tags: [], ingredients: [], steps: [] });

  test('earlier lists win on the same id', () => {
    const saved = [r('mine', 'Saved')];
    const bank = [r('mine', 'Bank'), r(BUILTIN_RECIPES[0].id, 'Bank copy of built-in')];
    const all = combineRecipes(saved, bank, BUILTIN_RECIPES);
    expect(all.filter((x) => x.id === 'mine').map((x) => x.title)).toEqual(['Saved']);
    expect(all.find((x) => x.id === BUILTIN_RECIPES[0].id)?.title).toBe('Bank copy of built-in');
    expect(all).toHaveLength(1 + BUILTIN_RECIPES.length);
  });
});
