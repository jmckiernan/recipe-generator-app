import { atRisk, lastsUntil, needsAction, planTrip, tripCurrent, tripFrom, tripNights, tripUnderway, type Trip } from '../src/domain/trip';
import { freezeInfo, freezerDays } from '../src/domain/freezing';
import { addDays, categorize } from '../src/domain/shelfLife';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Profile } from '../src/domain/types';

const TODAY = new Date('2026-12-16T18:00:00');
let nextId = 1;
function item(name: string, daysLeft: number, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: nextId++, name, category: categorize(name), location: 'fridge', count: 1, qtyLevel: 'full',
    purchasedAt: '2026-12-14', expiresAt: addDays('2026-12-16', daysLeft), expiryEstimated: true, ...extra,
  };
}
const profile: Profile = {
  likes: [], dislikes: [], allergies: [], staples: DEFAULT_STAPLES, favoriteRestaurants: [], favoriteSites: [], favoriteCreators: [], myStores: [],
  goal: 'maintain', expiryWarnDays: 2, notifyHour: 16, notifyMinute: 0,
};
const freeze = (name: string, category = categorize(name)) => freezeInfo({ name, category });

describe('how food freezes', () => {
  it('freezes meat, bread, berries and cheese as they are', () => {
    for (const name of ['chicken', 'ground beef', 'salmon', 'bread', 'tortilla', 'blueberries', 'cheddar cheese', 'banana']) {
      expect([name, freeze(name).raw]).toEqual([name, true]);
    }
    expect(freeze('banana').tip).toBe('peelBanana');
    expect(freeze('broccoli').tip).toBe('blanch');
    expect(freeze('basil').tip).toBe('herbsInOil');
  });

  it("doesn't freeze salad greens, cucumbers or mayo at all", () => {
    for (const name of ['lettuce', 'romaine', 'cucumber', 'mayonnaise', 'spring mix']) {
      expect([name, freeze(name).raw, freeze(name).cooked]).toEqual([name, false, false]);
    }
  });

  it('mushrooms, potatoes and sour cream freeze once cooked into a dish', () => {
    for (const name of ['mushroom', 'potato', 'sour cream', 'cream cheese']) {
      expect([name, freeze(name).raw, freeze(name).cooked]).toEqual([name, false, true]);
    }
  });

  it('goes by what the food is, not a word inside it', () => {
    expect(freeze('corn tortillas').tip).toBe('sliceBread');
    expect(freeze('tomato sauce').tip).toBe('leaveRoom');
    expect(freeze('egg noodles').tip).toBe('portion');
    expect(freeze('eggplant').raw).toBe(false);
    expect(freeze('pepperoni').tip).toBe('portion');
  });

  it('the last word says what the food is', () => {
    expect(freeze('artichoke and jalapeno dip').raw).toBe(false);
    expect(freeze('dill cucumber yogurt dip').raw).toBe(false);
    expect(freeze('guava passion fruit yogurt').tip).toBe('forCooking');
    expect(freeze('roasted garlic marinara sauce').tip).toBe('leaveRoom');
    expect(freeze('banana bread').tip).toBe('sliceBread');
    expect(freeze('chicken salad').raw).toBe(false);
    expect(freeze('peanut butter').tip).toBe('butter');
    expect(freeze('cream cheese').raw).toBe(false);
    expect(freeze('pepper jack').tip).toBe('shredCheese');
  });

  it('leftovers freeze as a dish, but not a salad', () => {
    expect(freeze('leftover chili', 'leftovers').raw).toBe(true);
    expect(freeze('leftover potato salad', 'leftovers').raw).toBe(false);
  });

  it('bakes go by how the bake keeps', () => {
    expect(freeze('leftover banana bread', 'leftovers').raw).toBe(true);
    expect(freeze('leftover banana cream pie', 'leftovers').raw).toBe(false);
  });

  it('falls back to the category, and says how long it keeps frozen', () => {
    expect(freeze('arugula and frisée', 'leafy').raw).toBe(false);
    expect(freeze('mystery jar', 'other').raw).toBe(false);
    expect(freezerDays({ name: 'chicken', category: 'poultry' })).toBe(270);
  });
});

describe('trip dates', () => {
  const trip: Trip = { leave: '2026-12-19', back: '2026-12-23' };
  it('counts nights and the day food has to last to', () => {
    expect(tripNights(trip)).toBe(4);
    expect(lastsUntil(trip)).toBe('2026-12-24');
    expect(tripFrom('2026-12-19', 4)).toEqual(trip);
    expect(tripFrom('2026-12-19', 0).back).toBe('2026-12-20');
  });
  it('knows when a trip is coming, underway or over', () => {
    expect(tripCurrent(trip, TODAY)).toBe(true);
    expect(tripUnderway(trip, TODAY)).toBe(false);
    expect(tripUnderway(trip, new Date('2026-12-19T09:00:00'))).toBe(false); // leaving today: still home
    expect(tripUnderway(trip, new Date('2026-12-20T09:00:00'))).toBe(true);
    expect(tripCurrent(trip, new Date('2026-12-24T09:00:00'))).toBe(false);
    expect(tripCurrent(null, TODAY)).toBe(false);
  });
  it('food is at risk if it won\'t last past the day you\'re back', () => {
    expect(atRisk(item('milk', 7), trip)).toBe(true); // Dec 23: the day you're back
    expect(atRisk(item('milk', 8), trip)).toBe(false); // Dec 24
    expect(atRisk(item('cheese', 30, { useSoon: true }), trip)).toBe(true);
    expect(atRisk(item('chicken', 1, { location: 'freezer' }), trip)).toBe(false);
  });
});

