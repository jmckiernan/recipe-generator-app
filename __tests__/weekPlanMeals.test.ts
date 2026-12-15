// Breakfast, lunch and dinner in the week plan: which meals are planned, the kinds
// that apply to each, leftovers for lunch, and turning meals on and off mid-week.

import {
  MEAL_MINUTES,
  everyMealTypes,
  makesLeftovers,
  planMeals,
  planWeek,
  reopenAhead,
  setMealOn,
  slotsOf,
  withSlots,
  type PlannedDay,
  type WeekPlanOptions,
} from '../src/domain/weekPlan';
import { fitsMeal, isSide } from '../src/domain/recipeTypes';
import { recipeMatchesTypes } from '../src/domain/recipeFacts';
import { addDays, categorize } from '../src/domain/shelfLife';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';

const START = new Date('2026-12-10T18:00:00');
let nextId = 1;
function item(name: string, daysLeft: number, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: nextId++, name, category: categorize(name), location: 'fridge', count: 1, qtyLevel: 'full',
    purchasedAt: '2026-12-08', expiresAt: addDays('2026-12-10', daysLeft), expiryEstimated: true, ...extra,
  };
}
const profile: Profile = {
  likes: [], dislikes: [], allergies: [], staples: DEFAULT_STAPLES, favoriteRestaurants: [], favoriteSites: [], favoriteCreators: [], myStores: [],
  goal: 'maintain', expiryWarnDays: 2, notifyHour: 16, notifyMinute: 0,
};
const fridge = () => [
  item('chicken', 1, { count: 2 }),
  item('ground beef', 3),
  item('salmon', 2),
  item('rice', 300),
  item('bell pepper', 6, { count: 3 }),
  item('onion', 20, { count: 3 }),
  item('potato', 20, { count: 4 }),
  item('sausage', 5),
  item('egg', 20, { count: 12 }),
  item('cheese', 20),
  item('tortilla', 9),
  item('tomato', 5, { count: 4 }),
  item('cucumber', 5),
  item('bread', 4),
  item('milk', 6),
  item('yogurt', 8),
  item('banana', 4, { count: 4 }),
  item('spinach', 3),
  item('pasta', 300),
  item('lettuce', 4),
];
const byId = new Map(BUILTIN_RECIPES.map((r) => [r.id, r]));
const recipeOf = (p: PlannedDay): Recipe => {
  const r = byId.get(p.recipeId!);
  if (!r) throw new Error(`unknown recipe ${p.recipeId}`);
  return r;
};
const ALL_MEALS: WeekPlanOptions['meals'] = ['breakfast', 'lunch', 'dinner'];
const plan = (opts: Partial<WeekPlanOptions> = {}, recipes: Recipe[] = BUILTIN_RECIPES) =>
  planWeek(recipes, fridge(), profile, [], { days: 7, canBuy: 1, meals: ALL_MEALS, ...opts }, START);

