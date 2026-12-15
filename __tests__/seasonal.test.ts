import {
  PRODUCE_BY_MONTH,
  inSeasonMatch,
  inSeasonProduce,
  isHolidayBaking,
  isSeasonalRecipe,
  seasonalInfo,
  seasonalCollections,
  seasonalPicks,
  themeMatch,
  themesFor,
} from '../src/domain/seasonal';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Recipe } from '../src/domain/types';

const DEC = new Date('2026-12-14T12:00:00');
const JUL = new Date('2026-07-10T12:00:00');
const APR = new Date('2026-04-10T12:00:00');

function recipe(id: string, title: string, ings: (string | [string, true])[], tags: string[] = [], minutes = 30): Recipe {
  return {
    id,
    title,
    kind: 'recipe',
    minutes,
    tags,
    ingredients: ings.map((x) => (Array.isArray(x) ? { name: x[0], use: 'some', optional: true } : { name: x, use: 'some' })),
    steps: ['Cook.'],
    source: 'builtin',
  };
}

let nextId = 1;
function item(name: string): InventoryItem {
  return {
    id: nextId++,
    name,
    category: 'produce',
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-10',
    expiresAt: '2026-12-30',
    expiryEstimated: true,
  };
}

const soup = recipe('leek-soup', 'Potato leek soup', ['leeks', 'potatoes', 'chicken broth']);
const kaleSalad = recipe('kale', 'Kale salad with pomegranate', ['kale', 'pomegranate', 'parmesan']);
const caprese = recipe('caprese', 'Caprese salad', ['tomatoes', 'mozzarella', 'basil']);
const cookies = recipe('ginger', 'Gingerbread cookies', ['molasses', 'ginger', 'egg']);
const pasta = recipe('pasta', 'Pasta with parmesan', ['spaghetti', 'parmesan']);

describe('produce table', () => {
  test('every entry lists real months', () => {
    for (const [name, months] of Object.entries(PRODUCE_BY_MONTH)) {
      expect(months.length).toBeGreaterThan(0);
      expect(months.every((m) => m >= 1 && m <= 12)).toBe(true);
      expect(name).toBe(name.toLowerCase());
    }
  });

  test('December has winter produce, not summer produce', () => {
    const dec = inSeasonProduce(DEC);
    expect(dec).toEqual(expect.arrayContaining(['kale', 'leek', 'butternut squash', 'cranberry', 'brussels sprouts', 'orange']));
    expect(dec).not.toContain('tomato');
    expect(dec).not.toContain('strawberry');
    expect(inSeasonProduce(JUL)).toEqual(expect.arrayContaining(['tomato', 'corn', 'peach', 'zucchini']));
    expect(inSeasonProduce(APR)).toContain('asparagus');
  });

  test('months wrap around the new year', () => {
    expect(PRODUCE_BY_MONTH['butternut squash']).toEqual([9, 10, 11, 12, 1, 2]);
  });
});

describe('matching ingredients', () => {
  test('uses the app normalization (plurals, descriptors)', () => {
    expect(inSeasonMatch('Leeks', DEC)).toBe('leek');
    expect(inSeasonMatch('red onion', JUL)).toBe('onion');
    expect(inSeasonMatch('Brussels sprouts', DEC)).toBe('brussels sprouts');
    expect(inSeasonMatch('tomatoes', DEC)).toBeUndefined();
  });

  test('compound foods are not the produce', () => {
    expect(inSeasonMatch('sweet potato', DEC)).toBe('sweet potato');
    expect(inSeasonMatch('orange chicken', DEC)).toBeUndefined();
    expect(inSeasonMatch('bell pepper', DEC)).toBeUndefined();
    expect(inSeasonMatch('berry', JUL)).toBeUndefined();
    expect(inSeasonMatch('spaghetti', DEC)).toBeUndefined();
    expect(inSeasonMatch('corn tortilla', JUL)).toBeUndefined();
    expect(inSeasonMatch('lemon juice', DEC)).toBe('lemon');
  });

  test('the answer depends on the injected date', () => {
    expect(inSeasonMatch('asparagus', APR)).toBe('asparagus');
    expect(inSeasonMatch('asparagus', DEC)).toBeUndefined();
  });
});

