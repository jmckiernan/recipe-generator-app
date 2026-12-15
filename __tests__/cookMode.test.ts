import { formatClock, formatDuration, parseStepTimes, stepTimers } from '../src/domain/cookTimes';
import { cookChecklist, cookSteps, stepParts } from '../src/domain/cookMode';
import { applySwaps, decodeSwaps, encodeSwaps, haveLabel, swapOptions, SWAPS, swapsListedFor, type SwapContext } from '../src/domain/swaps';
import { changesForCooking, findItemFor } from '../src/domain/inventory';
import { violatesAllergies } from '../src/domain/taste';
import type { InventoryItem, Recipe } from '../src/domain/types';
import { BUILTIN_RECIPES } from '../src/data/recipes';

const times = (s: string) => parseStepTimes(s).map((t) => [t.seconds, t.label]);

describe('step timers', () => {
  test('minutes, hours and seconds', () => {
    expect(times('Simmer 10 minutes, stirring now and then.')).toEqual([[600, '10 min']]);
    expect(times('Rest for 5 min.')).toEqual([[300, '5 min']]);
    expect(times('Roast 1 hour.')).toEqual([[3600, '1 hr']]);
    expect(times('Microwave 30 seconds.')).toEqual([[30, '30 sec']]);
    expect(times('Braise 1½ hours')).toEqual([[5400, '1½ hr']]);
    expect(times('Cook 1 hour 15 minutes')).toEqual([[4500, '1 hr 15 min']]);
    expect(times('Cook 1 hr and 15 min')).toEqual([[4500, '1 hr 15 min']]);
    expect(times('Let it rest half an hour')).toEqual([[1800, '30 min']]);
    expect(times('Chill for an hour')).toEqual([[3600, '1 hr']]);
    expect(times('a 5-minute rest')).toEqual([[300, '5 min']]);
  });
  test('a range uses the lower number and shows the range', () => {
    expect(times('Bake 25–30 min until golden.')).toEqual([[1500, '25–30 min']]);
    expect(times('Bake 25-30 minutes')).toEqual([[1500, '25–30 min']]);
    expect(times('Cook 3 to 4 minutes per side')).toEqual([[180, '3–4 min']]);
    expect(times('Simmer 1-2 hours')).toEqual([[3600, '1–2 hr']]);
  });
  test('several times in one step', () => {
    expect(times('Sear 2 minutes per side, then bake 12–15 minutes.')).toEqual([
      [120, '2 min'],
      [720, '12–15 min'],
    ]);
  });
  test('not times', () => {
    expect(times('Heat a pan over medium heat.')).toEqual([]);
    expect(times('Add 2 minced garlic cloves and 1 cup rice.')).toEqual([]);
    expect(times('Preheat the oven to 400°F.')).toEqual([]);
    expect(times('Cook 0 minutes')).toEqual([]);
  });
  test('formatting', () => {
    expect(formatClock(599)).toBe('9:59');
    expect(formatClock(3725)).toBe('1:02:05');
    expect(formatClock(-3)).toBe('0:00');
    expect(formatDuration(45)).toBe('45 sec');
    expect(formatDuration(7200)).toBe('2 hr');
  });
  test('cook mode offers no timer for a limit or a warning', () => {
    const timers = (st: string) => stepTimers(st).map((x) => x.label);
    expect(timers("Let them macerate 15 minutes, tossing once halfway. Don't leave them much past an hour or they go mushy.")).toEqual(['15 min']);
    expect(timers('Steep 3 minutes; longer than 5 minutes and it turns bitter.')).toEqual(['3 min']);
    expect(timers('Marinate 30 minutes or up to 2 hours. Serve within 30 minutes.')).toEqual(['30 min']);
    expect(timers('Do not cook beyond 2 minutes, or more than about 3 minutes.')).toEqual([]);
    expect(timers('Sear no more than 2 minutes per side.')).toEqual(['2 min']);
    expect(timers("Don't stir for 2 minutes, then bake 20-25 minutes.")).toEqual(['2 min', '20–25 min']);
    // The full list still has them, for the wait-time checks that read it.
    expect(parseStepTimes("Don't leave them much past an hour.").map((x) => x.label)).toEqual(['1 hr']);
  });
  test('built-in recipes parse without throwing', () => {
    for (const r of BUILTIN_RECIPES) for (const st of r.steps) for (const t of parseStepTimes(st)) expect(t.seconds).toBeGreaterThan(0);
  });
});

