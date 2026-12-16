// Recipe bank generator (scripts/recipe-bank): coverage math, quality checks,
// and the whole plan → sample → batch → collect → load → publish flow with a
// fake Claude and a fake Supabase table.

import { addRound, apportion, countPlan, slugify, targetsFor, timeBucket, titleKey } from '../scripts/recipe-bank/coverage';
import { checkRecipe, deriveTags, methodTags, matchMainProtein, sweetTags, validateSet } from '../scripts/recipe-bank/validate';
import { DEFAULT_MODEL, dollars, estimateCost, outcomeFromMessage, type BatchInfo, type ModelClient, type SetOutcome } from '../scripts/recipe-bank/claude';
import {
  buildStep,
  collectStep,
  dishesToSend,
  importAiStep,
  loadStep,
  planStep,
  publishStep,
  readBank,
  sampleStep,
  spending,
  submitList,
  submitStep,
  weeklyStep,
  type WeeklyOptions,
} from '../scripts/recipe-bank/run';
import { memoryStore } from '../scripts/recipe-bank/store';
import { applyChanges, EditsFileSchema } from '../scripts/recipe-bank/edits';
import { allPages, apikeyOnly, type BankStatus, type BankTable } from '../scripts/recipe-bank/supabase';
import { MEALS, PROTEINS, type Brief, type GeneratedRecipe, type GeneratedSet, type PlannedDish } from '../scripts/recipe-bank/schema';
import { parseBankRecipe } from '../src/sync/bank';
import type { Recipe } from '../src/domain/types';
import { dishFromAiDraft, guessMeal, guessProtein, type AiDraft } from '../scripts/recipe-bank/fromAi';
import { BUILTIN_RECIPES } from '../src/data/recipes';
import { PLAN_SYSTEM, RECIPE_SYSTEM } from '../scripts/recipe-bank/prompts';
import { applySweetRetags, formatReport, formatSweetRetags, retagReport, sweetRetags, type BankRow } from '../scripts/recipe-bank/retag';

const recipe = (over: Partial<GeneratedRecipe> = {}): GeneratedRecipe => ({
  title: 'Chicken stir-fry',
  minutes: 30,
  activeMinutes: 20,
  kind: 'recipe',
  cuisine: 'Chinese',
  tags: ['dinner'],
  servings: 4,
  mainProtein: 'chicken thigh',
  ingredients: [
    { name: 'chicken thigh', use: 'all', optional: false, amount: '1½ lb' },
    { name: 'bell peppers', use: 'all', optional: false, amount: '2' },
    { name: 'soy sauce', use: 'some', optional: false, amount: '3 tbsp' },
    { name: 'green onion', use: 'some', optional: true, amount: '2' },
  ],
  steps: ['Slice the chicken thigh and bell pepper.', 'Stir-fry the chicken over high heat until 165°F, add the peppers and soy sauce.'],
  nutrition: { kcal: 400, protein: 35, carbs: 20, fat: 20 }, // 140 + 80 + 180 = 400
  ...over,
});

const brief = (over: Partial<Brief> = {}): Brief => ({
  slug: 'chicken-stir-fry',
  title: 'Chicken stir-fry',
  meal: 'dinner',
  protein: 'chicken',
  cuisine: 'chinese',
  minutes: 30,
  idea: 'Weeknight classic.',
  ...over,
});

const goodSetWith = (main: GeneratedRecipe): GeneratedSet => ({ ...goodSet(main.title), recipe: main });

const goodSet = (title = 'Chicken stir-fry'): GeneratedSet => ({
  recipe: recipe({ title, nutrition: { kcal: 400, protein: 25, carbs: 30, fat: 20 } }), // 100+120+180
  quick: recipe({ title: `20-minute ${title}`, minutes: 20, activeMinutes: 15, nutrition: { kcal: 400, protein: 25, carbs: 30, fat: 20 } }),
  highProtein: recipe({ title: `High-protein ${title}`, nutrition: { kcal: 500, protein: 45, carbs: 30, fat: 20 } }), // 180+120+180=480
});

describe('coverage', () => {
  test('apportion always adds up to the total', () => {
    for (const total of [1, 7, 300, 1234]) {
      const t = targetsFor(total);
      for (const part of [t.meal, t.protein]) expect(Object.values(part).reduce((a, b) => a + b, 0)).toBe(total);
      // Desserts take as long as they take: the time balance covers everything else.
      expect(Object.values(t.time).reduce((a, b) => a + b, 0)).toBe(total - t.meal.dessert);
    }
    expect(apportion({ a: 1, b: 1, c: 1 }, 10)).toEqual({ a: 4, b: 3, c: 3 });
  });

  test('time buckets', () => {
    expect([10, 15, 16, 30, 31, 45, 46, 90].map(timeBucket)).toEqual(['15', '15', '30', '30', '45', '45', '60+', '60+']);
  });

  test('slugs fit the bank id rule, with room for "-high-protein"', () => {
    expect(slugify('Sheet-Pan Chicken Fajitas!')).toBe('sheet-pan-chicken-fajitas');
    expect(slugify('Mac & Cheese')).toBe('mac-and-cheese');
    expect(slugify('Crème brûlée')).toBe('creme-brulee');
    const long = slugify('A'.repeat(30) + ' very long title that keeps on going and going forever');
    expect(long.length).toBeLessThanOrEqual(60);
    expect(`${long}-high-protein`).toMatch(/^[a-z0-9][a-z0-9-]{1,79}$/);
  });

  test('loose title match catches near-repeats', () => {
    expect(titleKey('Easy Chicken Tikka Masala')).toBe(titleKey('chicken tikka masala'));
    expect(titleKey('Black bean tacos')).toBe(titleKey('Tacos with black beans'));
    expect(titleKey('Chicken tacos')).not.toBe(titleKey('Fish tacos'));
  });

  test('addRound dedupes, avoids built-ins, and stops filling full categories', () => {
    const targets = targetsFor(10); // dinner 6, lunch 2 (or 3), breakfast 2 (or 1), side 0 or 1
    const dish = (title: string, over: Partial<PlannedDish> = {}): PlannedDish => ({
      title,
      meal: 'dinner',
      protein: 'chicken',
      cuisine: 'American',
      minutes: 25,
      idea: '',
      ...over,
    });
    const r = addRound([], [dish('Chicken pot pie', { minutes: 60 }), dish('Easy chicken pot pie'), dish('Grilled cheese', { protein: 'dairy' })], targets, [
      'Grilled cheese',
    ]);
    expect(r.plan.map((b) => b.slug)).toEqual(['chicken-pot-pie']);
    expect(r.plan[0].cuisine).toBe('american');
    expect(r.skipped.map((s) => s.why)).toEqual(['repeat of a planned or existing dish', 'repeat of a planned or existing dish']);

    // Chicken's share of 10 is 2; with 10% slack, a third chicken dish is still refused.
    const more = addRound(r.plan, [dish('Chicken curry'), dish('Chicken soup', { meal: 'lunch' }), dish('Chicken salad', { meal: 'lunch' })], targets);
    expect(more.added).toBe(2);
    expect(more.skipped).toEqual([{ title: 'Chicken salad', why: 'its category is already full' }]);
    expect(countPlan(more.plan).protein.chicken).toBe(3);
  });

  test('a cake that bakes for an hour still gets in when the long dinners are full', () => {
    const targets = targetsFor(200);
    const savory = PROTEINS.filter((p) => p !== 'sweet');
    const cap = Math.ceil(targets.time['60+'] * 1.1);
    const slow = Array.from({ length: cap }, (_, i): PlannedDish => ({
      title: `Slow dinner number ${i}`, meal: 'dinner', protein: savory[i % savory.length], cuisine: 'American', minutes: 90, idea: '',
    }));
    const full = addRound([], slow, targets);
    expect(full.added).toBe(cap);
    const r = addRound(full.plan, [
      { title: 'One more braise', meal: 'dinner', protein: 'legume', cuisine: 'French', minutes: 90, idea: '' },
      { title: 'Lemon pound cake', meal: 'dessert', protein: 'sweet', cuisine: 'American', minutes: 75, idea: '' },
    ], targets);
    expect(r.skipped).toEqual([{ title: 'One more braise', why: 'its category is already full' }]);
    expect(r.plan.map((b) => b.title)).toContain('Lemon pound cake');
    // Desserts aren't counted against the time balance.
    expect(countPlan(r.plan).time['60+']).toBe(cap);
  });
});

