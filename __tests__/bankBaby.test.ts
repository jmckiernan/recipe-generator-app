// The one-time Baby-friendly review of the published bank (scripts/recipe-bank/baby.ts):
// what Claude is sent, how replies are read, which recipes are picked, and the whole
// sample → batch → collect → load flow with a fake Claude and a fake bank.

import {
  BABY_SYSTEM,
  MAX_TIP_CHARS,
  babyCollectStep,
  babyEstimateUsd,
  babyLoadPlan,
  babyLoadStep,
  babyMemoryStore,
  babyOutcomeFromMessage,
  babyPrompt,
  babyQueue,
  babyReviewText,
  babySampleStep,
  babySpending,
  babySubmitStep,
  customIdFor,
  recipeSig,
  spread,
  toBabyReview,
  verdictFromReply,
  type BabyClient,
  type BabyItem,
  type BabyOutcome,
  type BabyReply,
  type BabyTable,
  type BabyWrite,
  type LiveRow,
} from '../scripts/recipe-bank/baby';
import { budgetCheck, DEFAULT_MODEL, type BatchInfo } from '../scripts/recipe-bank/claude';
import { babyReviewTips, isBabyFriendly } from '../src/domain/baby';
import { parseBankRecipe } from '../src/sync/bank';
import { getLanguage, setLanguage } from '../src/i18n';
import type { Recipe, RecipeIngredient } from '../src/domain/types';

afterEach(() => setLanguage('en'));

const ing = (name: string, amount?: string, extra: Partial<RecipeIngredient> = {}): RecipeIngredient => ({ name, use: 'all', amount, ...extra });

const LONG_ID = 'sheet-pan-lemon-herb-chicken-thighs-with-potatoes-and-green-beans-high-protein';

const recipe = (id: string, over: Partial<Recipe> = {}): Recipe => ({
  id,
  source: 'bank',
  title: 'Chicken and rice',
  minutes: 30,
  kind: 'recipe',
  tags: ['dinner'],
  servings: 4,
  ingredients: [ing('chicken breast', '1 lb'), ing('rice', '1 cup'), ing('salt', '½ tsp'), ing('parsley', '2 tbsp', { optional: true })],
  steps: ['Cook the rice.', 'Season the chicken breast with salt and cook until 165°F.', 'Slice and serve over the rice.'],
  nutrition: { kcal: 400, protein: 35, carbs: 40, fat: 10 },
  ...over,
});

const row = (id: string, over: Partial<Recipe> = {}, variantOf: string | null = null): LiveRow => ({
  id,
  variant_of: variantOf,
  variant: variantOf ? 'quick' : null,
  tags: ['dinner'],
  minutes: 30,
  recipe: recipe(id, over),
  updated_at: '2026-11-01T10:00:00.000000+00:00',
});

/** The published bank in these tests. */
const bank = (): LiveRow[] => [
  row('chicken-and-rice'),
  row('chicken-and-rice-quick', { title: '20-minute chicken and rice', minutes: 20 }, 'chicken-and-rice'),
  // The rules say no: a review can't change that, so it isn't reviewed.
  row('red-curry', { title: 'Thai red curry', ingredients: [ing('chicken thigh', '1 lb'), ing('red curry paste', '3 tbsp'), ing('coconut milk', '1 can')] }),
  // Already reviewed in the bank.
  row('oatmeal', { title: 'Banana oatmeal', ingredients: [ing('rolled oats', '1 cup'), ing('banana', '1')], steps: ['Simmer the oats with the mashed banana.'], baby: { ok: true } }),
  row(LONG_ID, { title: 'Sheet-pan lemon herb chicken (high-protein)' }),
];

const reply = (over: Partial<BabyReply> = {}): BabyReply => ({
  babyFriendly: true,
  why: 'Plain chicken and rice; the salt can be left off.',
  tips: ['Serve the chicken in finger-length strips.'],
  tipsEs: ['Sirve el pollo en tiras del largo de un dedo.'],
  ...over,
});