const recipe = (over: Partial<Recipe> = {}): Recipe => ({
  id: 'r',
  title: 'Pancakes',
  minutes: 20,
  kind: 'recipe',
  tags: [],
  ingredients: [
    { name: 'flour', use: 'some', amount: '1 cup' },
    { name: 'buttermilk', use: 'all', amount: '1 cup' },
    { name: 'egg', use: 'some', amount: '1' },
  ],
  steps: ['Whisk everything.', 'Cook 2 minutes per side.'],
  ...over,
});

describe('cook mode steps and checklist', () => {
  test('recipe steps are scaled for the batch', () => {
    const r = recipe({ steps: ['Whisk in 1 cup buttermilk.', 'Cook 2 minutes per side.'] });
    expect(cookSteps(r, 2)).toEqual([{ text: 'Whisk in 2 cups buttermilk.' }, { text: 'Cook 2 minutes per side.' }]);
  });
  test('recipes with no steps, and one-step quick ideas, get one "Put it together" step', () => {
    expect(cookSteps(recipe({ steps: [] }))).toEqual([{ title: 'Put it together', text: expect.any(String) }]);
    const a = cookSteps(recipe({ kind: 'assembly', steps: ['Toast the bread. Add the egg.'] }));
    expect(a).toEqual([{ title: 'Put it together', text: 'Toast the bread. Add the egg.' }]);
  });
  test('a quick idea with several steps gets a page per step, not one wall of text', () => {
    const a = cookSteps(recipe({ kind: 'assembly', steps: ['Toast the bread.', ' ', 'Add the egg.'] }));
    expect(a).toEqual([{ text: 'Toast the bread.' }, { text: 'Add the egg.' }]);
  });
  test('checklist scales amounts and shows swaps', () => {
    const sw = SWAPS.find((x) => x.id === 'buttermilk-milk-lemon')!;
    const list = cookChecklist(recipe(), 2, { buttermilk: sw }, () => undefined);
    expect(list.map((i) => i.label)).toEqual(['2 cups flour', '2 cups buttermilk', '2 eggs']);
    expect(list[1].swap).toEqual({ foods: 'milk + lemon', ratio: sw.ratio, note: sw.note });
    expect(list[0].swap).toBeUndefined();
  });
  test('checklist puts a note in the amount after the name', () => {
    const r = recipe({
      ingredients: [
        { name: 'strawberry', use: 'all', amount: '1 lb ripe, hulled and quartered (halved if small)' },
        { name: 'balsamic vinegar', use: 'some', amount: '1½ tbsp, preferably aged' },
        { name: 'avocado', use: 'all', amount: '2, diced' },
        { name: 'chicken thigh', use: 'all', amount: '6 bone-in, skin-on' },
      ],
    });
    expect(cookChecklist(r, 1, {}, () => undefined).map((i) => i.label)).toEqual([
      '1 lb ripe strawberry, hulled and quartered (halved if small)',
      '1½ tbsp balsamic vinegar, preferably aged',
      '2 avocados, diced',
      '6 bone-in, skin-on chicken thigh',
    ]);
  });
  test('checklist falls back to the amounts table', () => {
    const r = recipe({ ingredients: [{ name: 'onion', use: 'half' }] });
    expect(cookChecklist(r, 1, {}, (n) => (n === 'onion' ? '1 medium' : undefined))[0].label).toBe('1 medium onion');
  });
});

