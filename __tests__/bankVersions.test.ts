import { pickVersion, versionsByMain, withVersions } from '../src/domain/bankVersions';
import { bankCoverage, ENOUGH_GOOD_MATCHES, isGoodMatch } from '../src/domain/bankFirst';
import { planWeek } from '../src/domain/weekPlan';
import { suggest } from '../src/domain/matcher';
import { matchesTypes } from '../src/domain/recipeTypes';
import { estimateMacros, recipeMacros } from '../src/domain/nutrition';
import { estimateKcal, makeVariant } from '../src/domain/variants';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Profile, Recipe, Suggestion } from '../src/domain/types';

const profile: Profile = {
  likes: [], dislikes: [], allergies: [], staples: DEFAULT_STAPLES, favoriteRestaurants: [], favoriteSites: [],
  goal: 'maintain', expiryWarnDays: 2, notifyHour: 16, notifyMinute: 0,
};

const ings = (...names: string[]) => names.map((name) => ({ name, use: 'some' as const }));

const curry: Recipe = {
  id: 'chicken-curry', title: 'Chicken curry', minutes: 45, kind: 'recipe', source: 'bank', tags: ['dinner'],
  ingredients: ings('chicken thigh', 'onion', 'coconut milk', 'rice'), steps: ['Cook the chicken thigh, onion, coconut milk; serve on rice.'],
  nutrition: { kcal: 620, protein: 26, carbs: 60, fat: 28 },
};
const quick: Recipe = {
  ...curry, id: 'chicken-curry-quick', title: '20-minute chicken curry', minutes: 20, tags: ['dinner', 'quick'],
  variantOf: 'chicken-curry', variant: 'quick', nutrition: { kcal: 600, protein: 25, carbs: 60, fat: 26 },
};
const strong: Recipe = {
  ...curry, id: 'chicken-curry-high-protein', title: 'High-protein chicken curry', minutes: 45, tags: ['dinner', 'high-protein'],
  variantOf: 'chicken-curry', variant: 'high-protein', nutrition: { kcal: 700, protein: 44, carbs: 58, fat: 28 },
};
const versions = versionsByMain([quick, strong]);

describe('bank versions', () => {
  it('groups versions under their dish and ignores rows that are not versions', () => {
    const map = versionsByMain([quick, strong, curry]);
    expect([...map.keys()]).toEqual(['chicken-curry']);
    expect(map.get('chicken-curry')).toEqual({ quick, highProtein: strong });
  });

  it('keeps the dish when nothing calls for a version', () => {
    expect(pickVersion(curry, versions.get(curry.id), {})).toBe(curry);
    expect(pickVersion(curry, undefined, { maxMinutes: 15 })).toBe(curry);
  });

  it('uses the 20-minute version when the dish takes longer than the time limit', () => {
    expect(pickVersion(curry, versions.get(curry.id), { maxMinutes: 30 })).toBe(quick);
    // Even the quick version is too slow: the dish stays and the time filter drops it.
    expect(pickVersion(curry, versions.get(curry.id), { maxMinutes: 15 })).toBe(curry);
  });

  it('uses the high-protein version when "High protein" is picked and it fits the time', () => {
    expect(pickVersion(curry, versions.get(curry.id), { types: ['high-protein'] })).toBe(strong);
    expect(pickVersion(curry, versions.get(curry.id), { types: ['high-protein'], maxMinutes: 30 })).toBe(quick);
  });

  it('shows each dish once in suggestions, in the version asked for', () => {
    const fridge: InventoryItem[] = ['chicken thigh', 'onion', 'coconut milk', 'rice'].map((name, i) => ({
      id: i + 1, name, category: 'other', location: 'fridge', count: 1, qtyLevel: 'full',
      purchasedAt: '2026-12-08', expiresAt: '2026-12-20', expiryEstimated: true,
    }));
    // On a fixed day, before the food's expiry: run on a later day, the food is past it and nothing matches.
    const today = new Date('2026-12-10T18:00:00');
    const pick = (filters: Parameters<typeof suggest>[4]) =>
      suggest(withVersions([curry], versions, filters), fridge, profile, [], filters, today).map((s) => s.recipe.id);
    expect(pick({ canBuy: 0 })).toEqual(['chicken-curry']);
    expect(pick({ canBuy: 0, maxMinutes: 30 })).toEqual(['chicken-curry-quick']);
    // 26 g isn't high protein by the recipe's own numbers; the 44 g version is.
    expect(matchesTypes(curry, ['high-protein'])).toBe(false);
    expect(pick({ canBuy: 0, types: ['high-protein'] })).toEqual(['chicken-curry-high-protein']);
  });

  it('plans the version that fits, and never plans a dish and its version on two nights', () => {
    const fridge: InventoryItem[] = ['chicken thigh', 'onion', 'coconut milk', 'rice'].map((name, i) => ({
      id: i + 1, name, category: 'other', location: 'pantry', count: 9, qtyLevel: 'full',
      purchasedAt: '2026-12-08', expiresAt: '2027-06-01', expiryEstimated: true,
    }));
    const start = new Date('2026-12-10T18:00:00');
    const plan = planWeek([curry], fridge, profile, [], { days: 3, canBuy: 0, maxMinutes: 30, versions }, start);
    expect(plan.days.map((d) => d.recipeId)).toEqual(['chicken-curry-quick', undefined, undefined]);

    // A night already set to the dish itself blocks its versions on other nights too.
    const fixed = planWeek([curry], fridge, profile, [], {
      days: 2, canBuy: 0, types: ['high-protein'], versions, fixed: { '2026-12-10': 'chicken-curry' },
    }, start);
    expect(fixed.days.map((d) => d.recipeId)).toEqual(['chicken-curry', undefined]);

    // A version locked in earlier is still found after the filters change.
    const locked = planWeek([curry], fridge, profile, [], {
      days: 1, canBuy: 0, versions, fixed: { '2026-12-10': 'chicken-curry-high-protein' },
    }, start);
    expect(locked.days[0].title).toBe('High-protein chicken curry');
  });
});

