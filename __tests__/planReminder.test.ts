import {
  DEFAULT_PLAN_REMINDER,
  nextReminderTimes,
  planReminderOf,
  planSummary,
  reminderText,
  showPlanCard,
  summaryLine,
  timeLabel,
  type PlanSummary,
} from '../src/domain/planReminder';
import { planWeek } from '../src/domain/weekPlan';
import { addDays, categorize } from '../src/domain/shelfLife';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Profile } from '../src/domain/types';

// Sunday 13 Dec 2026, 10 am.
const SUNDAY = new Date('2026-12-13T10:00:00');
let nextId = 1;
function item(name: string, daysLeft: number, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: nextId++, name, category: categorize(name), location: 'fridge', count: 1, qtyLevel: 'full',
    purchasedAt: '2026-12-10', expiresAt: addDays('2026-12-13', daysLeft), expiryEstimated: true, ...extra,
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
  item('egg', 20, { count: 12 }),
  item('cheese', 20),
  item('tortilla', 9),
  item('tomato', 5, { count: 4 }),
  item('spinach', 1),
];

describe('settings', () => {
  it('is off by default and suggests Sunday 5 pm', () => {
    expect(planReminderOf({})).toEqual({ on: false, weekday: 0, hour: 17, minute: 0 });
    expect(planReminderOf({ planReminder: { ...DEFAULT_PLAN_REMINDER, on: true, weekday: 3 } }).weekday).toBe(3);
  });

  it('labels times', () => {
    expect(timeLabel(17)).toBe('5 pm');
    expect(timeLabel(9, 30)).toBe('9:30 am');
    expect(timeLabel(12)).toBe('12 pm');
    expect(timeLabel(0)).toBe('12 am');
  });
});

describe('next reminder times', () => {
  const sun5 = { weekday: 0, hour: 17, minute: 0 };
  it('is later today when the time has not passed yet', () => {
    const [next] = nextReminderTimes(sun5, SUNDAY);
    expect(next.toString()).toBe(new Date('2026-12-13T17:00:00').toString());
  });

  it('is next week once the time has passed', () => {
    const [next] = nextReminderTimes(sun5, new Date('2026-12-13T17:00:00'));
    expect(next.toString()).toBe(new Date('2026-12-20T17:00:00').toString());
  });

  it('finds the chosen weekday and repeats weekly at the same clock time', () => {
    const times = nextReminderTimes({ weekday: 3, hour: 9, minute: 30 }, SUNDAY, 3);
    expect(times.map((t) => [t.getDay(), t.getHours(), t.getMinutes(), t.getDate()])).toEqual([
      [3, 9, 30, 16],
      [3, 9, 30, 23],
      [3, 9, 30, 30],
    ]);
  });
});

describe('web card', () => {
  const on = { ...DEFAULT_PLAN_REMINDER, on: true };
  it('shows on the chosen day from the chosen time', () => {
    expect(showPlanCard(on, new Date('2026-12-13T16:59:00'))).toBe(false);
    expect(showPlanCard(on, new Date('2026-12-13T17:00:00'))).toBe(true);
    expect(showPlanCard(on, new Date('2026-12-13T23:30:00'))).toBe(true);
    expect(showPlanCard(on, new Date('2026-12-14T18:00:00'))).toBe(false);
  });

  it('stays hidden when off or dismissed today, and comes back next week', () => {
    expect(showPlanCard({ ...on, on: false }, new Date('2026-12-13T18:00:00'))).toBe(false);
    const dismissed = { ...on, dismissedOn: '2026-12-13' };
    expect(showPlanCard(dismissed, new Date('2026-12-13T18:00:00'))).toBe(false);
    expect(showPlanCard(dismissed, new Date('2026-12-20T18:00:00'))).toBe(true);
  });
});

describe('summary', () => {
  it('matches the week planner: ready dinners, things to buy, food going off', () => {
    const inv = fridge();
    const s = planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY);
    const plan = planWeek(BUILTIN_RECIPES, inv, profile, [], { days: 7, canBuy: 1, maxMinutes: 45, skip: [], fixed: {} }, SUNDAY);
    expect(s.start).toBe('2026-12-13');
    expect(s.readyDinners).toBe(plan.days.filter((d) => d.recipeId && d.missing.length === 0).length);
    expect(s.plannedDinners).toBe(plan.days.filter((d) => d.recipeId).length);
    expect(s.toBuy).toBe(plan.shopping.length);
    expect(s.goingOff).toEqual(plan.stillWasted.map((w) => w.name));
    expect(s.readyDinners).toBeGreaterThan(0);
  });

  it('counts nothing from an empty kitchen except what to buy', () => {
    const s = planSummary(BUILTIN_RECIPES, [], profile, [], SUNDAY);
    expect(s.readyDinners).toBe(0);
    expect(s.goingOff).toEqual([]);
  });

  it('keeps your saved plan when it covers the week (nights off, locked dinners)', () => {
    const inv = fridge();
    const base = planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY);
    const saved = { start: '2026-12-12', days: 7, canBuy: 1, maxMinutes: 45, skip: ['2026-12-13', '2026-12-14', '2026-12-15'], fixed: {} };
    const s = planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY, { saved });
    expect(s.plannedDinners).toBeLessThanOrEqual(4);
    // An old plan that ended before this week is ignored.
    const old = { ...saved, start: '2026-11-01' };
    expect(planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY, { saved: old })).toEqual(base);
  });

  it('never counts a dinner with an allergen for whoever you cook for', () => {
    const inv = [item('egg', 20, { count: 12 }), item('cheese', 20), item('tortilla', 9), item('bell pepper', 6)];
    const withEggs = planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY);
    const allergic = planSummary(BUILTIN_RECIPES, inv, { ...profile, allergies: ['egg'] }, [], SUNDAY);
    expect(withEggs.plannedDinners).toBeGreaterThan(0);
    // Every dinner planned for the allergic profile is egg-free.
    const plan = planWeek(BUILTIN_RECIPES, inv, { ...profile, allergies: ['egg'] }, [], { days: 7, canBuy: 1, maxMinutes: 45 }, SUNDAY);
    const byId = new Map(BUILTIN_RECIPES.map((r) => [r.id, r]));
    for (const d of plan.days) {
      if (!d.recipeId) continue;
      expect(byId.get(d.recipeId)!.ingredients.some((i) => /\begg/i.test(i.name))).toBe(false);
    }
    expect(allergic.plannedDinners).toBe(plan.days.filter((d) => d.recipeId).length);
  });
});

