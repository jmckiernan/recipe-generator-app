// Coffee-shop and bakery copycats: built-in treats (lemon loaf, cinnamon rolls,
// cheesecake...) that say what they imitate and what a serving saves against the
// shop's price, rank higher for a favorite bakery, and get their own collection.

const mockParse = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  class FakeAnthropic {
    static APIError = actual.APIError;
    static APIConnectionTimeoutError = actual.APIConnectionTimeoutError;
    static RateLimitError = actual.RateLimitError;
    static AuthenticationError = actual.AuthenticationError;
    static BadRequestError = actual.BadRequestError;
    beta = { messages: { parse: (...args: unknown[]) => mockParse(...args) } };
  }
  return { __esModule: true, ...actual, default: FakeAnthropic };
});

import { BAKERY_COPYCATS } from '../src/data/bakeryCopycats';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import { fitsMeal, isBaking, isDessert } from '../src/domain/recipeTypes';
import { suggest } from '../src/domain/matcher';
import { mealSaving } from '../src/domain/cost';
import { normalizeName } from '../src/domain/normalize';
import { readyMinutes, waitAhead } from '../src/domain/waitTime';
import { gearIds } from '../src/domain/equipment';
import { buildCollections, RULES } from '../src/domain/collections';
import { copycatIdeasLink, isBakery } from '../src/domain/copycats';
import { categorize } from '../src/domain/shelfLife';
import { setLanguage, t } from '../src/i18n';
import { handleApi } from '../server/core';
import type { InventoryItem, Profile } from '../src/domain/types';

const TODAY = new Date('2026-12-14T19:00:00');
let nextId = 1;
function item(name: string, daysLeft = 7): InventoryItem {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + daysLeft);
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-10',
    expiresAt: d.toISOString().slice(0, 10),
    expiryEstimated: true,
  };
}
const profile: Profile = {
  likes: [],
  dislikes: [],
  allergies: [],
  staples: DEFAULT_STAPLES,
  favoriteRestaurants: [],
  favoriteSites: [],
  favoriteCreators: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
};
const byId = (id: string) => BUILTIN_RECIPES.find((r) => r.id === id)!;

describe('the built-in bakery copycats', () => {
  test.each(BAKERY_COPYCATS.map((r) => [r.title, r] as const))('%s', (_title, r) => {
    // Built in, and a dessert: never lunch or dinner.
    expect(BUILTIN_RECIPES.some((b) => b.id === r.id)).toBe(true);
    expect(isDessert(r)).toBe(true);
    expect(fitsMeal(r, 'dessert')).toBe(true);
    expect(fitsMeal(r, 'dinner')).toBe(false);
    expect(fitsMeal(r, 'lunch')).toBe(false);
    // Says what it imitates, in the title and the copycat, with a whole-dollar saving.
    expect(r.copycat).toBeDefined();
    expect(r.title).toContain(`${r.copycat!.restaurant.replace(/^The /, '')}-style`);
    expect(r.tags).toContain('copycat');
    expect(Number.isInteger(r.copycat!.savingsPerServing)).toBe(true);
    expect(r.copycat!.savingsPerServing).toBeGreaterThanOrEqual(3);
    // A real recipe: amounts on every ingredient, names the fridge matches, nutrition that adds up.
    for (const ing of r.ingredients) {
      expect(ing.amount).toBeTruthy();
      expect(normalizeName(ing.name)).toBe(ing.name);
    }
    expect(r.steps.length).toBeGreaterThanOrEqual(4);
    expect(r.servings).toBeGreaterThan(0);
    const n = r.nutrition!;
    expect(Math.abs(4 * n.protein + 4 * n.carbs + 9 * n.fat - n.kcal) / n.kcal).toBeLessThan(0.05);
    expect(r.activeMinutes).toBeLessThanOrEqual(r.minutes);
    // Baked ones are baking; the banana pudding isn't.
    expect(isBaking(r)).toBe(r.id !== 'copycat-banana-pudding');
  });

  test('they cover loaves, muffins, rolls, cookies, a pudding, a cheesecake and pretzels', () => {
    expect(BAKERY_COPYCATS.map((r) => r.copycat!.restaurant).sort()).toEqual([
      "Auntie Anne's",
      'Cinnabon',
      'Crumbl',
      'Magnolia Bakery',
      'Panera',
      'Starbucks',
      'Starbucks',
      'The Cheesecake Factory',
    ]);
  });

  test('long chills count in the time; rises and cooling are already in the minutes', () => {
    const pudding = byId('copycat-banana-pudding');
    expect(waitAhead(pudding)).toMatchObject({ kind: 'chill', hours: 4 });
    expect(readyMinutes(pudding)).toBe(210 + 240);
    const cheesecake = byId('copycat-original-cheesecake');
    expect(waitAhead(cheesecake)).toMatchObject({ kind: 'chill', hours: 6 });
    expect(waitAhead(byId('copycat-cinnamon-rolls'))).toBeNull();
    expect(waitAhead(byId('copycat-lemon-loaf'))).toBeNull();
  });

  test('only the pans they really need count as gear', () => {
    expect(gearIds(byId('copycat-cinnamon-rolls'))).toEqual(['baking-dish-9x13']);
    expect(gearIds(byId('copycat-blueberry-muffins'))).toEqual(['muffin-tin']);
    expect(gearIds(byId('copycat-chocolate-chip-cookies'))).toEqual(['sheet-pan']);
    expect(gearIds(byId('copycat-banana-pudding'))).toEqual([]);
    expect(gearIds(byId('copycat-lemon-loaf'))).toEqual(['loaf-pan']);
    expect(gearIds(byId('copycat-original-cheesecake'))).toEqual(['springform-pan', 'roasting-pan']);
  });
});