describe('quality checks', () => {
  test('a good recipe passes', () => {
    expect(checkRecipe(recipe())).toEqual([]);
  });

  test.each<[string, Partial<GeneratedRecipe>, RegExp]>([
    ['hands-on longer than total', { activeMinutes: 40 }, /hands-on/],
    ['calories that do not match the macros', { nutrition: { kcal: 900, protein: 35, carbs: 20, fat: 20 } }, /don't match/],
    ['an ingredient the steps never use', {
      ingredients: [
        ...recipe().ingredients,
        { name: 'cashew', use: 'some', optional: false, amount: '½ cup' },
        { name: 'pineapple', use: 'some', optional: false, amount: '1 cup' },
      ],
    }, /never mention: cashew, pineapple/],
    ['a quantity in a name', { ingredients: [...recipe().ingredients, { name: '2 eggs', use: 'all', optional: false, amount: '2' }] }, /quantity/],
    ['a duplicate ingredient', { ingredients: [...recipe().ingredients, { name: 'Bell pepper', use: 'all', optional: false, amount: '1' }] }, /twice: bell pepper/],
    ['a main protein that is not an ingredient', { mainProtein: 'tofu' }, /main protein/],
  ])('catches %s', (_label, over, why) => {
    expect(checkRecipe(recipe(over)).join(' | ')).toMatch(why);
  });

  test('a main protein named a little differently from its ingredient still counts', () => {
    const korma = recipe({
      mainProtein: 'chicken thigh',
      ingredients: [
        { name: 'boneless skinless chicken thighs', use: 'all', optional: false, amount: '1½ lb' },
        { name: 'bell peppers', use: 'all', optional: false, amount: '2' },
        { name: 'soy sauce', use: 'some', optional: false, amount: '3 tbsp' },
      ],
    });
    expect(checkRecipe(korma).join(' | ')).not.toMatch(/main protein/);
    // The stored main protein is the ingredient's own name.
    expect(matchMainProtein(korma)).toBe(matchMainProtein({ mainProtein: 'boneless skinless chicken thighs', ingredients: korma.ingredients }));
    expect(validateSet(brief(), goodSetWith(korma)).entries[0].recipe.mainProtein).toBe(matchMainProtein(korma));
    // The whole name inside a longer one.
    const tuna = [{ name: 'canned tuna in oil', use: 'all' as const, optional: false, amount: '2 cans' }];
    expect(matchMainProtein({ mainProtein: 'canned tuna', ingredients: tuna })).toBe('canned tuna in oil');
    // A different food still fails, and one word doesn't match inside a different food.
    expect(matchMainProtein({ mainProtein: 'chicken', ingredients: [{ name: 'chicken broth', use: 'all', optional: false, amount: '2 cups' }] })).toBeUndefined();
    expect(matchMainProtein({ ...korma, mainProtein: 'salmon' })).toBeUndefined();
    expect(matchMainProtein({ ...korma, mainProtein: '' })).toBeUndefined();
  });

  test('tags come from the recipe itself', () => {
    expect(deriveTags(recipe({ tags: ['vegetarian', 'quick', 'comfort'] }), 'dinner')).toEqual(['comfort', 'dinner', 'high-protein']);
    const veg = recipe({
      minutes: 15,
      activeMinutes: 10,
      mainProtein: '',
      ingredients: [
        { name: 'tofu', use: 'all', optional: false, amount: '1 block' },
        { name: 'broccoli', use: 'all', optional: false, amount: '1 head' },
      ],
      nutrition: { kcal: 300, protein: 20, carbs: 20, fat: 16 },
    });
    expect(deriveTags(veg, 'lunch')).toEqual(['dinner', 'lunch', 'quick', 'vegan', 'vegetarian']);
  });

  test('a set keeps good versions and drops bad ones with a note', () => {
    const ok = validateSet(brief(), goodSet());
    expect(ok.rejected).toEqual([]);
    expect(ok.entries.map((e) => [e.id, e.variant_of, e.variant])).toEqual([
      ['chicken-stir-fry', null, null],
      ['chicken-stir-fry-quick', 'chicken-stir-fry', 'quick'],
      ['chicken-stir-fry-high-protein', 'chicken-stir-fry', 'high-protein'],
    ]);
    // Rows are what the phone accepts.
    for (const e of ok.entries) {
      expect(parseBankRecipe({ id: e.id, recipe: e.recipe, status: 'published', variant_of: e.variant_of, variant: e.variant, updated_at: '' })).toBeDefined();
    }
    expect(ok.entries[0].recipe.ingredients[1].name).toBe('bell pepper');

    const set = goodSet();
    set.quick = recipe({ minutes: 35 });
    set.highProtein = recipe({ nutrition: { kcal: 420, protein: 28, carbs: 30, fat: 20 } });
    const r = validateSet(brief(), set);
    expect(r.entries.map((e) => e.id)).toEqual(['chicken-stir-fry']);
    expect(r.notes.join(' | ')).toMatch(/quick version dropped: quick version takes 35 min/);
    expect(r.notes.join(' | ')).toMatch(/high-protein version dropped: .*28 g protein vs 25 g/);
  });

  test('a bad main recipe rejects the whole set', () => {
    const set = goodSet();
    set.recipe = recipe({ steps: [] });
    const r = validateSet(brief(), set);
    expect(r.entries).toEqual([]);
    expect(r.rejected.join(' ')).toMatch(/steps/);
  });

  test('reading replies', () => {
    const text = (t: string) => [{ type: 'text' as const, text: t, citations: null }];
    expect(outcomeFromMessage('x', { content: text(JSON.stringify(goodSet())), stop_reason: 'end_turn' })).toMatchObject({ ok: true });
    expect(outcomeFromMessage('x', { content: text('{"nope": 1}'), stop_reason: 'end_turn' })).toMatchObject({ ok: false, retry: true });
    expect(outcomeFromMessage('x', { content: text('not json'), stop_reason: 'end_turn' })).toMatchObject({ ok: false, error: 'reply was not JSON' });
    expect(outcomeFromMessage('x', { content: [], stop_reason: 'refusal' })).toMatchObject({ ok: false, error: 'declined by a safety check' });
    expect(outcomeFromMessage('x', { content: text('{"rec'), stop_reason: 'max_tokens' })).toMatchObject({ ok: false, error: /max_tokens/ });
  });
});

/** Fake Claude: plans from a fixed menu, writes good sets, and runs batches instantly. */
function fakeClaude(opts: { bad?: Set<string> } = {}) {
  // Every combination of meal, protein and time, so the fake can always find what's needed.
  const menu: PlannedDish[] = [];
  for (const meal of MEALS) {
    for (const protein of PROTEINS) {
      for (const minutes of [12, 25, 40, 60]) {
        menu.push({ title: `Dish number ${menu.length}`, meal, protein, cuisine: 'American', minutes, idea: '' });
      }
    }
  }
  const batches = new Map<string, Brief[]>();
  const calls = { plan: 0, now: 0, submitted: 0 };
  const write = (b: Brief): SetOutcome =>
    opts.bad?.has(b.slug) ? { slug: b.slug, ok: true, set: { ...goodSet(b.title), recipe: recipe({ steps: [] }) } } : { slug: b.slug, ok: true, set: goodSet(b.title) };
  const model: ModelClient & { calls: typeof calls; finish: boolean } = {
    calls,
    finish: true,
    async planRound({ count, needed, existingTitles }) {
      calls.plan += 1;
      // Follow the "still needed" counts like the real prompt asks, and offer a
      // repeat each round, like a real model sometimes does.
      const left = structuredClone(needed);
      const fresh: PlannedDish[] = [];
      for (const d of menu) {
        if (fresh.length >= count) break;
        const t = timeBucket(d.minutes);
        const timed = d.meal !== 'dessert';
        if (existingTitles.includes(d.title) || !left.meal[d.meal] || !left.protein[d.protein] || (timed && !left.time[t])) continue;
        left.meal[d.meal] -= 1;
        left.protein[d.protein] -= 1;
        if (timed) left.time[t] -= 1;
        fresh.push(d);
      }
      return [...fresh, { ...menu[0] }];
    },
    async writeNow(b) {
      calls.now += 1;
      return write(b);
    },
    async submitBatch(briefs) {
      calls.submitted += briefs.length;
      const id = `msgbatch_${batches.size + 1}`;
      batches.set(id, briefs);
      return id;
    },
    async batchInfo(id): Promise<BatchInfo> {
      const n = batches.get(id)!.length;
      return model.finish
        ? { id, status: 'ended', counts: { processing: 0, succeeded: n, errored: 0, canceled: 0, expired: 0 } }
        : { id, status: 'in_progress', counts: { processing: n, succeeded: 0, errored: 0, canceled: 0, expired: 0 } };
    },
    async *batchResults(id) {
      const briefs = batches.get(id)!;
      for (const b of briefs.slice(0, -1)) yield write(b);
      const last = briefs[briefs.length - 1];
      yield { slug: last.slug, ok: false, error: 'overloaded_error: busy', retry: true };
    },
  };
  return model;
}

/** Fake recipe_bank table with the database's rules that matter here. */
function fakeTable() {
  const rows = new Map<string, { status: BankStatus; variant_of: string | null; recipe: unknown; origin: string }>();
  const table: BankTable & { rows: typeof rows } = {
    rows,
    async statuses(ids) {
      return new Map(ids.filter((id) => rows.has(id)).map((id) => [id, rows.get(id)!.status]));
    },
    async allRows() {
      return [...rows].map(([id, r]) => ({ id, title: String((r.recipe as { title?: unknown } | null)?.title ?? ''), status: r.status, origin: r.origin }));
    },
    async insert(list) {
      for (const { entry, origin } of list) {
        if (rows.has(entry.id)) throw new Error(`duplicate ${entry.id}`);
        if (entry.variant_of && !rows.has(entry.variant_of)) throw new Error(`version before its main recipe: ${entry.id}`);
        rows.set(entry.id, { status: 'draft', variant_of: entry.variant_of, recipe: entry.recipe, origin });
      }
    },
    async updateRecipe(entry) {
      rows.get(entry.id)!.recipe = entry.recipe;
    },
    async publish(ids) {
      let n = 0;
      for (const id of ids) {
        const r = rows.get(id);
        if (r?.status === 'draft') {
          r.status = 'published';
          n += 1;
        }
      }
      return n;
    },
    async drafts(origin) {
      return [...rows].filter(([, r]) => r.status === 'draft' && r.origin === origin).map(([id]) => id);
    },
    async aiDrafts() {
      return [...rows]
        .filter(([, r]) => r.status === 'draft' && r.origin === 'ai-request')
        .map(([id, r]) => ({ id, recipe: r.recipe as AiDraft['recipe'] }));
    },
    async deleteDrafts(ids) {
      let n = 0;
      for (const id of ids) if (rows.get(id)?.status === 'draft' && rows.delete(id)) n += 1;
      return n;
    },
  };
  return table;
}

describe('generator flow', () => {
  test('planning asks for fewer dishes when a round fails, and keeps what it has', async () => {
    const store = memoryStore();
    const claude = fakeClaude();
    const real = claude.planRound.bind(claude);
    const asked: number[] = [];
    claude.planRound = async (args) => {
      asked.push(args.count);
      if (args.count > 10) throw new Error("Couldn't read the plan (stop_reason: max_tokens).");
      return real(args);
    };
    const logs: string[] = [];
    const plan = await planStep(store, claude, { total: 20, round: 40, log: (m) => logs.push(m) });
    expect(plan).toHaveLength(20);
    expect(asked.slice(0, 2)).toEqual([20, 10]);
    expect(logs.join('\n')).toMatch(/trying 10 at a time/);

    // Three failures in a row give up, with the progress saved.
    claude.planRound = async () => {
      throw new Error('down');
    };
    await expect(planStep(store, claude, { total: 40, round: 20 })).rejects.toThrow('down');
    expect(store.readPlan()?.briefs).toHaveLength(20);
  });

  test('collect downloads a batch again when its results were lost', async () => {
    const store = memoryStore();
    const claude = fakeClaude();
    await planStep(store, claude, { total: 6, round: 6 });
    await submitStep(store, claude, dishesToSend(store));
    await collectStep(store, claude);
    const kept = buildStep(store).kept; // the fake fails a batch's last dish
    expect(kept).toBe(5);

    // A fresh machine with only plan.json and batches.json.
    const fresh = memoryStore();
    fresh.writePlan(store.readPlan()!);
    fresh.writeBatches(store.readBatches());
    expect(buildStep(fresh).kept).toBe(0);
    const logs: string[] = [];
    await collectStep(fresh, claude, (m) => logs.push(m));
    expect(buildStep(fresh).kept).toBe(kept);
    expect(logs.join('\n')).toMatch(/downloading them again/);
    // Once they're here, collect leaves the batch alone.
    const before = fresh.readGenerated().length;
    await collectStep(fresh, claude);
    expect(fresh.readGenerated()).toHaveLength(before);
  });

  test('a batch recorded without its dishes is downloaded once, not on every pass', async () => {
    const store = memoryStore();
    const claude = fakeClaude();
    await planStep(store, claude, { total: 6, round: 6 });
    await submitStep(store, claude, dishesToSend(store));
    await collectStep(store, claude);

    const fresh = memoryStore();
    fresh.writePlan(store.readPlan()!);
    fresh.writeBatches(store.readBatches().map((b) => ({ ...b, slugs: [] })));
    await collectStep(fresh, claude);
    const once = fresh.readGenerated().length;
    expect(once).toBe(6);
    expect(fresh.readBatches()[0].slugs).toHaveLength(6);
    await collectStep(fresh, claude);
    expect(fresh.readGenerated()).toHaveLength(once);
  });

  test('plan → sample → batch → collect → retry → load → publish', async () => {
    const store = memoryStore();
    const bad = new Set<string>();
    const claude = fakeClaude({ bad });

    // Plan 20 dishes in rounds of 8; repeats are skipped.
    const plan = await planStep(store, claude, { total: 20, round: 8 });
    expect(plan).toHaveLength(20);
    expect(new Set(plan.map((b) => b.slug)).size).toBe(20);
    expect(store.readPlan()?.total).toBe(20);
    // Re-running continues instead of starting over.
    await planStep(store, claude, { total: 20, round: 8 });
    expect(store.readPlan()?.briefs).toHaveLength(20);

    // One dish in the batch will come back broken.
    const badSlug = plan[5].slug;
    bad.add(badSlug);

    // Sample 2 now.
    await sampleStep(store, claude, dishesToSend(store, { limit: 2 }));
    expect(claude.calls.now).toBe(2);
    expect(readBank(store)).toHaveLength(6); // 2 dishes × (recipe + quick + high-protein)

    // Naming dishes narrows the batch, but never re-sends one already written.
    const named = [plan[0].slug, plan[7].slug, plan[8].slug, 'not-in-the-plan'];
    expect(submitList(dishesToSend(store), named).map((b) => b.slug)).toEqual([plan[7].slug, plan[8].slug]);
    expect(submitList(dishesToSend(store), named, 1)).toHaveLength(1);
    expect(submitList(dishesToSend(store), undefined, 3)).toHaveLength(3);

    // Batch the rest; one is bad, the last one fails.
    const rest = dishesToSend(store);
    expect(rest).toHaveLength(18);
    claude.finish = false;
    await submitStep(store, claude, rest);
    expect(dishesToSend(store)).toHaveLength(0); // waiting in the batch, not re-sent
    expect((await collectStep(store, claude)).waiting).toBe(1);
    claude.finish = true;
    await collectStep(store, claude);
    const summary = buildStep(store);
    expect(summary).toMatchObject({ dishes: 20, kept: 18, rejected: 1, failed: 1, notGenerated: 0 });
    expect(store.files['report.md']).toMatch(new RegExp(`${plan[5].title}.*steps`));
    expect(store.files['review.md']).toMatch(/High-protein Dish number 0/);

    // Retry picks up the rejected and the failed one only.
    const retry = dishesToSend(store, { retry: true });
    const lastSent = rest[rest.length - 1].slug;
    expect(retry.map((b) => b.slug).sort()).toEqual([lastSent, badSlug].sort());

    // Loading named dishes touches only them and their versions.
    const some = fakeTable();
    const loadedOne = await loadStep(store, some, { slugs: [plan[0].slug] });
    expect(loadedOne).toEqual({ inserted: 3, updated: 0, skipped: 0, replaced: 0 });
    expect([...some.rows.keys()].sort()).toEqual([plan[0].slug, `${plan[0].slug}-high-protein`, `${plan[0].slug}-quick`].sort());

    // Load: main recipes go in before their versions; all drafts.
    const table = fakeTable();
    const first = await loadStep(store, table);
    expect(first).toEqual({ inserted: 54, updated: 0, skipped: 0, replaced: 0 });
    expect([...table.rows.values()].every((r) => r.status === 'draft' && r.origin === 'generated')).toBe(true);

    // Publish everything; loading again leaves published rows alone.
    expect(await publishStep(table)).toBe(54);
    expect(await loadStep(store, table)).toEqual({ inserted: 0, updated: 0, skipped: 54, replaced: 0 });
    expect(await loadStep(store, table, { updatePublished: true })).toEqual({ inserted: 0, updated: 54, skipped: 0, replaced: 0 });
  });

  test('AI-request drafts become planned dishes, and the full recipe replaces the draft', async () => {
    const store = memoryStore();
    const table = fakeTable();
    const aiRow = (recipe: unknown) => ({ status: 'draft' as const, variant_of: null, recipe, origin: 'ai-request' });
    table.rows.set('ai-miso-salmon-bowl', aiRow({
      title: 'Miso salmon bowl', minutes: 25, cuisine: 'Japanese', tags: ['dinner'],
      ingredients: [{ name: 'rice', use: 'some' }, { name: 'salmon', use: 'all' }, { name: 'miso', use: 'some' }],
    }));
    table.rows.set('ai-builtin', aiRow({ title: BUILTIN_RECIPES[0].title, minutes: 10, ingredients: [] }));
    table.rows.set('ai-broken', aiRow({ title: '', minutes: 0 }));
    table.rows.set('published-one', { status: 'published', variant_of: null, recipe: {}, origin: 'generated' });

    const r = await importAiStep(store, table);
    expect(r.added).toEqual([
      expect.objectContaining({ title: 'Miso salmon bowl', slug: 'miso-salmon-bowl', protein: 'seafood', meal: 'dinner', cuisine: 'japanese', minutes: 25, fromDraft: 'ai-miso-salmon-bowl' }),
    ]);
    expect(r).toMatchObject({ repeats: 1, broken: 1, inBank: ['ai-builtin'] });
    // Importing again adds nothing.
    expect((await importAiStep(store, table)).added).toHaveLength(0);

    await sampleStep(store, fakeClaude({ bad: new Set() }), dishesToSend(store));
    buildStep(store);
    const loaded = await loadStep(store, table);
    expect(loaded).toMatchObject({ inserted: 3, replaced: 1 });
    expect(table.rows.has('ai-miso-salmon-bowl')).toBe(false);
    expect(table.rows.get('miso-salmon-bowl')?.origin).toBe('generated');
    // Only drafts are ever deleted.
    expect(await table.deleteDrafts(['published-one'])).toBe(0);
  });

  test('AI-request drafts skip dishes already in the bank, and never reuse a bank id', async () => {
    const table = fakeTable();
    const aiRow = (recipe: unknown) => ({ status: 'draft' as const, variant_of: null, recipe, origin: 'ai-request' });
    const dish = (title: string) => aiRow({ title, minutes: 20, tags: ['dinner'], ingredients: [{ name: 'salmon', use: 'all' }] });
    table.rows.set('chicken-stir-fry', { status: 'published', variant_of: null, recipe: { title: 'Chicken stir-fry' }, origin: 'generated' });
    table.rows.set('old-soup', { status: 'retired', variant_of: null, recipe: { title: 'Old soup' }, origin: 'generated' });
    // Same id as a new dish would get, but another dish.
    table.rows.set('miso-salmon-bowl', { status: 'published', variant_of: null, recipe: { title: 'Miso-glazed salmon over rice' }, origin: 'generated' });
    table.rows.set('ai-chicken-stir-fry', dish('Easy Chicken Stir-Fries'));
    table.rows.set('ai-old-soup', dish('Old Soup'));
    table.rows.set('ai-miso-salmon-bowl', dish('Miso Salmon Bowl'));

    const r = await importAiStep(memoryStore(), table);
    expect(r.inBank.sort()).toEqual(['ai-chicken-stir-fry', 'ai-old-soup']);
    expect(r.added.map((b) => b.slug)).toEqual(['miso-salmon-bowl-2']);
  });

  test('guesses the protein family and meal from an AI recipe', () => {
    expect(guessProtein([{ name: 'tortilla' }, { name: 'black beans' }, { name: 'cheese' }])).toBe('legume');
    expect(guessProtein([{ name: 'bacon', optional: true }, { name: 'spinach' }])).toBe('vegetable');
    expect(guessProtein([{ name: 'ground beef' }, { name: 'egg' }])).toBe('beef');
    expect(guessMeal(['Brunch', 'quick'])).toBe('breakfast');
    expect(guessMeal(['side'])).toBe('side');
    expect(guessMeal([])).toBe('dinner');
  });
});

describe('weekly run', () => {
  const aiRow = (title: string) => ({
    status: 'draft' as const,
    variant_of: null,
    recipe: { title, minutes: 30, cuisine: 'American', tags: ['dinner'], ingredients: [{ name: 'chicken thigh', use: 'all' }] },
    origin: 'ai-request',
  });
  const opts = (over: Partial<WeeklyOptions> = {}): WeeklyOptions => ({ budget: 10, estimate: () => 0.1, waitMs: 0, pollMs: 0, sleep: async () => {}, ...over });

  test('writes every waiting dish, retries once, publishes what passes and clears the drafts', async () => {
    const table = fakeTable();
    table.rows.set('chicken-stir-fry', { status: 'published', variant_of: null, recipe: { title: 'Chicken stir-fry' }, origin: 'generated' });
    for (const t of ['Miso salmon bowl', 'Bad dish', 'Flaky dish', 'Lemon chicken', 'Chicken Stir-Fry']) {
      table.rows.set(`ai-${slugify(t)}`, aiRow(t));
    }
    // Bad dish never passes the checks; Flaky dish passes on its retry. The fake
    // Claude also fails the last dish of every batch (Lemon chicken, twice).
    const bad = new Set(['bad-dish', 'flaky-dish']);
    const claude = fakeClaude({ bad });
    const submit = claude.submitBatch.bind(claude);
    let batches = 0;
    claude.submitBatch = async (briefs) => {
      batches += 1;
      if (batches === 2) bad.delete('flaky-dish');
      return submit(briefs);
    };

    const store = memoryStore();
    const r = await weeklyStep(store, table, claude, opts());
    expect(batches).toBe(2);
    expect(r).toMatchObject({ waiting: false, repeats: 1, sent: 7, later: 0 });
    expect(r.published.map((p) => [p.id, p.versions])).toEqual([
      ['miso-salmon-bowl', ['quick', 'high-protein']],
      ['flaky-dish', ['quick', 'high-protein']],
    ]);
    expect(r.dropped.map((d) => d.title)).toEqual(['Bad dish', 'Lemon chicken']);
    expect(r.dropped[0].why).toMatch(/steps/);
    expect(r.dropped[1].why).toMatch(/overloaded/);

    // Published with their versions; every AI-request draft is gone: written, repeated or dropped.
    const status = (id: string) => table.rows.get(id)?.status;
    for (const id of ['miso-salmon-bowl', 'miso-salmon-bowl-quick', 'miso-salmon-bowl-high-protein', 'flaky-dish']) expect(status(id)).toBe('published');
    expect([...table.rows.values()].filter((x) => x.origin === 'ai-request')).toEqual([]);
    expect(store.readWeekly()?.finishedAt).toBeDefined();
    // Their ids, for the Baby-friendly review of just these.
    expect(store.files['published.txt']).toBe(
      'miso-salmon-bowl,miso-salmon-bowl-quick,miso-salmon-bowl-high-protein,flaky-dish,flaky-dish-quick,flaky-dish-high-protein',
    );

    // The next run starts clean: only what was asked for since.
    table.rows.set('ai-zesty-lime-noodle-salad', aiRow('Zesty lime noodle salad'));
    const next = await weeklyStep(store, table, fakeClaude(), opts());
    expect(next.published.map((p) => p.id)).toEqual([]);
    expect(next.dropped.map((d) => d.title)).toEqual(['Zesty lime noodle salad']); // the fake fails a batch's last dish
    expect(store.readPlan()?.briefs.map((b) => b.slug)).toEqual(['zesty-lime-noodle-salad']);
  });

  test('stops waiting when told, and carries on where it stopped', async () => {
    const table = fakeTable();
    table.rows.set('ai-miso-salmon-bowl', aiRow('Miso salmon bowl'));
    table.rows.set('ai-lemon-chicken', aiRow('Lemon chicken'));
    const claude = fakeClaude();
    claude.finish = false;
    const store = memoryStore();
    const first = await weeklyStep(store, table, claude, opts());
    expect(first).toMatchObject({ waiting: true, sent: 2, published: [] });
    expect(status(table, 'ai-miso-salmon-bowl')).toBe('draft');

    // A request that arrives meanwhile waits for the next run.
    table.rows.set('ai-zesty-lime-noodle-salad', aiRow('Zesty lime noodle salad'));
    claude.finish = true;
    const second = await weeklyStep(store, table, claude, opts());
    expect(second.waiting).toBe(false);
    expect(second.published.map((p) => p.id)).toEqual(['miso-salmon-bowl']);
    expect(store.readPlan()?.briefs.map((b) => b.slug)).toEqual(['miso-salmon-bowl', 'lemon-chicken']);
    expect(status(table, 'ai-zesty-lime-noodle-salad')).toBe('draft');
  });

  test('keeps to the budget and leaves the rest for next week', async () => {
    const table = fakeTable();
    for (const t of ['Miso salmon bowl', 'Lemon chicken', 'Zesty lime noodle salad']) table.rows.set(`ai-${slugify(t)}`, aiRow(t));
    // Every dish is written well and costs the same, as the estimate says.
    const claude = fakeClaude();
    const results = claude.batchResults.bind(claude);
    const usage = { input: 0, output: 100_000, model: DEFAULT_MODEL };
    const perDish = dollars(usage, DEFAULT_MODEL, true)!;
    claude.batchResults = async function* (id) {
      for await (const o of results(id)) yield { slug: o.slug, ok: true as const, set: goodSet(), usage };
    };
    // With 20% headroom, a budget of three dishes fits two.
    const r = await weeklyStep(memoryStore(), table, claude, opts({ budget: 3 * perDish, estimate: (n) => n * perDish }));
    expect(claude.calls.submitted).toBe(2);
    expect(r).toMatchObject({ later: 1, dropped: [] });
    expect(r.published).toHaveLength(2);
    expect(r.usd).toBeCloseTo(2 * perDish);
    expect(status(table, 'ai-zesty-lime-noodle-salad')).toBe('draft');
  });

  test("won't touch a folder that holds another plan", async () => {
    const store = memoryStore();
    store.writePlan({ total: 1, briefs: [brief()] });
    await expect(weeklyStep(store, fakeTable(), fakeClaude(), opts())).rejects.toThrow(/folder of its own/);
    expect(store.readPlan()?.briefs).toHaveLength(1);
  });

  const status = (table: ReturnType<typeof fakeTable>, id: string) => table.rows.get(id)?.status;
});

describe('hand corrections (edits.json)', () => {
  const at = '2026-12-14T20:00:00.000Z';
  const written = (store: ReturnType<typeof memoryStore>, set: GeneratedSet = goodSet()) => {
    store.writePlan({ total: 1, briefs: [brief()] });
    store.appendGenerated([{ slug: 'chicken-stir-fry', ok: true, set, at, via: 'sample' }]);
  };
  const main = (store: ReturnType<typeof memoryStore>) => readBankRows(store).find((e) => e.id === 'chicken-stir-fry')!.recipe;
  const readBankRows = (store: ReturnType<typeof memoryStore>) => readBank(store);

  test('changes steps, ingredients and fields, and can drop a version', () => {
    const out = applyChanges(goodSet(), [
      { version: 'recipe', step: 1, text: 'Slice the chicken thigh thin and the bell pepper into strips.' },
      { version: 'recipe', replace: 'until 165°F', with: 'in two batches until 165°F ($ stays a dollar)' },
      { version: 'recipe', ingredient: 'soy sauce', amount: '2 tbsp' },
      { version: 'recipe', add: { name: 'garlic', use: 'some', optional: false, amount: '2 cloves' }, after: 'bell peppers' },
      { version: 'recipe', ingredient: 'green onion', remove: true },
      { version: 'recipe', fields: { minutes: 35, activeMinutes: 25 } },
      { version: 'recipe', insertStep: 3, text: 'Serve over rice.' },
      { version: 'recipe', insertStep: 4, text: 'Gone again.' },
      { version: 'recipe', removeStep: 4 },
      { version: 'quick', drop: true },
    ]);
    expect(out.recipe.steps).toEqual([
      'Slice the chicken thigh thin and the bell pepper into strips.',
      'Stir-fry the chicken over high heat in two batches until 165°F ($ stays a dollar), add the peppers and soy sauce.',
      'Serve over rice.',
    ]);
    expect(out.recipe.ingredients.map((i) => `${i.amount} ${i.name}`)).toEqual(['1½ lb chicken thigh', '2 bell peppers', '2 cloves garlic', '2 tbsp soy sauce']);
    expect(out.recipe).toMatchObject({ minutes: 35, activeMinutes: 25 });
    expect(out.quick).toBeNull();
    expect(goodSet().quick).not.toBeNull(); // the written set is left alone
  });

  test("a change that can't apply says which and why", () => {
    expect(() => applyChanges(goodSet(), [{ version: 'recipe', step: 9, text: 'x' }])).toThrow(/change 1 \(recipe\): step 9 doesn't exist/);
    expect(() => applyChanges(goodSet(), [{ version: 'recipe', replace: 'the', with: 'a' }])).toThrow(/3 times, not once/);
    expect(() => applyChanges(goodSet(), [{ version: 'recipe', ingredient: 'tofu', amount: '1 lb' }])).toThrow(/no ingredient named "tofu"/);
    expect(() => applyChanges({ ...goodSet(), quick: null }, [{ version: 'quick', step: 1, text: 'x' }])).toThrow(/no quick version/);
    expect(EditsFileSchema.safeParse([{ slug: 'a', base: at, why: 'x', changes: [{ version: 'recipe', step: 1 }] }]).success).toBe(false);
  });

  test('build applies edits made against the current result, and runs the checks on the result', () => {
    const store = memoryStore();
    written(store);
    store.edits.push({ slug: 'chicken-stir-fry', base: at, why: 'more soy', changes: [{ version: 'recipe', ingredient: 'soy sauce', amount: '¼ cup' }] });
    expect(buildStep(store)).toMatchObject({ kept: 1, edited: 1 });
    expect(main(store).ingredients.find((i) => i.name === 'soy sauce')?.amount).toBe('¼ cup');
    expect(store.files['report.md']).toMatch(/Hand-corrected \(edits.json\): 1/);

    // An edit that breaks a check is caught like anything Claude wrote.
    store.edits.push({ slug: 'chicken-stir-fry', base: at, why: 'oops', changes: [{ version: 'recipe', fields: { nutrition: { kcal: 100, protein: 35, carbs: 20, fat: 20 } } }] });
    expect(buildStep(store)).toMatchObject({ kept: 0, rejected: 1 });
  });

  test("an edit that doesn't apply rejects the dish; one for an older result is left out", () => {
    const store = memoryStore();
    written(store);
    store.edits.push({ slug: 'chicken-stir-fry', base: at, why: 'typo', changes: [{ version: 'recipe', replace: 'not in the steps', with: 'x' }] });
    expect(buildStep(store)).toMatchObject({ kept: 0, rejected: 1, edited: 0 });
    expect(store.files['report.md']).toMatch(/a hand edit in edits.json doesn't apply: change 1 \(recipe\)/);

    // Written again since: the old edit no longer applies, and the report says so.
    store.appendGenerated([{ slug: 'chicken-stir-fry', ok: true, set: goodSet(), at: '2026-12-15T09:00:00.000Z', via: 'sample' }]);
    expect(buildStep(store)).toMatchObject({ kept: 1, edited: 0 });
    expect(store.files['report.md']).toMatch(/1 hand edit\(s\) in edits.json left out/);
  });
});

describe('cost', () => {
  const text = (t: string) => [{ type: 'text' as const, text: t, citations: null }];

  test('keeps the token counts each reply reports', () => {
    const msg = { content: text(JSON.stringify(goodSet())), stop_reason: 'end_turn' as const, usage: { input_tokens: 1200, output_tokens: 5000 }, model: 'claude-opus-5-5' };
    expect(outcomeFromMessage('x', msg).usage).toEqual({ input: 1200, output: 5000, model: 'claude-opus-5-5' });
  });

  test('adds up real spending, at half price for batches, and estimates the rest from it', () => {
    const store = memoryStore();
    const at = '2026-12-12T00:00:00Z';
    store.appendGenerated([
      { slug: 'a', ok: true, set: goodSet(), at, via: 'sample', usage: { input: 1000, output: 4000, model: 'claude-opus-5-5' } },
      { slug: 'b', ok: true, set: goodSet(), at, via: 'batch', usage: { input: 1000, output: 6000, model: 'claude-opus-5-5' } },
      { slug: 'c', ok: false, error: 'x', retry: true, at, via: 'batch', usage: { input: 1000, output: 1000, model: 'some-other-model' } },
    ]);
    const s = spending(store);
    // sample: (1000*4 + 4000*20)/1e6 = 0.084; batch: (1000*4 + 6000*20)/1e6/2 = 0.062
    expect(s.usd).toBeCloseTo(0.146, 6);
    expect(s).toMatchObject({ calls: 3, unpriced: 1, perDish: { input: 1000, output: 5000 } });
    // Per-dish averages only count the model asked about.
    expect(spending(store, 'claude-opus-5-5').perDish).toEqual({ input: 1000, output: 5000 });
    expect(spending(store, 'claude-sonnet-5-5').perDish).toBeUndefined();
    // 100 dishes in a batch at 1,000 in + 5,000 out each: (100k*4 + 500k*20)/1e6/2 = $5.20
    expect(estimateCost(100, { batch: true, perDish: s.perDish })).toBe('about $5.20, from your samples');
    expect(estimateCost(300, { batch: true })).toBe('about $24.90, a high guess until you run a sample');
    expect(estimateCost(300, { batch: true, model: 'claude-sonnet-5-5' })).toBe('about $12.45, a high guess until you run a sample');
    expect(dollars({ input: 1e6, output: 1e6 }, 'claude-haiku-5-5', true)).toBeCloseTo(0.3);
  });
});

test('Supabase writes send the key only in the apikey header', async () => {
  const seen: Headers[] = [];
  const base = (async (_url: unknown, init?: RequestInit) => {
    seen.push(new Headers(init?.headers));
    return new Response('[]');
  }) as unknown as typeof fetch;
  const f = apikeyOnly('k', base);
  await f('https://x.supabase.co/rest/v1/recipe_bank', { headers: { apikey: 'k', Authorization: 'Bearer k' } });
  await f('https://x.supabase.co/rest/v1/recipe_bank', { headers: { apikey: 'k', Authorization: 'Bearer user-jwt' } });
  expect(seen[0].get('authorization')).toBeNull();
  expect(seen[0].get('apikey')).toBe('k');
  expect(seen[1].get('authorization')).toBe('Bearer user-jwt');
});

describe('reading every draft from Supabase', () => {
  // The Supabase API returns at most 1,000 rows a response, so a 1,224-row
  // publish stopped at 1,000 until reads were paged.
  const table = Array.from({ length: 2345 }, (_, i) => i);
  const capped = (from: number, to: number) =>
    Promise.resolve({ data: table.slice(from, Math.min(to + 1, from + 1000)), error: null });

  test('reads past the server cap, a page at a time', async () => {
    const calls: number[] = [];
    const rows = await allPages((from, to) => {
      calls.push(from);
      return capped(from, to);
    });
    expect(rows).toEqual(table);
    expect(calls).toEqual([0, 1000, 2000]);
  });

  test('an exact multiple of the page size ends on an empty page', async () => {
    const rows = await allPages((from, to) => Promise.resolve({ data: table.slice(0, 2000).slice(from, to + 1), error: null }));
    expect(rows).toHaveLength(2000);
  });

  test('a failed page stops the read', async () => {
    await expect(
      allPages(() => Promise.resolve({ data: null, error: { message: 'boom' } })),
    ).rejects.toThrow('boom');
  });
});

describe('methodTags', () => {
  const r = (title: string, steps: string[], tags: GeneratedRecipe['tags'] = []) => ({ title, steps, tags }) as GeneratedRecipe;

  it('keeps no-cook only when nothing is heated', () => {
    expect(methodTags(r('No-Cook tuna white bean salad', ['Toss the tuna and beans.', 'Chill in the fridge.']))).toEqual(['no-cook']);
    expect(methodTags(r('No-Cook tuna melt', ['Toast the bread.']))).toEqual([]);
    expect(methodTags(r('Chicken soup', ['Simmer 20 minutes.'], ['no-cook']))).toEqual([]);
  });

  it('keeps no-bake only for chilled, unheated dishes; heat-treated flour is fine', () => {
    expect(methodTags(r('No-Bake cookie dough bars', ['Stir in the heat-treated flour.', 'Refrigerate 2 hours until firm.']))).toEqual(['no-bake']);
    expect(methodTags(r('No-Bake fudge', ['Melt the chocolate in the microwave.', 'Chill until set.']))).toEqual([]);
    expect(methodTags(r('Ninja Creami mango sorbet', ['Freeze the pint 24 hours.', 'Spin in the Ninja Creami on Sorbet.'], ['no-bake']))).toEqual([]);
  });

  it('ignores words that only look like cooking', () => {
    expect(methodTags(r('No-Bake oat cookies', ['Line a baking sheet; nothing is baked.', 'Top with roasted peanuts.', 'Chill 30 minutes.']))).toEqual(['no-bake']);
    expect(methodTags(r('No-Cook cobb salad', ['Slice the hard-boiled eggs.', 'Toss; no heat needed.']))).toEqual(['no-cook']);
    expect(methodTags(r('Mug banana bread', ['Stir in the flour and baking powder.', 'Microwave 90 seconds; use oven mitts.']))).toEqual(['microwave']);
  });

  it('keeps microwave only when the microwave is the cooking method', () => {
    expect(methodTags(r('Mug omelet with ham', ['Microwave on high for 1 minute, until fully set.']))).toEqual(['microwave']);
    expect(methodTags(r('Microwave salmon', ['Microwave 3 minutes.', 'Sear in a skillet.']))).toEqual([]);
  });
});

describe('long waits are never quick', () => {
  const creamiSteps = [
    'Whisk the banana and milk and pour into the pint.',
    'Freeze on a level surface for 24 hours.',
    'Spin on Lite Ice Cream, add the banana, and serve.',
  ];
  const creami = recipe({
    title: 'Banana ice cream',
    minutes: 10,
    activeMinutes: 10,
    tags: ['dessert', 'quick'],
    mainProtein: undefined,
    ingredients: [
      { name: 'banana', use: 'all', optional: false, amount: '2' },
      { name: 'milk', use: 'some', optional: false, amount: '1 cup' },
    ],
    steps: creamiSteps,
  });

  test('deriveTags drops quick when the steps need a long wait', () => {
    expect(deriveTags(creami, 'side')).not.toContain('quick');
    expect(deriveTags(recipe({ ...creami, steps: ['Whisk the banana and milk.', 'Chill 10 minutes, then serve.'] }), 'side')).toContain('quick');
    expect(deriveTags(recipe({ ...creami, steps: ['Whisk the banana and milk.', 'Refrigerate overnight.'] }), 'side')).not.toContain('quick');
    expect(deriveTags(recipe({ ...creami, steps: ['Whisk the banana and milk.', 'Keeps frozen up to 1 month.'] }), 'side')).toContain('quick');
  });

  test('a quick version that still needs a long wait is dropped', () => {
    const set: GeneratedSet = {
      ...goodSet(),
      quick: recipe({
        title: '20-minute chicken stir-fry',
        minutes: 15,
        activeMinutes: 15,
        steps: ['Marinate the chicken thigh in the soy sauce in the fridge for 4 hours.', 'Stir-fry the chicken over high heat until 165°F with the bell pepper.'],
        nutrition: { kcal: 400, protein: 25, carbs: 30, fat: 20 },
      }),
    };
    const r = validateSet(brief(), set);
    expect(r.entries.map((e) => e.variant)).not.toContain('quick');
    expect(r.notes.join(' | ')).toMatch(/quick version dropped: quick version still needs to marinate 4 h/);
  });

  test('no "missing quick version" note for a dish that needs a long wait anyway', () => {
    const slow = recipe({ minutes: 30, steps: [...recipe().steps, 'Cover and refrigerate the chicken thigh overnight.'] });
    const r = validateSet(brief(), { ...goodSetWith(slow), quick: null });
    expect(r.notes.join(' | ')).not.toMatch(/no quick version/);
  });

  test('the prompt asks for waits in the steps and honest minutes', () => {
    expect(RECIPE_SYSTEM).toMatch(/active \+ cook time/);
    // A 20-minute version only when there's a real shortcut to the same dish.
    expect(RECIPE_SYSTEM).toMatch(/already takes 20 minutes or less, set quick to null/);
    expect(RECIPE_SYSTEM).toMatch(/no real shortcut gets the dish to 20 minutes/);
    expect(RECIPE_SYSTEM).toMatch(/freeze on a level surface for 24 hours/);
  });
});

describe('retag dry run', () => {
  const row = (id: string, steps: string[], over: Partial<BankRow> = {}): BankRow => ({
    id,
    variant_of: null,
    variant: null,
    tags: ['quick'],
    minutes: 10,
    recipe: { id, title: id, minutes: 10, kind: 'recipe', tags: ['quick'], ingredients: [{ name: 'banana', use: 'all' }], steps },
    ...over,
  });

  test('lists quick rows with a long wait and quick versions to unpublish, and counts', () => {
    const rep = retagReport([
      row('creami', ['Freeze 24 hours.']),
      row('oats', ['Refrigerate at least 6 hours or overnight (up to 4 days).']),
      row('toast', ['Toast and serve. Keeps 2 days.']),
      row('dish-quick', ['Marinate 4 hours in the fridge.'], { variant: 'quick', variant_of: 'dish' }),
      row('pie', ['Refrigerate 4 hours.'], { tags: ['dessert'], minutes: 250, recipe: { ...row('pie', ['Refrigerate 4 hours.']).recipe, minutes: 250, tags: ['dessert'] } }),
    ]);
    expect(rep.quickTagBefore).toBe(4);
    expect(rep.quickTagAfter).toBe(1);
    expect(rep.dropQuickTag.map((x) => x.id)).toEqual(['creami', 'oats', 'dish-quick']);
    expect(rep.dropQuickTag[0].wait).toBe('freeze 24 h');
    expect(rep.unpublishQuick.map((x) => x.id)).toEqual(['dish-quick']);
    expect(rep.waitsByKind).toEqual({ freeze: 1, chill: 1, marinate: 1 });
    expect(rep.under20Before).toBe(4);
    expect(rep.under20After).toBe(1);
    expect(formatReport(rep)).toMatch(/Dry run: nothing was changed/);
  });
});

describe('sweets say so in their tags', () => {
  const sweet = (title: string, tags: string[], steps: string[]): Recipe => ({
    id: title,
    title,
    minutes: 30,
    kind: 'recipe',
    tags,
    ingredients: [{ name: 'flour', use: 'some' }],
    steps,
    source: 'bank',
  });
  const OVEN = ['Heat the oven to 350°F.', 'Bake 25 minutes.'];

  test('desserts get dessert (and baking when baked), and lose side', () => {
    expect(sweetTags(sweet('Banana bread', ['breakfast', 'vegetarian'], OVEN))).toEqual(['baking', 'breakfast', 'dessert', 'vegetarian']);
    expect(sweetTags(sweet('No-Bake Oreo cheesecake', ['no-bake', 'side'], ['Press the crust.', 'Chill 4 hours.']))).toEqual(['dessert', 'no-bake']);
    expect(sweetTags(sweet('Ninja Creami mango sorbet', ['quick', 'side'], ['Blend.', 'Freeze 24 hours, then spin.']))).toEqual(['dessert', 'quick']);
    // Microwaved, not baked.
    expect(sweetTags(sweet('Mug chocolate lava cake', ['microwave', 'side'], ['Microwave 70 seconds.']))).toEqual(['dessert', 'microwave']);
  });

  test("a mention of something baked doesn't make a bake", () => {
    const curd = sweet('Stovetop lemon curd', ['dessert'], ['Whisk over low heat until thick.', 'Spoon it into a baked tart shell.']);
    expect(sweetTags(curd)).toEqual(['dessert']);
  });

  test('savory dishes are left alone', () => {
    const cups = sweet('20-minute green chile relleno muffin cups', ['breakfast', 'quick'], OVEN);
    expect(sweetTags(cups)).toBe(cups.tags);
    const sides = sweet('Honey roasted carrots', ['side'], ['Roast in the oven at 425°F.']);
    expect(sweetTags(sides)).toBe(sides.tags);
  });

  test('the build tags sweets the model left untagged', () => {
    const muffins = recipe({
      title: 'Blueberry muffins',
      tags: ['breakfast'],
      mainProtein: '',
      servings: 12,
      ingredients: [
        { name: 'flour', use: 'some', optional: false, amount: '2 cups' },
        { name: 'blueberries', use: 'all', optional: false, amount: '1½ cups' },
      ],
      steps: ['Heat the oven to 375°F.', 'Mix the flour and blueberries, then bake 20 minutes.'],
      nutrition: { kcal: 200, protein: 4, carbs: 32, fat: 6 },
    });
    const r = validateSet(brief({ slug: 'blueberry-muffins', title: 'Blueberry muffins', meal: 'breakfast', protein: 'sweet' }), { recipe: muffins });
    expect(r.rejected).toEqual([]);
    expect(r.entries[0].recipe.tags).toEqual(expect.arrayContaining(['baking', 'breakfast', 'dessert']));
  });

  test('retag --desserts lists only rows that change, and writes them back published', async () => {
    const row = (id: string, title: string, tags: string[], steps: string[]): BankRow => ({
      id,
      variant_of: null,
      variant: null,
      tags,
      minutes: 30,
      recipe: sweet(title, tags, steps),
    });
    const rows = [
      row('banana-bread', 'Banana bread', ['breakfast'], OVEN),
      row('oreo', 'No-Bake Oreo cheesecake', ['no-bake', 'side'], ['Chill 4 hours.']),
      row('done', 'Chocolate chip cookies', ['baking', 'dessert'], OVEN),
      row('stir-fry', 'Chicken stir-fry', ['dinner'], ['Stir-fry.']),
    ];
    const list = sweetRetags(rows);
    expect(list.map((x) => [x.id, x.after])).toEqual([
      ['banana-bread', ['baking', 'breakfast', 'dessert']],
      ['oreo', ['dessert', 'no-bake']],
    ]);
    const text = formatSweetRetags(list, true);
    expect(text).toMatch(/Sweets to retag: 2/);
    expect(text).toMatch(/\+dessert 2, \+baking 1, -side 1/);
    expect(text).toMatch(/oreo \| No-Bake Oreo cheesecake \| \+dessert -side/);
    expect(text).toMatch(/Dry run: nothing was changed/);

    const table = fakeTable();
    for (const r of rows) table.rows.set(r.id, { status: 'published', variant_of: null, recipe: r.recipe, origin: 'bank' });
    expect(await applySweetRetags(table, list)).toBe(2);
    expect((table.rows.get('oreo')!.recipe as Recipe).tags).toEqual(['dessert', 'no-bake']);
    expect(table.rows.get('oreo')!.status).toBe('published');
    expect(table.rows.get('done')!.recipe).toBe(rows[2].recipe);
  });
});

describe('desserts and baking in the bank', () => {
  const cookies = (over: Partial<GeneratedRecipe> = {}) =>
    recipe({
      title: 'Chewy chocolate chip cookies',
      tags: ['dessert', 'baking'],
      servings: 24,
      mainProtein: '',
      ingredients: [
        { name: 'butter', use: 'all', optional: false, amount: '1 cup (2 sticks), softened' },
        { name: 'flour', use: 'some', optional: false, amount: '2¼ cups' },
        { name: 'chocolate chip', use: 'all', optional: false, amount: '2 cups' },
      ],
      steps: [
        'Heat the oven to 375°F and line a baking sheet with parchment.',
        'Cream the butter, then stir in the flour and chocolate chips.',
        'Bake 9-11 minutes, until golden at the edges. Cool 5 minutes on the sheet.',
      ],
      nutrition: { kcal: 160, protein: 2, carbs: 20, fat: 8 },
      ...over,
    });

  test('desserts get a real share of the plan, with their own protein family', () => {
    const t = targetsFor(700);
    expect(t.meal.dessert).toBe(70);
    // Every dessert is "sweet": the two caps have to agree.
    expect(t.protein.sweet).toBe(t.meal.dessert);
    expect(Object.values(t.meal).reduce((a, b) => a + b, 0)).toBe(700);
    expect(Object.values(t.protein).reduce((a, b) => a + b, 0)).toBe(700);
  });

  test('a batch of cookies serves what it makes; a dinner for 24 is still a mistake', () => {
    expect(checkRecipe(cookies())).toEqual([]);
    expect(checkRecipe(recipe({ servings: 24 })).join()).toMatch(/servings 24/);
    expect(checkRecipe(cookies({ servings: 60 })).join()).toMatch(/servings 60/);
  });

  test('"baking" only when it goes in the oven; a savory bread from the dessert meal is no dessert', () => {
    expect(deriveTags(cookies(), 'dessert')).toEqual(expect.arrayContaining(['dessert', 'baking']));
    const focaccia = cookies({
      title: 'Rosemary garlic focaccia',
      tags: ['baking', 'side'],
      steps: ['Let the dough rise 1 hour.', 'Bake at 425°F for 20-25 minutes, until golden.'],
    });
    expect(deriveTags(focaccia, 'dessert')).toEqual(expect.arrayContaining(['baking', 'side']));
    expect(deriveTags(focaccia, 'dessert')).not.toContain('dessert');
    // Other meals still tag themselves.
    expect(deriveTags(recipe({ tags: [] }), 'dinner')).toContain('dinner');
    const bark = cookies({
      title: 'No-bake frozen yogurt bark',
      tags: ['dessert', 'baking', 'no-bake'],
      steps: ['Spread the yogurt on a lined tray and top with berries.', 'Freeze until firm, at least 3 hours.'],
    });
    expect(deriveTags(bark, 'dessert')).toEqual(expect.arrayContaining(['dessert', 'no-bake']));
    expect(deriveTags(bark, 'dessert')).not.toContain('baking');
  });

  test('desserts people asked the AI for come in as desserts', () => {
    expect(guessMeal(['dessert'])).toBe('dessert');
    expect(guessMeal(['baking', 'breakfast'])).toBe('dessert');
    const d = dishFromAiDraft({
      id: 'ai-brownies',
      recipe: { title: 'Fudgy brownies', minutes: 45, tags: ['dessert'], ingredients: [{ name: 'egg' }, { name: 'butter' }] },
    } as AiDraft);
    expect(d).toEqual(expect.objectContaining({ meal: 'dessert', protein: 'sweet' }));
  });

  test('the prompts ask for baking that works', () => {
    expect(PLAN_SYSTEM).toMatch(/dessert \(desserts and baking\)/);
    expect(PLAN_SYSTEM).toMatch(/cookies and bars/);
    expect(RECIPE_SYSTEM).toMatch(/oven temperature, the pan and its size/);
    expect(RECIPE_SYSTEM).toMatch(/24 cookies = 24 servings/);
  });
});