describe('a step is broken into short paragraphs', () => {
  const texts = (s: string) => stepParts(s).map((p) => p.text);

  test('one paragraph per sentence', () => {
    expect(
      texts(
        "Rinse the strawberries, pat them dry, then hull and quarter them. Put them in a wide bowl! Toss gently? Don't bruise them.",
      ),
    ).toEqual(['Rinse the strawberries, pat them dry, then hull and quarter them.', 'Put them in a wide bowl!', 'Toss gently?', "Don't bruise them."]);
  });
  test('a one-sentence step stays whole, and blank text gives nothing', () => {
    expect(texts('Cook 2 minutes per side.')).toEqual(['Cook 2 minutes per side.']);
    expect(texts('   ')).toEqual([]);
  });
  test('numbers, abbreviations and lowercase words after a period do not split a sentence', () => {
    expect(texts('Add 1.5 cups milk and cook 3-4 min. per side, e.g. Parmesan or cheddar.')).toEqual([
      'Add 1.5 cups milk and cook 3-4 min. per side, e.g. Parmesan or cheddar.',
    ]);
  });
  test('quotes and brackets stay with their sentence', () => {
    expect(texts('Say "when." Then pour (slowly.) Done.')).toEqual(['Say "when."', 'Then pour (slowly.)', 'Done.']);
  });
  test('"ready when" sentences are marked as the cue to look for', () => {
    const parts = stepParts(
      "Let them macerate 15 minutes. They're ready when a glossy syrup has pooled. It’s done when golden. You'll know by the smell. Ready when soft. Serve.",
    );
    expect(parts.map((p) => p.cue)).toEqual([false, true, true, true, true, false]);
    expect(stepParts('Están listas cuando suelten jugo.')[0].cue).toBe(true);
    expect(stepParts('Cook until ready, when you like.')[0].cue).toBe(false);
  });
});

const item = (id: number, name: string, over: Partial<InventoryItem> = {}): InventoryItem => ({
  id,
  name,
  category: 'dairy',
  location: 'fridge',
  count: 1,
  qtyLevel: 'full',
  purchasedAt: '2026-01-01',
  expiresAt: '2099-01-01',
  expiryEstimated: true,
  ...over,
});

const ctxFor = (items: InventoryItem[], over: Partial<SwapContext> = {}): SwapContext => ({
  have: (n) => !!findItemFor(items, n),
  allergies: [],
  dislikes: [],
  ...over,
});