describe('themes', () => {
  test('holiday baking from Nov 20 through December', () => {
    expect(isHolidayBaking(new Date('2026-11-19T12:00:00'))).toBe(false);
    expect(isHolidayBaking(new Date('2026-11-20T12:00:00'))).toBe(true);
    expect(isHolidayBaking(DEC)).toBe(true);
    expect(isHolidayBaking(new Date('2027-01-02T12:00:00'))).toBe(false);
  });

  test('winter comfort in winter, grilling in summer, nothing in spring', () => {
    expect(themesFor(DEC)).toEqual(['holiday-baking', 'winter-comfort']);
    expect(themesFor(new Date('2027-01-15T12:00:00'))).toEqual(['winter-comfort']);
    expect(themesFor(JUL)).toEqual(['summer-grill']);
    expect(themesFor(APR)).toEqual([]);
  });

  test('recipes match by title or tag', () => {
    expect(themeMatch(soup, DEC)).toBe('winter-comfort');
    expect(themeMatch(cookies, DEC)).toBe('holiday-baking');
    expect(themeMatch(caprese, JUL)).toBe('summer-grill');
    expect(themeMatch(caprese, DEC)).toBeUndefined();
    expect(themeMatch(recipe('pc', 'Crispy potato cakes', ['potato']), DEC)).toBeUndefined();
    expect(themeMatch(recipe('cc', 'Carrot cake', ['carrot']), DEC)).toBe('holiday-baking');
    expect(themeMatch(recipe('x', 'Lentil dinner', ['lentil'], ['stew']), DEC)).toBe('winter-comfort');
  });

  test('a pot pie is soup-and-stew weather, not holiday baking', () => {
    expect(themeMatch(recipe('pp', 'Chicken pot pie', ['chicken']), DEC)).toBe('winter-comfort');
    expect(themeMatch(recipe('cr', 'Crab cakes', ['crab']), DEC)).toBeUndefined();
    expect(themeMatch(recipe('fu', 'Peppermint fudge', ['chocolate chip']), DEC)).toBe('holiday-baking');
  });

  test('fall baking from September until holiday baking takes over', () => {
    const OCT = new Date('2026-10-15T12:00:00');
    expect(themesFor(new Date('2026-09-01T12:00:00'))).toEqual(['fall-baking']);
    expect(themesFor(new Date('2026-11-19T12:00:00'))).toEqual(['fall-baking', 'winter-comfort']);
    expect(themesFor(new Date('2026-11-20T12:00:00'))).toEqual(['holiday-baking', 'winter-comfort']);
    expect(themeMatch(recipe('ac', 'Apple crisp', ['apple']), OCT)).toBe('fall-baking');
    expect(themeMatch(recipe('pm', 'Pumpkin mousse', ['pumpkin']), OCT)).toBe('fall-baking');
    // Pumpkin soup is a soup: no theme in October, but its pumpkin is still in season.
    expect(themeMatch(recipe('ps', 'Pumpkin soup', ['pumpkin']), OCT)).toBeUndefined();
    expect(seasonalInfo(recipe('ps', 'Pumpkin soup', ['pumpkin']), OCT).produce).toEqual(['pumpkin']);
  });
});

describe('scoring', () => {
  test('counts needed and optional produce, plus the theme', () => {
    const r = recipe('r', 'Roasted squash soup', ['butternut squash', 'onion', ['cranberries', true]]);
    const info = seasonalInfo(r, DEC);
    expect(info.produce).toEqual(['butternut squash']);
    expect(info.optionalProduce).toEqual(['cranberries']);
    expect(info.theme).toBe('winter-comfort');
    expect(info.score).toBe(2 + 0.5 + 3);
  });

  test('nothing seasonal scores 0', () => {
    expect(seasonalInfo(pasta, DEC).score).toBe(0);
    expect(isSeasonalRecipe(pasta, DEC)).toBe(false);
    expect(isSeasonalRecipe(kaleSalad, DEC)).toBe(true);
    expect(isSeasonalRecipe(caprese, DEC)).toBe(false);
    expect(isSeasonalRecipe(caprese, JUL)).toBe(true);
  });

  test('staples are not counted as seasonal', () => {
    expect(seasonalInfo(recipe('l', 'Lemon thing', ['lemon']), DEC, ['lemon']).produce).toEqual([]);
  });
});