describe('which meals a plan has', () => {
  test('dinner only unless breakfast or lunch is turned on, always in meal order', () => {
    expect(planMeals({})).toEqual(['dinner']);
    expect(planMeals({ meals: [] })).toEqual(['dinner']);
    expect(planMeals({ meals: ['dinner', 'breakfast'] })).toEqual(['breakfast', 'dinner']);
    expect(planMeals({ meals: ['lunch'] })).toEqual(['lunch']);
  });

  test("dinner's choices are the plan's own fixed and skip; breakfast and lunch have their own", () => {
    const p = { fixed: { '2026-12-10': 'chili' }, skip: ['2026-12-11'], lunch: { fixed: { '2026-12-10': 'soup' }, skip: [] } };
    expect(slotsOf(p, 'dinner')).toEqual({ fixed: { '2026-12-10': 'chili' }, skip: ['2026-12-11'] });
    expect(slotsOf(p, 'lunch')).toEqual({ fixed: { '2026-12-10': 'soup' }, skip: [] });
    expect(slotsOf(p, 'breakfast')).toEqual({ fixed: {}, skip: [] });
    expect(withSlots(p, 'dinner', { fixed: {}, skip: [] })).toMatchObject({ fixed: {}, skip: [], lunch: p.lunch });
    expect(withSlots(p, 'breakfast', { fixed: { '2026-12-12': 'oats' }, skip: [] }).breakfast).toEqual({ fixed: { '2026-12-12': 'oats' }, skip: [] });
  });

  test('a meal turned on mid-week starts today: the days already gone are left out', () => {
    const p = { start: '2026-12-10', days: 7, fixed: { '2026-12-10': 'chili' }, skip: [] };
    const on = setMealOn(p, 'breakfast', true, '2026-12-12');
    expect(on.meals).toEqual(['breakfast', 'dinner']);
    expect(on.breakfast).toEqual({ fixed: {}, skip: ['2026-12-10', '2026-12-11'] });
    expect(on.fixed).toEqual(p.fixed);
    const out = planWeek(BUILTIN_RECIPES, fridge(), profile, [], { canBuy: 1, ...on }, START);
    expect(out.breakfasts!.slice(0, 2).every((b) => !b.recipeId)).toBe(true);
    expect(out.breakfasts!.slice(2).some((b) => b.recipeId)).toBe(true);
  });

  test('a meal turned off loses its choices; the last meal stays on', () => {
    const p = { start: '2026-12-10', days: 7, fixed: {}, skip: [], meals: ['lunch', 'dinner'] as WeekPlanOptions['meals'], lunch: { fixed: { '2026-12-11': 'soup' }, skip: ['2026-12-12'] } };
    const off = setMealOn(p, 'lunch', false, '2026-12-12');
    expect(off.meals).toEqual(['dinner']);
    expect(off.lunch).toEqual({ fixed: {}, skip: [] });
    const dinnerOnly = { start: '2026-12-10', days: 7, fixed: {}, skip: [] };
    expect(setMealOn(dinnerOnly, 'dinner', false, '2026-12-12')).toBe(dinnerOnly);
    expect(setMealOn(dinnerOnly, 'dinner', true, '2026-12-12')).toBe(dinnerOnly);
    // Dinner can go once another meal is on.
    expect(setMealOn(p, 'dinner', false, '2026-12-12').meals).toEqual(['lunch']);
  });

  test('re-opening the days ahead keeps the meals already eaten', () => {
    const p = {
      fixed: { '2026-12-10': 'a', '2026-12-12': 'b' },
      skip: [],
      lunch: { fixed: { '2026-12-11': 'c', '2026-12-13': 'd' }, skip: ['2026-12-14'] },
      breakfast: { fixed: { '2026-12-13': 'e' }, skip: [] },
    };
    const next = reopenAhead(p, ['lunch'], '2026-12-12');
    expect(next.lunch).toEqual({ fixed: { '2026-12-11': 'c' }, skip: ['2026-12-14'] });
    expect(next.fixed).toEqual(p.fixed);
    expect(next.breakfast).toEqual(p.breakfast);
    expect(reopenAhead(p, ['dinner'], '2026-12-12').fixed).toEqual({ '2026-12-10': 'a' });
  });

  test('only high protein, vegetarian and light apply to every meal', () => {
    expect(everyMealTypes(['pasta', 'vegetarian', 'high-protein', 'soup'])).toEqual(['vegetarian', 'high-protein']);
    expect(everyMealTypes(undefined)).toEqual([]);
  });
});