const message = (body: unknown, stop: 'end_turn' | 'refusal' | 'max_tokens' = 'end_turn', text?: string) => ({
  content: [{ type: 'text' as const, text: text ?? JSON.stringify(body), citations: null }],
  stop_reason: stop,
  usage: { input_tokens: 1500, output_tokens: 800 },
  model: DEFAULT_MODEL,
});

/** A fake Claude: says no to anything titled "No:", yes with a tip to the rest. */
function fakeClaude(): BabyClient & { batches: Map<string, BabyItem[]>; ended: Set<string>; nowCalls: number } {
  const verdict = (it: BabyItem): BabyOutcome =>
    babyOutcomeFromMessage(
      it.id,
      message(it.title.startsWith('No:') ? reply({ babyFriendly: false, why: 'Sticky glaze on every piece.', tips: [], tipsEs: [] }) : reply()),
    );
  const fake = {
    batches: new Map<string, BabyItem[]>(),
    ended: new Set<string>(),
    nowCalls: 0,
    async reviewNow(it: BabyItem) {
      fake.nowCalls += 1;
      return verdict(it);
    },
    async submitBatch(items: BabyItem[]) {
      const id = `msgbatch_${fake.batches.size + 1}`;
      fake.batches.set(id, items);
      return id;
    },
    async batchInfo(id: string): Promise<BatchInfo> {
      const done = fake.ended.has(id);
      const n = fake.batches.get(id)?.length ?? 0;
      return { id, status: done ? 'ended' : 'in_progress', counts: { processing: done ? 0 : n, succeeded: done ? n : 0, errored: 0, canceled: 0, expired: 0 } };
    },
    async *batchResults(id: string) {
      // Out of order, and keyed by custom_id, as the API does.
      for (const it of [...(fake.batches.get(id) ?? [])].reverse()) yield { ...verdict(it), id: customIdFor(it.id) };
    },
  };
  return fake;
}

/** A fake bank table that remembers what was written. */
function fakeTable(opts: { stale?: string[] } = {}): BabyTable & { writes: BabyWrite[] } {
  const writes: BabyWrite[] = [];
  return {
    writes,
    async setBaby(w) {
      if (opts.stale?.includes(w.id)) return false;
      writes.push(w);
      return true;
    },
  };
}

describe('what Claude is asked', () => {
  test('the recipe as written, with the tips the app already gives (in English)', () => {
    setLanguage('es');
    const text = babyPrompt(recipe('x'));
    expect(text).toContain('Recipe: Chicken and rice (serves 4)');
    expect(text).toContain('- 1 lb chicken breast');
    expect(text).toContain('- 2 tbsp parsley (optional)');
    expect(text).toContain('2. Season the chicken breast with salt and cook until 165°F.');
    expect(text).toContain('The app already shows these tips');
    expect(text).toContain('Set aside the baby’s portion before you add salt.');
    // The app's language is left as it was.
    expect(getLanguage()).toBe('es');
  });

  test('says so when the app has no tips', () => {
    const plain = recipe('x', { ingredients: [ing('rolled oats', '1 cup'), ing('banana', '1')], steps: ['Simmer the oats with the mashed banana.'] });
    expect(babyPrompt(plain)).toContain('The app shows no tips for this recipe.');
  });

  test('the instructions: only a no or tips, allergens are fine, Mexican Spanish', () => {
    expect(BABY_SYSTEM).toContain('6 months or older');
    expect(BABY_SYSTEM).toContain('Common allergens');
    expect(BABY_SYSTEM).toContain('Spanish as spoken in Mexico');
    expect(BABY_SYSTEM).toMatch(/up to three tips/);
    // Long enough for the prompt cache (512 tokens on current models), and it never changes per recipe.
    expect(BABY_SYSTEM.length).toBeGreaterThan(2048);
  });
});

