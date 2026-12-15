// Meal prep's make-ahead treat: off unless asked for, picked after the dishes from the
// food they leave, and only treats that last as long as the prep (4 days): as they are,
// or with half frozen on prep day. Desserts are never one of the dishes.

import { planMealPrep, prepKeeping, PREP_DAYS } from '../src/domain/mealPrep';
import { bakeKeeping } from '../src/domain/bakeKeeping';
import { recipeMatchesTypes } from '../src/domain/recipeFacts';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import { keepLine } from '../src/components/keepText';
import { setLanguage, t } from '../src/i18n';
import type { InventoryItem, Profile, Recipe, RecipeIngredient, UseAmount } from '../src/domain/types';

const TODAY = new Date('2026-11-07T12:00:00');
const day = (n: number) => {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
let nextId = 1;
const item = (name: string, daysLeft = 30, count = 1): InventoryItem => ({
  id: nextId++,
  name,
  category: 'other',
  location: 'fridge',
  count,
  qtyLevel: 'full',
  purchasedAt: day(-2),
  expiresAt: day(daysLeft),
  expiryEstimated: true,
});
const ing = (name: string, use: UseAmount = 'some'): RecipeIngredient => ({ name, use, optional: false });
const recipe = (title: string, tags: string[], ingredients: RecipeIngredient[], servings = 4, minutes = 30): Recipe => ({
  id: title.toLowerCase().replace(/\W+/g, '-'),
  title,
  kind: 'recipe',
  minutes,
  tags,
  servings,
  ingredients,
  steps: [],
});
const profile: Profile = {
  likes: [],
  dislikes: [],
  allergies: [],
  staples: [],
  favoriteRestaurants: [],
  favoriteSites: [],
  favoriteCreators: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
};

const friedRice = recipe('Egg fried rice', ['dinner'], [ing('egg', 'all'), ing('rice')], 4, 25);
const tacos = recipe('Chicken tacos', ['dinner'], [ing('chicken'), ing('tortilla')], 4, 30);
const chili = recipe('Beef chili', ['dinner'], [ing('ground beef'), ing('black bean')], 6, 60);
const cookies = recipe('Chocolate chip cookies', ['dessert', 'baking'], [ing('egg', 'all'), ing('butter'), ing('chocolate chip')], 24, 35);
const noBake = recipe('No-bake oatmeal cookies', ['dessert', 'no-bake'], [ing('oats'), ing('peanut butter'), ing('butter')], 24, 20);
const muffins = recipe('Blueberry muffins', ['dessert', 'baking'], [ing('blueberry', 'all'), ing('butter'), ing('milk')], 12, 40);
const pudding = recipe('Chocolate pudding', ['dessert'], [ing('milk'), ing('cocoa powder')], 4, 20);
const sundaes = recipe('Hot fudge sundaes', ['dessert'], [ing('ice cream'), ing('cocoa powder')], 4, 10);
const recipes = [friedRice, tacos, chili, cookies, noBake, muffins, pudding, sundaes];
const dinnersFridge = () => [item('egg'), item('rice'), item('chicken'), item('tortilla'), item('ground beef'), item('black bean')];

const opts = { dishes: 3, canBuy: 0, batches: 1 };

describe('which treats keep for the prep', () => {
  const keepsFor = (title: string, servings = 12, tags = ['dessert']) => {
    const k = prepKeeping(recipe(title, tags, [ing('flour'), ing('butter')], servings));
    return k ? (k.freezeHalf ? 'freeze half' : 'keeps') : 'no';
  };

  it('lasts as long as the dishes: 4 days in the fridge', () => {
    expect(PREP_DAYS).toBe(4);
  });

  it('takes treats that last the week, as they are', () => {
    expect(keepsFor('Chocolate chip cookies')).toBe('keeps'); // 5 days on the counter
    expect(keepsFor('Fudgy brownies')).toBe('keeps'); // 4
    expect(keepsFor('Banana bread')).toBe('keeps'); // 4
    expect(keepsFor('Classic lemon bars')).toBe('keeps'); // 4 in the fridge
    expect(keepsFor('Chocolate peanut butter energy bites')).toBe('keeps'); // 7
    expect(keepsFor('Strawberry yogurt popsicles')).toBe('keeps'); // frozen
    expect(keepsFor('New York cheesecake')).toBe('keeps'); // 5 in the fridge
    expect(keepsFor('Mango chia pudding', 4)).toBe('keeps'); // chia keeps 5 days, unlike a cooked pudding
  });

  it('takes treats that freeze when they would go before the prep does', () => {
    expect(keepsFor('Blueberry muffins')).toBe('freeze half'); // 3 days
    expect(keepsFor('Lemon yogurt cake')).toBe('freeze half'); // 3
    expect(keepsFor('Cranberry orange scones')).toBe('freeze half'); // 2
  });

  it("leaves out treats that neither last nor freeze, or that aren't made to keep", () => {
    expect(keepsFor('Chocolate pudding', 6)).toBe('no');
    expect(keepsFor('Banana cream pie', 8)).toBe('no');
    expect(keepsFor('Classic tiramisu', 9)).toBe('no');
    expect(keepsFor('Hot fudge sundaes', 4)).toBe('no');
    expect(keepsFor('Molten chocolate lava cakes', 6)).toBe('no');
    expect(keepsFor('Skillet cookie', 8)).toBe('no');
    expect(keepsFor('Classic chocolate milkshake', 4)).toBe('no');
  });

  it('leaves out toppings and single servings', () => {
    expect(keepsFor('Homemade salted caramel sauce', 10)).toBe('no');
    expect(keepsFor('Stovetop lemon curd', 12)).toBe('no');
    expect(keepsFor('Poached pears in spiced syrup', 4)).toBe('keeps'); // a treat, served in its syrup
    expect(keepsFor('Chocolate mug cake', 1)).toBe('no');
    expect(keepsFor('Peanut butter cookies', 2)).toBe('no');
  });

  it("isn't a dinner", () => {
    expect(prepKeeping(friedRice)).toBeUndefined();
    expect(keepsFor('Cheddar biscuits', 8, ['side', 'baking'])).toBe('no');
  });

  it('gives chia pudding its own clock in shelf life', () => {
    expect(bakeKeeping(recipe('Mango yogurt chia pudding', ['dessert'], [ing('chia seed'), ing('yogurt')]))).toMatchObject({ where: 'fridge', days: 5, freezerDays: 0 });
    expect(bakeKeeping(pudding)).toMatchObject({ where: 'fridge', days: 3, freezerDays: 0 });
  });
});

describe('the make-ahead treat', () => {
  it('is off unless asked for', () => {
    const plan = planMealPrep(recipes, [...dinnersFridge(), item('oats'), item('peanut butter'), item('butter')], profile, [], opts, TODAY);
    expect(plan.picks).toHaveLength(3);
    expect(plan).not.toHaveProperty('treat');
  });

  it('never makes a dessert one of the dishes', () => {
    // Plenty for the sweets and only one dinner's worth: still no dessert as a dish.
    const inv = [item('egg'), item('rice'), item('oats'), item('peanut butter'), item('butter'), item('chocolate chip'), item('blueberry', 1), item('milk')];
    const plan = planMealPrep(recipes, inv, profile, [], { ...opts, canBuy: 2, treat: true }, TODAY);
    expect(plan.picks.length).toBeGreaterThan(0);
    expect(plan.picks.every((p) => !recipeMatchesTypes(p.recipe, ['dessert']))).toBe(true);
    expect(plan.treat).toBeDefined();
  });

  it("is picked after the dishes, from what they leave: it doesn't take a dish's eggs", () => {
    const inv = [...dinnersFridge(), item('oats'), item('peanut butter'), item('butter'), item('chocolate chip')];
    const plan = planMealPrep(recipes, inv, profile, [], { ...opts, treat: true }, TODAY);
    expect(plan.picks.map((p) => p.recipe.id).sort()).toEqual([chili.id, friedRice.id, tacos.id].sort());
    // The fried rice used the only egg, so the cookies that need it aren't picked.
    expect(plan.treat?.pick.recipe.id).toBe(noBake.id);
    expect(plan.treat).toMatchObject({ freezeHalf: false, keeping: { kind: 'cookies', where: 'pantry', days: 5 } });
    // It joins the game plan, but not the dishes' servings.
    expect(plan.order).toContain(noBake.title);
    expect(plan.totalServings).toBe(4 + 4 + 6);
    expect(plan.shopping).toEqual([]);
  });

  it('uses up food that is about to go, and says to freeze half when it won\'t last the prep', () => {
    const inv = [...dinnersFridge(), item('blueberry', 1), item('butter'), item('milk')];
    const plan = planMealPrep(recipes, inv, profile, [], { ...opts, treat: true }, TODAY);
    expect(plan.treat?.pick.recipe.id).toBe(muffins.id);
    expect(plan.treat?.freezeHalf).toBe(true);
    expect(plan.usesExpiring).toContain('blueberry');
  });

  it('puts what the treat needs on the shopping list, once', () => {
    const inv = [...dinnersFridge(), item('oats'), item('butter')];
    const plan = planMealPrep(recipes, inv, profile, [], { ...opts, canBuy: 1, treat: true }, TODAY);
    expect(plan.treat?.pick.recipe.id).toBe(noBake.id);
    expect(plan.shopping).toContain('peanut butter');
    expect(plan.shopping.filter((s) => s === 'peanut butter')).toHaveLength(1);
  });

  it("is never a pudding or a sundae, even when they're all that fits", () => {
    const inv = [...dinnersFridge(), item('milk'), item('cocoa powder'), item('ice cream')];
    const plan = planMealPrep(recipes, inv, profile, [], { ...opts, treat: true }, TODAY);
    expect(plan.picks).toHaveLength(3);
    expect(plan.treat).toBeUndefined();
  });

  it("is a leftover remix only when you have the leftover: no buying a cake for leftover-cake truffles", () => {
    const truffles = recipe('Cake truffles from leftover cake', ['remix', 'leftovers', 'dessert', 'no-bake'], [ing('cake', 'all'), ing('chocolate chip', 'all')], 10);
    const withRemix = [...recipes, truffles];
    const inv = [...dinnersFridge(), item('chocolate chip')];
    const buying = planMealPrep(withRemix, inv, profile, [], { ...opts, canBuy: 1, treat: true }, TODAY);
    expect(buying.treat?.pick.recipe.id).not.toBe(truffles.id);
    // A cake in My Food (the matcher reads foods, not leftovers: Tonight's remix cards handle those).
    const having = planMealPrep(withRemix, [...inv, item('cake', 3)], profile, [], { ...opts, canBuy: 1, treat: true }, TODAY);
    expect(having.treat?.pick.recipe.id).toBe(truffles.id);
  });

  it('swaps: a treat swapped away is not picked again', () => {
    const inv = [...dinnersFridge(), item('oats'), item('peanut butter'), item('butter'), item('blueberry'), item('milk')];
    const first = planMealPrep(recipes, inv, profile, [], { ...opts, treat: true }, TODAY);
    expect(first.treat).toBeDefined();
    const second = planMealPrep(recipes, inv, profile, [], { ...opts, treat: true, skipTreats: [first.treat!.pick.recipe.id] }, TODAY);
    expect(second.treat).toBeDefined();
    expect(second.treat!.pick.recipe.id).not.toBe(first.treat!.pick.recipe.id);
    const none = planMealPrep(recipes, inv, profile, [], { ...opts, treat: true, skipTreats: [noBake.id, muffins.id] }, TODAY);
    expect(none.treat).toBeUndefined();
  });

  it('finds one among the built-in recipes, and it keeps for the prep', () => {
    const inv = [item('chicken', 2), item('ground beef', 2), item('rice'), item('onion', 20, 3), item('egg', 20, 12), item('butter'), item('banana', 1, 3), item('milk')];
    const plan = planMealPrep(BUILTIN_RECIPES, inv, { ...profile, staples: DEFAULT_STAPLES }, [], { dishes: 3, canBuy: 1, batches: 1, treat: true }, TODAY);
    expect(plan.picks).toHaveLength(3);
    expect(plan.treat).toBeDefined();
    expect(prepKeeping(plan.treat!.pick.recipe)).toBeDefined();
    expect(plan.picks.map((p) => p.recipe.id)).not.toContain(plan.treat!.pick.recipe.id);
  });
});

describe('make-ahead treat copy', () => {
  afterEach(() => setLanguage('en'));

  it('says how the treat keeps, in English and Spanish', () => {
    const k = prepKeeping(muffins)!.keeping;
    expect(keepLine(k)).toBe('These keep 3 days on the counter in a sealed container, or 3 months in the freezer.');
    expect(t('plan.mealPrep.freezeHalf')).toMatch(/freeze half/i);
    setLanguage('es');
    expect(keepLine(k)).toContain('3 meses');
    expect(t('plan.mealPrep.treat')).toBe('🧁 Postre para la semana');
    expect(t('plan.mealPrep.freezeHalf')).toMatch(/Congela la mitad/);
  });
});