describe('seasonalPicks', () => {
  const recipes = [pasta, caprese, cookies, kaleSalad, soup];
  const base = { recipes, staples: DEFAULT_STAPLES, allergies: [] as string[], today: DEC };

  test('only seasonal recipes, most seasonal first with an empty fridge', () => {
    const picks = seasonalPicks({ ...base, inventory: [] });
    const ids = picks.map((p) => p.recipe.id);
    expect(ids).not.toContain('pasta');
    expect(ids).not.toContain('caprese');
    // soup: 2 produce + theme = 7; kale salad: 2 produce = 4.
    expect(ids.slice(0, 2)).toEqual(['leek-soup', 'kale']);
    // Fewer than 4 use produce, so the cookies (holiday theme) top it up.
    expect(ids).toContain('ginger');
    expect(picks[0].reason).toBe('In season: leeks, potatoes · Soup & stew weather');
  });

  test('what you can mostly make from your fridge comes first', () => {
    const picks = seasonalPicks({ ...base, inventory: [item('kale'), item('pomegranate')] });
    expect(picks[0].recipe.id).toBe('kale');
    expect(picks[0].mostly).toBe(true);
    expect(picks[0].missing).toEqual(['parmesan']);
    const all = seasonalPicks({ ...base, inventory: [item('kale'), item('pomegranate'), item('parmesan')] });
    expect(all[0].canMake).toBe(true);
  });

  test('allergies are left out', () => {
    const picks = seasonalPicks({ ...base, inventory: [], allergies: ['egg'] });
    expect(picks.map((p) => p.recipe.id)).not.toContain('ginger');
  });

  test('caps at max and changes with the season', () => {
    const many = Array.from({ length: 20 }, (_, n) => recipe(`k${n}`, `Kale dish ${n}`, ['kale']));
    expect(seasonalPicks({ ...base, recipes: many, inventory: [] })).toHaveLength(8);
    expect(seasonalPicks({ ...base, recipes: many, inventory: [], max: 5 })).toHaveLength(5);
    const july = seasonalPicks({ ...base, today: JUL, inventory: [] }).map((p) => p.recipe.id);
    expect(july[0]).toBe('caprese');
    expect(july).not.toContain('leek-soup');
  });

  test('the built-in recipes give at least 4 picks in mid-December', () => {
    const picks = seasonalPicks({ recipes: BUILTIN_RECIPES, inventory: [], staples: DEFAULT_STAPLES, allergies: [], today: DEC });
    expect(picks.length).toBeGreaterThanOrEqual(4);
    expect(picks.length).toBeLessThanOrEqual(8);
  });
});

describe('seasonalCollections', () => {
  test('keeps only seasonal recipes and drops empty collections', () => {
    const entry = (r: Recipe, canMake = false) => ({ recipe: r, missing: [], canMake, usesExpiring: [] });
    const cols = [
      { id: 'a', title: 'A', blurb: '', icon: '', entries: [entry(soup, true), entry(pasta, true)], canMakeNow: 2 },
      { id: 'b', title: 'B', blurb: '', icon: '', entries: [entry(pasta)], canMakeNow: 0 },
    ];
    const out = seasonalCollections(cols, DEC);
    expect(out.map((c) => c.id)).toEqual(['a']);
    expect(out[0].entries.map((e) => e.recipe.id)).toEqual(['leek-soup']);
    expect(out[0].canMakeNow).toBe(1);
  });
});