describe('planning a trip', () => {
  const fridge = () => [
    item('chicken', 2, { count: 2 }),
    item('ground beef', 3),
    item('bell pepper', 5, { count: 3 }),
    item('onion', 20, { count: 3 }),
    item('rice', 300, { location: 'pantry' }),
    item('lettuce', 4),
    item('mushroom', 4),
    item('blueberries', 5),
    item('bread', 6, { location: 'pantry' }),
    item('salmon', 1, { location: 'freezer' }),
    item('yogurt', -1),
    item('egg', 25, { count: 12 }),
  ];
  const trip: Trip = { leave: '2026-12-19', back: '2026-12-26' };

  it('plans dinners until the night before you leave, using food that won\'t last', () => {
    const plan = planTrip(BUILTIN_RECIPES, fridge(), profile, [], trip, { canBuy: 0 }, TODAY);
    expect(plan.daysBefore).toBe(3);
    expect(plan.nights).toBe(7);
    expect(plan.meals.map((d) => d.date)).toEqual(['2026-12-16', '2026-12-17', '2026-12-18']);
    expect(plan.groups.use.length).toBeGreaterThan(0);
    for (const t of plan.groups.use) expect(t.meals.length).toBeGreaterThan(0);
  });

  it('sorts the rest by how it freezes', () => {
    const plan = planTrip(BUILTIN_RECIPES, fridge(), profile, [], trip, { canBuy: 0 }, TODAY);
    const where = (name: string) =>
      Object.entries(plan.groups).find(([, list]) => list.some((t) => t.item.name === name))?.[0];
    expect(where('salmon')).toBe('fine'); // already in the freezer
    expect(where('egg')).toBe('fine');
    expect(where('onion')).toBe('fine');
    expect(where('yogurt')).toBe('pastDate');
    expect(where('blueberries')).toMatch(/use|freeze/);
    expect(where('bread')).toMatch(/use|freeze/);
    expect(where('lettuce')).toMatch(/use|giveAway/);
    expect(where('mushroom')).toMatch(/use|cook/);
    // Every food is in exactly one group.
    const all = Object.values(plan.groups).flat();
    expect(all).toHaveLength(fridge().length);
    expect(needsAction(plan)).toBe(all.length - plan.groups.fine.length);
  });

  it('leaving today: no dinners, straight to freezing and giving away', () => {
    const plan = planTrip(BUILTIN_RECIPES, fridge(), profile, [], { leave: '2026-12-16', back: '2026-12-22' }, { canBuy: 0 }, TODAY);
    expect(plan.daysBefore).toBe(0);
    expect(plan.meals).toEqual([]);
    expect(plan.groups.use).toEqual([]);
    const names = (g: keyof typeof plan.groups) => plan.groups[g].map((t) => t.item.name);
    expect(names('freeze')).toEqual(expect.arrayContaining(['chicken', 'ground beef', 'blueberries']));
    expect(names('giveAway')).toContain('lettuce');
    expect(names('cook')).toContain('mushroom');
  });

  it('a short trip leaves long-lasting food alone', () => {
    const plan = planTrip(BUILTIN_RECIPES, fridge(), profile, [], { leave: '2026-12-16', back: '2026-12-17' }, { canBuy: 0 }, TODAY);
    const names = Object.values(plan.groups).flat().filter((t) => t.group !== 'fine').map((t) => t.item.name);
    // Chicken is good until Dec 18, the day after you're back.
    expect(names.sort()).toEqual(['yogurt']);
  });

  it('leftovers are never "used" by a planned dinner', () => {
    const food = [...fridge(), item('leftover chili', 2, { category: 'leftovers' })];
    const plan = planTrip(BUILTIN_RECIPES, food, profile, [], trip, { canBuy: 0 }, TODAY);
    expect(plan.groups.freeze.map((t) => t.item.name)).toContain('leftover chili');
  });

  it('groups are sorted soonest date first', () => {
    const plan = planTrip(BUILTIN_RECIPES, fridge(), profile, [], { leave: '2026-12-16', back: '2026-12-30' }, { canBuy: 0 }, TODAY);
    for (const list of Object.values(plan.groups)) {
      const dates = list.map((t) => t.item.expiresAt);
      expect(dates).toEqual([...dates].sort());
    }
  });
});