describe('planning breakfast and lunch', () => {
  test('a dinner-only plan is the same plan as before', () => {
    const before = planWeek(BUILTIN_RECIPES, fridge(), profile, [], { days: 7, canBuy: 1 }, START);
    expect(plan({ meals: ['dinner'] })).toEqual(before);
    expect(plan({ meals: undefined })).toEqual(before);
    expect(before.breakfasts).toBeUndefined();
    expect(before.lunches).toBeUndefined();
  });

  test('each day gets a quick breakfast, a lunch and a dinner, each the right kind of dish', () => {
    const p = plan();
    expect(p.breakfasts).toHaveLength(7);
    expect(p.lunches).toHaveLength(7);
    expect(p.days).toHaveLength(7);
    expect(p.breakfasts!.map((b) => b.date)).toEqual(p.days.map((d) => d.date));
    for (const b of p.breakfasts!.filter((x) => x.recipeId)) {
      expect(fitsMeal(recipeOf(b), 'breakfast')).toBe(true);
      expect(recipeOf(b).minutes).toBeLessThanOrEqual(MEAL_MINUTES.breakfast);
    }
    for (const l of p.lunches!.filter((x) => x.recipeId)) {
      expect(fitsMeal(recipeOf(l), 'lunch')).toBe(true);
      expect(isSide(recipeOf(l))).toBe(false);
      expect(recipeOf(l).minutes).toBeLessThanOrEqual(MEAL_MINUTES.lunch);
    }
    expect(p.breakfasts!.filter((b) => b.recipeId).length).toBeGreaterThanOrEqual(6);
    expect(p.lunches!.filter((l) => l.recipeId).length).toBeGreaterThanOrEqual(6);
    // No dish twice in a day, and lunches and dinners don't repeat across the week.
    p.days.forEach((d, i) => {
      const ids = [p.breakfasts![i].recipeId, p.lunches![i].recipeId, d.recipeId].filter(Boolean);
      expect(new Set(ids).size).toBe(ids.length);
    });
    const mains = [...p.lunches!, ...p.days].map((x) => x.recipeId).filter(Boolean);
    expect(new Set(mains).size).toBe(mains.length);
  });

  test('food is counted once across all meals', () => {
    // One salmon, nothing to buy: at most one meal of the week can rely on it.
    const p = plan({ canBuy: 0 });
    const salmon = [...p.breakfasts!, ...p.lunches!, ...p.days].filter(
      (x) => x.recipeId && recipeOf(x).ingredients.some((i) => i.name === 'salmon' && !i.optional) && !x.missing.includes('salmon'),
    );
    expect(salmon.length).toBeLessThanOrEqual(1);
  });

  test('the shopping list covers breakfast and lunch too', () => {
    const p = plan();
    const needed = [...p.breakfasts!, ...p.lunches!, ...p.days].flatMap((x) => x.missing);
    expect(needed.length).toBeGreaterThan(0);
    for (const n of needed) expect(p.shopping).toContain(n);
  });

  test('a skipped breakfast stays empty; a chosen lunch is kept', () => {
    const p = plan({ breakfast: { fixed: {}, skip: ['2026-12-11'] }, lunch: { fixed: { '2026-12-12': 'tomato-soup' }, skip: [] } });
    expect(p.breakfasts![1]).toEqual({ date: '2026-12-11', usesExpiring: [], missing: [], reasons: [] });
    expect(p.lunches![2].recipeId).toBe('tomato-soup');
  });

  test('vegetarian applies to every meal; a dinner kind like pasta only to dinner', () => {
    const veg = plan({ types: ['vegetarian'] });
    for (const x of [...veg.breakfasts!, ...veg.lunches!].filter((y) => y.recipeId)) {
      expect(recipeMatchesTypes(recipeOf(x), ['vegetarian']) || x.offType).toBeTruthy();
    }
    expect(veg.lunches!.filter((x) => x.recipeId && !x.offType).length).toBeGreaterThan(0);
    const pasta = plan({ types: ['pasta'] });
    expect([...pasta.breakfasts!, ...pasta.lunches!].some((x) => x.offType)).toBe(false);
  });

  test('without dinner: breakfast only, and the dinner list is empty days', () => {
    const p = plan({ meals: ['breakfast'] });
    expect(p.lunches).toBeUndefined();
    expect(p.days.every((d) => !d.recipeId && d.reasons.length === 0)).toBe(true);
    expect(p.breakfasts!.filter((b) => b.recipeId).length).toBeGreaterThanOrEqual(6);
  });
});