describe('savings against the bakery price', () => {
  test("a serving saves the copycat's own figure", () => {
    const loaf = byId('copycat-lemon-loaf');
    const s = mealSaving(loaf);
    expect(s.saved).toBe(3);
    expect(s.restaurant).toBe('Starbucks');
    expect(s.takeout).toBeCloseTo(s.home + 3);
    expect(mealSaving(byId('copycat-original-cheesecake')).saved).toBe(8);
  });

  test('never claims more than the shop charges', () => {
    // The low end of each shop's price for one serving (see bakeryCopycats.ts).
    const shop: Record<string, number> = {
      'copycat-lemon-loaf': 4.25,
      'copycat-pumpkin-loaf': 3.75,
      'copycat-blueberry-muffins': 3.79,
      'copycat-cinnamon-rolls': 5,
      'copycat-chocolate-chip-cookies': 4.49,
      'copycat-banana-pudding': 5.8,
      'copycat-original-cheesecake': 9.95,
      'copycat-cinnamon-sugar-pretzels': 4.79,
    };
    expect(Object.keys(shop).sort()).toEqual(BAKERY_COPYCATS.map((r) => r.id).sort());
    for (const r of BAKERY_COPYCATS) {
      const s = mealSaving(r);
      expect(s.home).toBeLessThan(shop[r.id]);
      expect(s.takeout).toBeLessThanOrEqual(shop[r.id] + 1e-9);
    }
  });

  test('the recipe card names the dish and the place without a broken possessive', () => {
    const card = (id: string) => {
      const c = byId(id).copycat!;
      return t('plan.recipe.copycat', { restaurant: c.restaurant, dish: c.dish, savings: c.savingsPerServing });
    };
    expect(card('copycat-cinnamon-rolls')).toBe('Homemade take on the Classic Roll from Cinnabon. About $4 cheaper per serving.');
    expect(card('copycat-cinnamon-sugar-pretzels')).toBe("Homemade take on the cinnamon sugar pretzel from Auntie Anne's. About $4 cheaper per serving.");
    expect(card('copycat-burrito-bowl')).toBe('Homemade take on the burrito bowl from Chipotle. About $8 cheaper per serving.');
    setLanguage('es');
    try {
      expect(card('copycat-cinnamon-rolls')).toBe('Versión casera de Classic Roll de Cinnabon. Sale unos $4 más barata por porción.');
    } finally {
      setLanguage('en');
    }
  });
});

describe('a favorite bakery', () => {
  const fridge = () => [item('milk'), item('egg'), item('cream cheese')];

  test('ranks its copycat higher at dessert, with the saving as the reason', () => {
    const fav = { ...profile, favoriteRestaurants: ['Cinnabon'] };
    // Yeast, cinnamon, brown sugar and powdered sugar: the sugar staple doesn't cover the other sugars.
    const rolls = (p: Profile) => suggest(BUILTIN_RECIPES, fridge(), p, [], { canBuy: 4, meal: 'dessert' }, TODAY).find((s) => s.recipe.id === 'copycat-cinnamon-rolls')!;
    const withFav = rolls(fav);
    expect(withFav.reasons[0]).toBe('Homemade take on your Cinnabon order, saves about $4/serving');
    expect(withFav.score).toBeGreaterThan(rolls(profile).score);
  });

  test('loose names still match, and the reason reads naturally', () => {
    const fridge2 = () => [item('cream cheese'), item('egg'), item('sour cream'), item('banana'), item('heavy cream')];
    const find = (fav: string[], id: string) =>
      suggest(BUILTIN_RECIPES, fridge2(), { ...profile, favoriteRestaurants: fav }, [], { canBuy: 3, meal: 'dessert' }, TODAY).find((s) => s.recipe.id === id)!;
    const cheesecake = find(['Cheesecake Factory'], 'copycat-original-cheesecake');
    expect(cheesecake.reasons[0]).toBe('Homemade take on your Cheesecake Factory order, saves about $8/serving');
    expect(cheesecake.score).toBeGreaterThan(find([], 'copycat-original-cheesecake').score);
    expect(find(['magnolia'], 'copycat-banana-pudding').reasons[0]).toMatch(/^Homemade take on your Magnolia Bakery order/);
    // Not every favorite matches every copycat.
    expect(find(['Crumbl'], 'copycat-banana-pudding').reasons.join(' ')).not.toMatch(/Homemade take/);
  });
});