describe('reading replies', () => {
  test('a yes keeps up to three tips, in pairs', () => {
    const v = verdictFromReply(reply({ tips: ['a', 'b', 'c', 'd'], tipsEs: ['A', 'B', 'C', 'D'] }));
    expect(v).toEqual({ ok: true, why: 'Plain chicken and rice; the salt can be left off.', tips: ['a', 'b', 'c'], tipsEs: ['A', 'B', 'C'] });
  });

  test('a no has no tips', () => {
    expect(verdictFromReply(reply({ babyFriendly: false })).tips).toEqual([]);
  });

  test('English and Spanish that don’t line up: no tips rather than half of them', () => {
    const v = verdictFromReply(reply({ tips: ['a', 'b'], tipsEs: ['A'] }));
    expect(v.ok).toBe(true);
    expect(v.tips).toEqual([]);
    expect(v.tipsEs).toEqual([]);
  });

  test('empty or overlong tips are dropped with their translation, and spaces tidied', () => {
    const long = 'x'.repeat(MAX_TIP_CHARS + 1);
    const v = verdictFromReply(reply({ tips: ['  Mash  the beans. ', '', long], tipsEs: ['Machaca los frijoles.', 'algo', 'corto'] }));
    expect(v.tips).toEqual(['Mash the beans.']);
    expect(v.tipsEs).toEqual(['Machaca los frijoles.']);
  });

  test('messages: usage kept; refusals, cut-off and broken replies can be tried again', () => {
    const ok = babyOutcomeFromMessage('a', message(reply()));
    expect(ok).toMatchObject({ id: 'a', ok: true, usage: { input: 1500, output: 800, model: DEFAULT_MODEL } });
    expect(babyOutcomeFromMessage('a', message(reply(), 'refusal'))).toMatchObject({ ok: false, retry: true, error: 'declined by a safety check' });
    expect(babyOutcomeFromMessage('a', message(reply(), 'max_tokens'))).toMatchObject({ ok: false, retry: true });
    expect(babyOutcomeFromMessage('a', message(null, 'end_turn', 'not json'))).toMatchObject({ ok: false, error: 'reply was not JSON' });
    expect(babyOutcomeFromMessage('a', message({ babyFriendly: 'yes' }))).toMatchObject({ ok: false, retry: true });
  });

  test('what the app stores: the reason stays here; tips only with a yes', () => {
    expect(toBabyReview({ ok: true, why: 'w', tips: ['t'], tipsEs: ['T'] })).toEqual({ ok: true, tips: ['t'], tipsEs: ['T'] });
    expect(toBabyReview({ ok: true, why: 'w', tips: [], tipsEs: [] })).toEqual({ ok: true });
    expect(toBabyReview({ ok: false, why: 'w', tips: [], tipsEs: [] })).toEqual({ ok: false });
  });
});

describe('which recipes', () => {
  test('ids for a batch fit its 64-character limit, and stay apart', () => {
    expect(customIdFor('chicken-and-rice')).toBe('chicken-and-rice');
    expect(LONG_ID.length).toBeGreaterThan(64);
    const long = customIdFor(LONG_ID);
    expect(long).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    expect(long).not.toBe(customIdFor(`${LONG_ID}-2`));
    expect(customIdFor(LONG_ID)).toBe(long);
  });

  test('a recipe’s fingerprint changes when what the review read changes', () => {
    const r = recipe('x');
    expect(recipeSig(r)).toBe(recipeSig(recipe('x')));
    expect(recipeSig({ ...r, ingredients: [ing('chicken breast', '2 lb'), ...r.ingredients.slice(1)] })).not.toBe(recipeSig(r));
    expect(recipeSig({ ...r, steps: [...r.steps, 'Serve.'] })).not.toBe(recipeSig(r));
    // Tags and an earlier review aren't what it read.
    expect(recipeSig({ ...r, tags: ['lunch'], baby: { ok: true } })).toBe(recipeSig(r));
  });

  test('only recipes the rules pass, without a review, not sent already', () => {
    const store = babyMemoryStore();
    const q = babyQueue(bank(), store);
    expect(q.map((i) => i.id)).toEqual(['chicken-and-rice', 'chicken-and-rice-quick', LONG_ID]);
    expect(q[0].sig).toBe(recipeSig(bank()[0].recipe));
    expect(babyQueue(bank(), store, { ids: ['chicken-and-rice', 'red-curry'] }).map((i) => i.id)).toEqual(['chicken-and-rice']);
    expect(babyQueue(bank(), store, { limit: 1 })).toHaveLength(1);
  });

  test('a sample spreads through the list', () => {
    expect(spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3)).toEqual([1, 4, 7]);
    expect(spread([1, 2], 5)).toEqual([1, 2]);
    expect(spread([1, 2], 0)).toEqual([]);
  });
});