describe('real nutrition', () => {
  it('is used as-is for the recipe and adjusted for lighter and hearty versions', () => {
    expect(recipeMacros(curry)).toEqual(curry.nutrition);
    expect(estimateKcal(curry)).toBe(620);
    expect(makeVariant(curry, 'classic').macros).toEqual(curry.nutrition);

    const est = estimateMacros(curry);
    for (const style of ['lighter', 'hearty'] as const) {
      const v = makeVariant(curry, style);
      const plain = makeVariant({ ...curry, nutrition: undefined }, style);
      // Same change as the estimate makes, applied to the real numbers.
      expect(v.macros.protein).toBe(26 + plain.macros.protein - est.protein);
      expect(v.recipe.nutrition).toEqual(v.macros);
    }
    expect(makeVariant(curry, 'lighter').kcal).toBeLessThan(620);
    expect(makeVariant(curry, 'hearty').kcal).toBeGreaterThan(620);
  });

  it('never goes below zero', () => {
    const tiny: Recipe = { ...curry, nutrition: { kcal: 40, protein: 1, carbs: 2, fat: 0 } };
    const m = makeVariant(tiny, 'lighter').macros;
    expect(Math.min(m.kcal, m.protein, m.carbs, m.fat)).toBeGreaterThanOrEqual(0);
  });

  it('decides the high-protein type when present, and the estimate decides otherwise (never the tags)', () => {
    expect(matchesTypes(strong, ['high-protein'])).toBe(true);
    expect(matchesTypes(curry, ['high-protein'])).toBe(false); // 26 g
    const plain: Recipe = {
      ...curry, nutrition: undefined, servings: 4,
      ingredients: [{ name: 'chicken thigh', use: 'all', amount: '2 lb' }, ...ings('onion', 'coconut milk', 'rice')],
    };
    expect(matchesTypes(plain, ['high-protein'])).toBe(true);
    const little: Recipe = { ...plain, tags: ['dinner', 'high-protein'], ingredients: [{ name: 'chicken thigh', use: 'some', amount: '8 oz' }] };
    expect(matchesTypes(little, ['high-protein'])).toBe(false);
  });
});

describe('bank first, AI second', () => {
  const sg = (over: Partial<Suggestion> & { source?: Recipe['source'] } = {}): Suggestion => ({
    recipe: { ...curry, source: over.source ?? 'bank' },
    have: ['chicken thigh', 'rice'],
    missing: [],
    usesExpiring: [],
    score: 1,
    reasons: [],
    ...over,
  });
  const food = (n: number, leftovers = 0): InventoryItem[] =>
    Array.from({ length: n + leftovers }, (_, i) => ({
      id: i, name: `food ${i}`, category: i < n ? 'produce' : 'leftovers', location: 'fridge', count: 1, qtyLevel: 'full',
      purchasedAt: '2026-12-08', expiresAt: '2026-12-20', expiryEstimated: true,
    }));

  it('counts a match as good when it uses two of your foods, your only food, or something expiring', () => {
    expect(isGoodMatch(sg(), 5)).toBe(true);
    expect(isGoodMatch(sg({ have: ['rice'] }), 5)).toBe(false);
    expect(isGoodMatch(sg({ have: ['rice'] }), 1)).toBe(true);
    expect(isGoodMatch(sg({ have: ['rice'], usesExpiring: ['rice'] }), 5)).toBe(true);
  });

  it('offers AI ideas when the bank has fewer than three good matches', () => {
    expect(ENOUGH_GOOD_MATCHES).toBe(3);
    expect(bankCoverage([sg(), sg(), sg()], food(4))).toEqual({ good: 3, offerAi: false });
    expect(bankCoverage([sg(), sg(), sg({ have: ['rice'] })], food(4))).toEqual({ good: 2, offerAi: true });
    // AI ideas already on screen don't count as bank matches.
    expect(bankCoverage([sg(), sg(), sg({ source: 'ai' })], food(4))).toEqual({ good: 2, offerAi: true });
    // An empty kitchen (leftovers only) gets the "add food" card, not an AI offer.
    expect(bankCoverage([], food(0, 2)).offerAi).toBe(false);
  });
});