describe('"Get copycat ideas"', () => {
  test('a bakery opens at Dessert and asks for its treats', () => {
    expect(copycatIdeasLink('Cinnabon', BUILTIN_RECIPES)).toEqual({
      ask: 'Cheaper home versions of popular baked goods and treats from Cinnabon',
      buy: '3',
      meal: 'dessert',
    });
    expect(copycatIdeasLink('Duck Donuts', BUILTIN_RECIPES).meal).toBe('dessert');
  });

  test('a restaurant follows the time of day', () => {
    expect(copycatIdeasLink('Chipotle', BUILTIN_RECIPES)).toEqual({ ask: 'Cheaper home versions of popular dishes from Chipotle', buy: '3' });
    expect(copycatIdeasLink('Olive Garden', BUILTIN_RECIPES).meal).toBeUndefined();
  });

  test('bakeries by their copycats, then by their name', () => {
    for (const name of ['Cinnabon', 'Crumbl', 'Magnolia Bakery', "Auntie Anne's", 'Tous les Jours Bakery', 'Krispy Kreme Doughnuts', 'Levain Bakery']) {
      expect(isBakery(name, BUILTIN_RECIPES)).toBe(true);
    }
    // Starbucks and Panera have savory copycats too (egg bites, soup): restaurants.
    for (const name of ['Starbucks', 'Panera Bread', 'Chipotle', 'Olive Garden', 'Chick-fil-A']) {
      expect(isBakery(name, BUILTIN_RECIPES)).toBe(false);
    }
  });
});

describe('the Copycats collection', () => {
  test('gathers restaurant and bakery copycats', () => {
    const rule = RULES.find((r) => r.id === 'copycats')!;
    expect(rule.title).toBe('Copycats');
    const copies = BUILTIN_RECIPES.filter(rule.test);
    expect(copies.length).toBe(BUILTIN_RECIPES.filter((r) => r.copycat).length);
    expect(copies.map((r) => r.id)).toEqual(expect.arrayContaining(['copycat-burrito-bowl', 'copycat-lemon-loaf', 'copycat-banana-pudding']));
  });

  test('shows from the built-ins alone', () => {
    const cs = buildCollections({ recipes: BUILTIN_RECIPES, inventory: [], staples: DEFAULT_STAPLES, allergies: [], expiryWarnDays: 3, today: TODAY });
    const copycats = cs.find((c) => c.id === 'copycats');
    expect(copycats).toBeDefined();
    expect(copycats!.entries.length).toBeGreaterThanOrEqual(14);
  });
});

describe('the AI knows about bakery favorites', () => {
  const ENV = { ...process.env };
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
    delete process.env.SUPABASE_URL;
  });
  afterAll(() => {
    process.env = ENV;
  });

  test('their copycats are treats, for dessert, with savings against the shop price', async () => {
    mockParse.mockReset();
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: { recipes: [], tryNext: [] } });
    await handleApi('recipes', {
      inventory: [{ name: 'banana', amount: '3', daysLeft: 2 }],
      staples: [],
      likes: [],
      dislikes: [],
      allergies: [],
      favoriteRestaurants: ['Crumbl'],
      topRated: [],
      lowRated: [],
      recentCooks: [],
      filters: { canBuy: 1 },
      meal: 'dessert',
    });
    const call = mockParse.mock.calls[0][0];
    expect(call.system).toMatch(/Favorites can be coffee shops and bakeries/);
    expect(call.system).toMatch(/At lunch or dinner, copy a restaurant on the list instead/);
    expect(call.system).toMatch(/the shop's price for one/);
    expect(call.messages[0].content).toMatch(/Favorite restaurants: Crumbl/);
  });
});
