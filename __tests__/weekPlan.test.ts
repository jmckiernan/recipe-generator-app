import { planWeek } from '../src/domain/weekPlan';
import { addDays, categorize, estimateExpiry } from '../src/domain/shelfLife';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Profile } from '../src/domain/types';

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

describe('dates', () => {
  it('adding days to a plain date keeps the calendar day in every time zone', () => {
    expect(addDays('2026-12-10', 0)).toBe('2026-12-10');
    expect(addDays('2026-12-10', 1)).toBe('2026-12-11');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(estimateExpiry('poultry', 'fridge', '2026-12-10')).toBe('2026-12-12');
  });
});

describe('week planner', () => {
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
  ];

  it('plans one dinner per day with no repeats, starting today', () => {
    const plan = planWeek(BUILTIN_RECIPES, fridge(), profile, [], { days: 7, canBuy: 1 }, START);
    expect(plan.days.map((d) => d.date)).toEqual([
      '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16',
    ]);
    const ids = plan.days.map((d) => d.recipeId).filter(Boolean);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBeGreaterThanOrEqual(5);
  });

  it('uses what expires first early in the week', () => {
    const plan = planWeek(BUILTIN_RECIPES, fridge(), profile, [], { days: 7, canBuy: 1 }, START);
    // Chicken expires tomorrow: it must be planned for today or tomorrow, not later.
    const chickenDay = plan.days.findIndex((d) => d.usesExpiring.includes('chicken'));
    expect(chickenDay).toBeGreaterThanOrEqual(0);
    expect(chickenDay).toBeLessThanOrEqual(1);
  });

  it('does not count the same food twice across the week', () => {
    // One salmon only: at most one dinner can rely on it from the fridge.
    const plan = planWeek(BUILTIN_RECIPES, fridge(), profile, [], { days: 7, canBuy: 0 }, START);
    const salmonDinners = plan.days.filter((d) => {
      const r = BUILTIN_RECIPES.find((x) => x.id === d.recipeId);
      return r?.ingredients.some((i) => i.name === 'salmon' && !i.optional);
    });
    expect(salmonDinners.length).toBeLessThanOrEqual(1);
  });

  it('respects nights off, chosen dinners, and the time limit', () => {
    const plan = planWeek(
      BUILTIN_RECIPES, fridge(), profile, [],
      { days: 4, canBuy: 1, maxMinutes: 30, skip: ['2026-12-11'], fixed: { '2026-12-12': 'beef-tacos' } },
      START,
    );
    expect(plan.days[1].recipeId).toBeUndefined();
    expect(plan.days[2].recipeId).toBe('beef-tacos');
    for (const d of plan.days) if (d.minutes !== undefined && d.recipeId !== 'beef-tacos') expect(d.minutes).toBeLessThanOrEqual(30);
  });

  it('lists the shopping for the whole week and food that will still go to waste', () => {
    const plan = planWeek(BUILTIN_RECIPES, fridge(), profile, [], { days: 7, canBuy: 1 }, START);
    const allMissing = plan.days.flatMap((d) => d.missing);
    expect(plan.shopping.length).toBe(new Set(allMissing).size);
    for (const w of plan.stillWasted) expect(w.expiresAt <= '2026-12-16').toBe(true);
  });

  it('never plans around allergies', () => {
    const plan = planWeek(BUILTIN_RECIPES, fridge(), { ...profile, allergies: ['dairy'] }, [], { days: 7, canBuy: 2 }, START);
    for (const d of plan.days) {
      const r = BUILTIN_RECIPES.find((x) => x.id === d.recipeId);
      expect(r?.ingredients.some((i) => /cheese|cheddar|milk|cream|butter|yogurt/.test(i.name)) ?? false).toBe(false);
    }
  });
});