describe('ingredient swaps', () => {
  test('the table is a good size, with ratios and notes, and unique ids', () => {
    expect(SWAPS.length).toBeGreaterThanOrEqual(40);
    expect(SWAPS.length).toBeLessThanOrEqual(80);
    expect(new Set(SWAPS.map((s) => s.id)).size).toBe(SWAPS.length);
    for (const s of SWAPS) {
      expect(s.ratio && s.note).toBeTruthy();
      expect(s.for.length && s.use.length).toBeTruthy();
      // A swap never uses the food it replaces.
      for (const f of s.for) expect(s.use).not.toContain(f);
    }
  });
  test('only offers swaps you have the food for', () => {
    const items = [item(1, 'milk'), item(2, 'lemon')];
    const { ready, buy } = swapOptions('buttermilk', ctxFor(items));
    expect(ready.map((s) => s.id)).toEqual(['buttermilk-milk-lemon']);
    expect(buy.map((s) => s.id)).toContain('buttermilk-yogurt');
    expect(haveLabel(ready[0])).toBe('you have both');
    expect(swapOptions('buttermilk', ctxFor([item(1, 'milk')])).ready).toEqual([]);
  });
  test('staples count as having it', () => {
    const items = [item(1, 'milk')];
    const ctx = ctxFor(items, { have: (n) => n === 'white vinegar' || !!findItemFor(items, n) });
    expect(swapOptions('buttermilk', ctx).ready.map((s) => s.id)).toEqual(['buttermilk-milk-vinegar']);
  });
  test('matching follows the food, not the word', () => {
    expect(swapsListedFor('unsalted butter').map((s) => s.id)).toContain('butter-oil');
    expect(swapsListedFor('peanut butter')).toEqual([]);
    expect(swapsListedFor('coconut milk').map((s) => s.id)).toEqual(['coconut-milk-cream']);
    expect(swapsListedFor('fresh basil').map((s) => s.id)).toEqual(['basil-dried']);
    expect(swapsListedFor('heavy cream').length).toBeGreaterThan(0);
    expect(swapsListedFor('ice cream')).toEqual([]);
    // A spread with garlic in its name isn't garlic.
    expect(swapsListedFor('garlic and herb cheese spread')).toEqual([]);
  });
  test('never suggests an allergen for whoever you are cooking for', () => {
    const items = [item(1, 'milk'), item(2, 'lemon'), item(3, 'plain yogurt'), item(4, 'oat milk')];
    expect(swapOptions('buttermilk', ctxFor(items, { allergies: ['dairy'] })).ready).toEqual([]);
    expect(swapOptions('buttermilk', ctxFor(items, { allergies: ['dairy'] })).buy).toEqual([]);
    const eggSwaps = swapOptions('egg', ctxFor([item(5, 'banana')], { allergies: ['egg'] }));
    expect(eggSwaps.ready.map((s) => s.id)).toEqual(['egg-banana']);
    // Every offered swap passes the same allergy check the rest of the app uses.
    for (const allergy of ['dairy', 'gluten', 'soy', 'nuts', 'egg', 'shellfish', 'fish', 'sesame']) {
      for (const s of SWAPS) {
        const offered = swapOptions(s.for[0], { have: () => true, allergies: [allergy], dislikes: [] }).ready;
        for (const o of offered) {
          expect(violatesAllergies({ ...recipe(), ingredients: o.use.map((name) => ({ name, use: 'some' as const })) }, [allergy])).toBe(false);
        }
      }
    }
  });
  test('respects dislikes', () => {
    const items = [item(1, 'onion'), item(2, 'shallot')];
    expect(swapOptions('shallot', ctxFor(items)).ready.map((s) => s.id)).toEqual(['shallot-onion']);
    expect(swapOptions('shallot', ctxFor(items, { dislikes: ['onions'] })).ready).toEqual([]);
  });
  test('a chosen swap covers the ingredient and the I-made-this deduction takes the swap foods', () => {
    const items = [item(1, 'flour', { category: 'grain' }), item(2, 'milk'), item(3, 'lemon', { category: 'fruit' }), item(4, 'egg', { category: 'eggs', count: 6 })];
    const sw = SWAPS.find((x) => x.id === 'buttermilk-milk-lemon')!;
    const cooked = applySwaps(recipe(), { buttermilk: sw });
    expect(cooked.ingredients.map((i) => [i.name, i.use])).toEqual([
      ['flour', 'some'],
      ['milk', 'all'],
      ['lemon', 'some'],
      ['egg', 'some'],
    ]);
    expect(cooked.ingredients.filter((i) => !findItemFor(items, i.name))).toEqual([]);
    const changes = changesForCooking(items, cooked, []);
    expect(changes.map((c) => c.name).sort()).toEqual(['egg', 'flour', 'lemon', 'milk']);
    expect(changes.find((c) => c.name === 'milk')?.kind).toBe('remove');
    expect(applySwaps(recipe(), {})).toEqual(recipe());
  });
  test('swaps go through a link and come back safely', () => {
    const sw = SWAPS.find((x) => x.id === 'buttermilk-milk-lemon')!;
    const param = encodeSwaps({ buttermilk: sw });
    expect(param).toBe('buttermilk~buttermilk-milk-lemon');
    const safe = { allergies: [], dislikes: [] };
    expect(decodeSwaps(param, recipe(), safe)).toEqual({ buttermilk: sw });
    expect(decodeSwaps(param, recipe(), { allergies: ['dairy'], dislikes: [] })).toEqual({});
    expect(decodeSwaps('buttermilk~shallot-onion|egg~nope|garlic~garlic-powder', recipe(), safe)).toEqual({});
    expect(decodeSwaps(undefined, recipe(), safe)).toEqual({});
  });
});