describe('the review, start to finish', () => {
  test('sample → batch → collect → read → load', async () => {
    const store = babyMemoryStore();
    const claude = fakeClaude();
    const rows = bank();
    rows[1].recipe.title = 'No: 20-minute chicken and rice';

    // A sample, right now.
    const [first] = babyQueue(rows, store);
    const sample = await babySampleStep(store, claude, [first]);
    expect(sample[0]).toMatchObject({ id: 'chicken-and-rice', ok: true, via: 'sample' });
    expect(babyQueue(rows, store).map((i) => i.id)).toEqual(['chicken-and-rice-quick', LONG_ID]);

    // The rest as a batch: not sent twice while it runs.
    const batch = await babySubmitStep(store, claude, babyQueue(rows, store));
    expect(batch).toBe('msgbatch_1');
    expect(babyQueue(rows, store)).toEqual([]);
    expect(await babyCollectStep(store, claude)).toEqual({ collected: 0, waiting: 1 });

    claude.ended.add('msgbatch_1');
    expect(await babyCollectStep(store, claude)).toEqual({ collected: 2, waiting: 0 });
    // Results come back under the batch's ids and are matched to the recipes.
    expect(store.read().map((l) => l.id).sort()).toEqual(['chicken-and-rice', 'chicken-and-rice-quick', LONG_ID].sort());
    expect(babyQueue(rows, store)).toEqual([]);

    // Written out for a person, "no" first.
    const text = babyReviewText(store);
    expect(text).toContain('Reviewed: 3 recipes. Yes: 2 (2 with tips). No: 1.');
    expect(text).toMatch(/## No \(1\)\n\n- \*\*No: 20-minute chicken and rice\*\* \(`chicken-and-rice-quick`\): Sticky glaze on every piece\./);
    expect(text).toContain('  - Serve the chicken in finger-length strips. / Sirve el pollo en tiras del largo de un dedo.');

    // Loading: the long id is written under its real id; the bank's own review of the oatmeal is left alone.
    const plan = babyLoadPlan(rows, store);
    expect(plan.write.map((w) => w.id)).toEqual(['chicken-and-rice', 'chicken-and-rice-quick', LONG_ID]);
    expect(plan.write[1].recipe.baby).toEqual({ ok: false });
    expect(plan.write[0].updatedAt).toBe('2026-11-01T10:00:00.000000+00:00');
    const table = fakeTable();
    expect(await babyLoadStep(plan, table)).toEqual({ written: 3, skipped: [] });

    // What phones get: the review survives the download, and the app reads it.
    const phone = parseBankRecipe({ id: 'chicken-and-rice', recipe: table.writes[0].recipe, status: 'published', variant_of: null, variant: null, updated_at: 'x' })!;
    expect(phone.baby).toEqual({ ok: true, tips: ['Serve the chicken in finger-length strips.'], tipsEs: ['Sirve el pollo en tiras del largo de un dedo.'] });
    expect(isBabyFriendly(phone)).toBe(true);
    expect(babyReviewTips(phone, 'es')).toEqual(['Sirve el pollo en tiras del largo de un dedo.']);
    const no = parseBankRecipe({ id: 'chicken-and-rice-quick', recipe: table.writes[1].recipe, status: 'published', variant_of: 'chicken-and-rice', variant: 'quick', updated_at: 'x' })!;
    expect(isBabyFriendly(no)).toBe(false);

    // Loaded: nothing left to write or review.
    const after = rows.map((r) => ({ ...r, recipe: table.writes.find((w) => w.id === r.id)?.recipe ?? r.recipe }));
    expect(babyLoadPlan(after, store)).toMatchObject({ write: [], same: 3 });
    expect(babyQueue(after, store)).toEqual([]);
  });

  test('a recipe edited after its review is left out, and reviewed again', async () => {
    const store = babyMemoryStore();
    const rows = bank();
    await babySampleStep(store, fakeClaude(), babyQueue(rows, store, { ids: ['chicken-and-rice'] }));
    rows[0].recipe = { ...rows[0].recipe, ingredients: [...rows[0].recipe.ingredients, ing('soy sauce', '1 tsp')] };
    const plan = babyLoadPlan(rows, store);
    expect(plan.write).toEqual([]);
    expect(plan.changed).toEqual([{ id: 'chicken-and-rice', title: 'Chicken and rice' }]);
    expect(babyQueue(rows, store).map((i) => i.id)).toContain('chicken-and-rice');
  });

  test('a row that changed while loading is left alone and reported', async () => {
    const store = babyMemoryStore();
    const rows = bank();
    await babySampleStep(store, fakeClaude(), babyQueue(rows, store));
    const table = fakeTable({ stale: [LONG_ID] });
    expect(await babyLoadStep(babyLoadPlan(rows, store), table)).toEqual({ written: 2, skipped: [LONG_ID] });
  });

  test('failed reviews are tried again only when asked', async () => {
    const store = babyMemoryStore();
    const rows = bank();
    const failing: BabyClient = { ...fakeClaude(), reviewNow: async (it) => ({ id: it.id, ok: false, error: 'overloaded_error: busy', retry: true }) };
    await babySampleStep(store, failing, babyQueue(rows, store, { ids: ['chicken-and-rice'] }));
    expect(babyQueue(rows, store).map((i) => i.id)).not.toContain('chicken-and-rice');
    expect(babyQueue(rows, store, { retry: true }).map((i) => i.id)).toContain('chicken-and-rice');
    expect(babyReviewText(store)).toContain('chicken-and-rice`): overloaded_error: busy');
    expect(babyLoadPlan(rows, store).write).toEqual([]);
  });

  test('a lost results file: collect downloads the batch again', async () => {
    const store = babyMemoryStore();
    const claude = fakeClaude();
    await babySubmitStep(store, claude, babyQueue(bank(), store));
    claude.ended.add('msgbatch_1');
    await babyCollectStep(store, claude);
    // A wiped machine: the batch record survived (it's committed), the results didn't.
    const fresh = babyMemoryStore();
    fresh.writeBatches(store.readBatches());
    const log: string[] = [];
    expect(await babyCollectStep(fresh, claude, (m) => log.push(m))).toEqual({ collected: 3, waiting: 0 });
    expect(log[0]).toContain('downloading them again');
  });
});

describe('cost', () => {
  test('real spending at half price for batches, and estimates from it', async () => {
    const store = babyMemoryStore();
    const claude = fakeClaude();
    await babySampleStep(store, claude, babyQueue(bank(), store, { limit: 1 }));
    // 1500 in at $4/M + 800 out at $20/M = $0.022, full price.
    expect(babySpending(store).usd).toBeCloseTo(0.022);
    await babySubmitStep(store, claude, babyQueue(bank(), store));
    claude.ended.add('msgbatch_1');
    await babyCollectStep(store, claude);
    const s = babySpending(store, DEFAULT_MODEL);
    expect(s.calls).toBe(3);
    expect(s.usd).toBeCloseTo(0.022 + 2 * 0.011);
    expect(s.perReview).toEqual({ input: 1500, output: 800 });
    expect(babyEstimateUsd(100, { batch: true, perReview: s.perReview })).toBeCloseTo(1.1);
    // Before any sample: the planning guess, on the high side.
    expect(babyEstimateUsd(1000, { batch: true })).toBeCloseTo(19);
    expect(babyEstimateUsd(10, { batch: true, model: 'some-new-model' })).toBeUndefined();
  });

  test('the budget check leaves headroom and says how many fit', () => {
    expect(budgetCheck(1, 10, 100, 15)).toEqual({ ok: true });
    // 1 + 12 * 1.2 = 15.4 > 15: 14 dollars left, 0.144 a review → 97.
    expect(budgetCheck(1, 12, 100, 15)).toEqual({ ok: false, fits: 97 });
    expect(budgetCheck(20, 1, 10, 15)).toEqual({ ok: false, fits: 0 });
  });
});