describe('summary with breakfast and lunch', () => {
  const meals = ['breakfast', 'lunch', 'dinner'] as const;
  const cooked = (p: ReturnType<typeof planWeek>) => [...p.days, ...(p.breakfasts ?? []), ...(p.lunches ?? [])].filter((d) => d.recipeId);

  it('counts every meal to cook, as the Week plan screen plans them', () => {
    const inv = fridge();
    const saved = { start: '2026-12-12', days: 7, canBuy: 1, maxMinutes: 45, skip: [], fixed: {}, meals: [...meals] };
    const s = planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY, { saved });
    const plan = planWeek(BUILTIN_RECIPES, inv, profile, [], { days: 7, canBuy: 1, maxMinutes: 45, skip: [], fixed: {}, meals: [...meals] }, SUNDAY);
    expect(s.meals).toBe(true);
    expect(s.plannedDinners).toBe(cooked(plan).length);
    expect(s.readyDinners).toBe(cooked(plan).filter((d) => d.missing.length === 0).length);
    expect(s.plannedDinners).toBeGreaterThan(14);
    expect(s.toBuy).toBe(plan.shopping.length);
  });

  it('leftovers lunches are not meals to cook', () => {
    const inv = fridge();
    const saved = { start: '2026-12-12', days: 7, canBuy: 1, maxMinutes: 45, skip: [], fixed: {}, meals: [...meals], leftoverLunch: true };
    const s = planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY, { saved });
    const plan = planWeek(BUILTIN_RECIPES, inv, profile, [], { days: 7, canBuy: 1, maxMinutes: 45, meals: [...meals], leftoverLunch: true }, SUNDAY);
    expect(plan.lunches!.some((l) => l.leftoversOf)).toBe(true);
    expect(s.plannedDinners).toBe(cooked(plan).length);
  });

  it('the meals you plan carry over to next week; dinner-only stays dinners', () => {
    const inv = fridge();
    const old = { start: '2026-11-01', days: 7, canBuy: 1, maxMinutes: 45, skip: [], fixed: {}, meals: ['breakfast' as const, 'dinner' as const] };
    expect(planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY, { saved: old }).meals).toBe(true);
    expect(planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY, { saved: { ...old, meals: ['dinner' as const] } })).not.toHaveProperty('meals');
    expect(planSummary(BUILTIN_RECIPES, inv, profile, [], SUNDAY)).not.toHaveProperty('meals');
  });
});

describe('text', () => {
  const s = (p: Partial<PlanSummary>): PlanSummary => ({ start: '2026-12-13', readyDinners: 0, plannedDinners: 0, toBuy: 0, goingOff: [], ...p });

  it('reads like the example', () => {
    expect(summaryLine(s({ readyDinners: 5, plannedDinners: 7, toBuy: 4 }))).toBe('5 dinners ready from what you have; 4 things to buy');
    expect(reminderText(s({ readyDinners: 1, plannedDinners: 1, toBuy: 1 }))).toEqual({
      title: 'Plan next week',
      body: '1 dinner ready from what you have; 1 thing to buy. Tap to plan your dinners.',
    });
  });

  it('mentions food going off, and copes with nothing ready', () => {
    expect(summaryLine(s({ plannedDinners: 3, toBuy: 2, goingOff: ['spinach'] }))).toBe(
      '3 dinners with a little shopping; 2 things to buy; use spinach before it goes off',
    );
    expect(summaryLine(s({ readyDinners: 2, plannedDinners: 2, goingOff: ['spinach', 'salmon', 'milk'] }))).toBe(
      '2 dinners ready from what you have; use spinach, salmon and 1 more before they go off',
    );
    expect(summaryLine(s({}))).toBe('add some food to plan dinners');
  });

  it('says meals when the plan has breakfast or lunch', () => {
    expect(summaryLine(s({ meals: true, readyDinners: 12, plannedDinners: 18, toBuy: 3 }))).toBe('12 meals ready from what you have; 3 things to buy');
    expect(summaryLine(s({ meals: true, plannedDinners: 1 }))).toBe('1 meal with a little shopping');
    expect(summaryLine(s({ meals: true }))).toBe('add some food to plan meals');
    expect(reminderText(s({ meals: true, readyDinners: 1, plannedDinners: 1 })).body).toBe('1 meal ready from what you have. Tap to plan your meals.');
  });
});