describe('leftovers for lunch', () => {
  test('only dishes that keep are cooked double: not salads, tacos, sandwiches or breakfasts', () => {
    expect(makesLeftovers(byId.get('chicken-stir-fry')!)).toBe(true);
    expect(makesLeftovers(byId.get('tomato-soup')!)).toBe(true);
    expect(makesLeftovers(byId.get('caprese')!)).toBe(false);
    expect(makesLeftovers(byId.get('beef-tacos')!)).toBe(false);
    expect(makesLeftovers(byId.get('turkey-sandwich')!)).toBe(false);
    expect(makesLeftovers(byId.get('egg-toast')!)).toBe(false);
  });

  test("lunch is last night's dinner, cooked double, with nothing to cook or buy", () => {
    const p = plan({ leftoverLunch: true });
    const lunches = p.lunches!;
    // The first day has no dinner before it: lunch is cooked.
    expect(lunches[0].recipeId).toBeDefined();
    expect(lunches[0].leftoversOf).toBeUndefined();
    let leftovers = 0;
    for (let i = 1; i < 7; i++) {
      const dinner = p.days[i - 1];
      if (dinner.extraForLunch) {
        leftovers++;
        expect(lunches[i]).toEqual({ date: lunches[i].date, title: dinner.title, leftoversOf: dinner.recipeId, usesExpiring: [], missing: [], reasons: [] });
        expect(makesLeftovers(recipeOf(dinner))).toBe(true);
      } else {
        expect(lunches[i].leftoversOf).toBeUndefined();
      }
    }
    expect(leftovers).toBeGreaterThanOrEqual(3);
    // Nothing after the plan's last day to cook for.
    expect(p.days[6].extraForLunch).toBeUndefined();
  });

  test('a dinner that does not keep leaves the next lunch to cook', () => {
    const p = plan({ leftoverLunch: true, fixed: { '2026-12-11': 'caprese' } });
    expect(p.days[1].recipeId).toBe('caprese');
    expect(p.days[1].extraForLunch).toBeUndefined();
    expect(p.lunches![2].leftoversOf).toBeUndefined();
    expect(p.lunches![2].recipeId).toBeDefined();
  });

  test('no double batch for a lunch that is skipped, chosen, or to be cooked', () => {
    const base = { leftoverLunch: true, fixed: { '2026-12-11': 'tomato-soup', '2026-12-12': 'chicken-stir-fry', '2026-12-13': 'pasta-pomodoro' } };
    const p = plan({ ...base, lunch: { fixed: { '2026-12-13': 'grilled-cheese' }, skip: ['2026-12-12'] }, cookLunch: ['2026-12-14'] });
    // Lunch on the 12th skipped: the 11th's soup is cooked once.
    expect(p.days[1].extraForLunch).toBeUndefined();
    expect(p.lunches![2].recipeId).toBeUndefined();
    // Lunch on the 13th chosen: the 12th's stir-fry is cooked once, and the lunch stays.
    expect(p.days[2].extraForLunch).toBeUndefined();
    expect(p.lunches![3].recipeId).toBe('grilled-cheese');
    // Lunch on the 14th to be cooked (a swapped leftovers lunch): a lunch is picked.
    expect(p.days[3].extraForLunch).toBeUndefined();
    expect(p.lunches![4].leftoversOf).toBeUndefined();
    expect(p.lunches![4].recipeId).toBeDefined();
    // Without those, the same dinners would be cooked double.
    const open = plan(base);
    expect([open.days[1], open.days[2], open.days[3]].every((d) => d.extraForLunch)).toBe(true);
  });

  test('leftovers need lunch and dinner both planned', () => {
    expect(plan({ meals: ['breakfast', 'dinner'], leftoverLunch: true }).days.some((d) => d.extraForLunch)).toBe(false);
    expect(plan({ meals: ['lunch'], leftoverLunch: true }).lunches!.some((l) => l.leftoversOf)).toBe(false);
  });
});
