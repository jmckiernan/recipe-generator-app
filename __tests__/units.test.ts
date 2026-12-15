// US / metric units and servings scaling (src/domain/units.ts). Display only:
// the stored recipe and matching against My Food never change.

import {
  convertTemperatures,
  cToF,
  densityFor,
  displayAmount,
  displayStep,
  fToC,
  roundCount,
  servingsFactor,
  unitSystemFor,
  unitSystemForLocale,
} from '../src/domain/units';
import { cookChecklist, cookSteps } from '../src/domain/cookMode';
import { weighsIn } from '../src/domain/pans';
import { isBaking, isDessert } from '../src/domain/recipeTypes';
import { changesForCooking } from '../src/domain/inventory';
import { suggest } from '../src/domain/matcher';
import { cookingChanges } from '../src/domain/remix';
import { amountFor } from '../src/data/amounts';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import { categorize } from '../src/domain/shelfLife';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';

const metric = (amount: string, food: string, factor = 1) => displayAmount(amount, food, factor, 'metric');
const us = (amount: string, food: string, factor = 1) => displayAmount(amount, food, factor, 'us');

describe('unit setting', () => {
  test('defaults from the device locale', () => {
    expect(unitSystemForLocale('en-US')).toBe('us');
    expect(unitSystemForLocale('es-US')).toBe('us');
    expect(unitSystemForLocale('en_LR')).toBe('us');
    expect(unitSystemForLocale('en-GB')).toBe('metric');
    expect(unitSystemForLocale('fr-CA')).toBe('metric');
    expect(unitSystemForLocale('de-DE')).toBe('metric');
    expect(unitSystemForLocale('zh-Hans-CN')).toBe('metric');
    expect(unitSystemForLocale('es-419')).toBe('metric');
    expect(unitSystemForLocale('en')).toBe('us');
    expect(unitSystemForLocale(undefined)).toBe('us');
  });
  test('your choice wins over the locale', () => {
    expect(unitSystemFor('metric', 'en-US')).toBe('metric');
    expect(unitSystemFor('us', 'en-GB')).toBe('us');
    expect(unitSystemFor(undefined, 'en-AU')).toBe('metric');
  });
});

describe('volume and weight', () => {
  test('US volume to millilitres', () => {
    expect(metric('2 cups', 'milk')).toBe('470 ml');
    expect(metric('¾ cup', 'water')).toBe('175 ml');
    expect(metric('1 quart', 'chicken broth')).toBe('950 ml');
    expect(metric('6 cups', 'chicken broth')).toBe('1.4 L');
    expect(metric('4 fl oz', 'cream')).toBe('120 ml');
  });
  test('US weight to grams', () => {
    expect(metric('8 oz', 'mozzarella')).toBe('230 g');
    expect(metric('1 lb', 'shrimp')).toBe('450 g');
    expect(metric('1½ lb, bite-size', 'chicken')).toBe('675 g, bite-size');
    expect(metric('3 lb', 'potato')).toBe('1.4 kg');
    expect(metric('5 oz (1 bag)', 'arugula')).toBe('140 g (1 bag)');
  });
  test('metric to US', () => {
    expect(us('500 ml', 'milk')).toBe('2 cups');
    expect(us('200 ml', 'milk')).toBe('¾ cup');
    expect(us('30 ml', 'olive oil')).toBe('2 tbsp');
    expect(us('5 ml', 'vanilla')).toBe('1 tsp');
    expect(us('1 litre', 'stock')).toBe('4 cups');
    expect(us('450 g', 'chicken')).toBe('1 lb');
    expect(us('225 g', 'mozzarella')).toBe('8 oz');
    expect(us('1.5 kg', 'beef')).toBe('3¼ lb');
  });
  test('spoons stay spoons, up to a quarter cup', () => {
    expect(metric('1 tbsp grated', 'ginger')).toBe('1 tbsp grated');
    expect(metric('2 tbsp', 'butter')).toBe('2 tbsp');
    expect(metric('½ tsp', 'salt')).toBe('½ tsp');
    expect(metric('6 tbsp', 'butter')).toBe('85 g');
    expect(metric('6 tbsp', 'milk')).toBe('90 ml');
  });
  test('already in your system: unchanged', () => {
    expect(us('2 cups', 'milk')).toBe('2 cups');
    expect(us('1½ lb', 'potato')).toBe('1½ lb');
    expect(metric('250 g', 'flour')).toBe('250 g');
    expect(metric('400 ml', 'coconut milk')).toBe('400 ml');
  });
});

describe('volume to weight only with a known density', () => {
  test('flour, sugar, butter, rice and friends become grams', () => {
    expect(metric('1½ cups', 'flour')).toBe('190 g');
    expect(metric('1 1/2 cups', 'sugar')).toBe('300 g');
    expect(metric('1 cup packed', 'brown sugar')).toBe('210 g packed');
    expect(metric('½ cup', 'butter')).toBe('115 g');
    expect(metric('1½ cups uncooked', 'rice')).toBe('280 g uncooked');
    expect(metric('½ cup shredded', 'cheese')).toBe('55 g shredded');
    expect(metric('¼ cup grated', 'parmesan')).toBe('25 g grated');
  });
  test('grams of a density food become cups in US units', () => {
    expect(us('250 g', 'flour')).toBe('2 cups');
    expect(us('100 g', 'sugar')).toBe('½ cup');
  });
  test('no density: stays a volume', () => {
    expect(metric('1 cup sliced', 'mushroom')).toBe('240 ml sliced');
    expect(metric('2 cups florets', 'broccoli')).toBe('470 ml florets');
    expect(metric('1 cup chopped', 'onion')).toBe('240 ml chopped');
  });
  test('cooked rice is not uncooked rice', () => {
    expect(metric('3 cups cooked (day-old is best)', 'rice')).toBe('700 ml cooked (day-old is best)');
  });
  test('a weight already given keeps the cups as a volume', () => {
    expect(metric('2 cups shredded (8 oz)', 'cheddar')).toBe('470 ml shredded (230 g)');
  });
  test('the table looks at the main food word', () => {
    expect(densityFor('all-purpose flour')).toBe(125);
    expect(densityFor('brown rice')).toBe(190);
    expect(densityFor('peanut butter')).toBe(258);
    expect(densityFor('butter')).toBe(227);
    expect(densityFor('rice vinegar')).toBeUndefined();
    expect(densityFor('buttermilk')).toBeUndefined();
    expect(densityFor('butter lettuce')).toBeUndefined();
    expect(densityFor('rice', 'cooked')).toBeUndefined();
    expect(densityFor('rice', 'uncooked')).toBe(185);
  });
});

describe('scaling to any number of servings', () => {
  test('the factor', () => {
    expect(servingsFactor(6, 4)).toBe(1.5);
    expect(servingsFactor(1, 4)).toBe(0.25);
    expect(servingsFactor(3, undefined)).toBe(1.5);
    expect(servingsFactor(0, 4)).toBe(1);
  });
  test('cups round to ¼, ⅓, ½', () => {
    expect(us('⅓ cup', 'olive oil', 1.5)).toBe('½ cup');
    expect(us('1 cup', 'milk', 1.25)).toBe('1¼ cups');
    expect(us('¾ cup', 'yogurt', 0.5)).toBe('⅓ cup');
    expect(us('2 cups', 'milk', 0.5)).toBe('1 cup');
    expect(us('1 cup', 'milk', 0.3)).toBe('⅓ cup');
  });
  test('spoons round to halves and quarters', () => {
    expect(us('3 tbsp', 'soy sauce', 1.5)).toBe('4½ tbsp');
    expect(us('1 tbsp', 'soy sauce', 1.3)).toBe('1½ tbsp');
    expect(us('1 tsp', 'cumin', 0.33)).toBe('¼ tsp');
    expect(us('1 tsp', 'cumin', 0.1)).toBe('⅛ tsp');
    expect(us('2 tsp', 'cumin', 1.5)).toBe('3 tsp');
    expect(us('1 tsp', 'cumin', 0.25)).toBe('¼ tsp');
  });
  test('whole eggs, cloves and slices', () => {
    expect(us('2', 'egg', 1.25)).toBe('3');
    expect(us('4', 'egg', 0.25)).toBe('1');
    expect(us('1', 'egg', 0.5)).toBe('1');
    expect(us('2 slices', 'bread', 0.75)).toBe('2 slices');
    expect(us('2 slices', 'bread', 0.5)).toBe('1 slice');
    expect(us('6 small', 'tortilla', 0.5)).toBe('3 small');
  });
  test('other counts round to halves', () => {
    expect(us('1', 'onion', 1.5)).toBe('1½');
    expect(us('½', 'cucumber', 0.5)).toBe('¼');
    expect(us('3 large', 'onion', 1.25)).toBe('4 large');
    expect(us('1 large head (about 4 cups florets)', 'broccoli', 1.5)).toBe('1½ large heads (about 6 cups florets)');
    expect(roundCount(2.3, false)).toBe(2.5);
    expect(roundCount(0.3, false)).toBe(0.25);
    expect(roundCount(0.2, true)).toBe(1);
  });
  test('ranges scale both ends', () => {
    expect(us('2-3 cloves', 'garlic', 2)).toBe('4-6 cloves');
    expect(us('2-3 cloves', 'garlic', 1.5)).toBe('3-5 cloves');
    expect(us('2-3 cloves', 'garlic', 0.5)).toBe('1-2 cloves');
    expect(us('3–4 slices', 'turkey', 0.5)).toBe('2 slices');
    expect(us('1–2 tbsp', 'honey', 2)).toBe('2–4 tbsp');
    expect(metric('6–8 oz', 'steak', 1)).toBe('170–230 g');
  });
  test('fractions like "1 1/2 cups" and "1 ½ cups"', () => {
    expect(us('1 1/2 cups', 'milk', 2)).toBe('3 cups');
    expect(us('1 ½ cups', 'milk', 2)).toBe('3 cups');
    expect(us('1½ cups', 'milk', 2)).toBe('3 cups');
    expect(metric('1 1/2 cups', 'milk')).toBe('350 ml');
  });
  test('scaling and converting together', () => {
    expect(metric('1 cup', 'flour', 3)).toBe('380 g');
    expect(metric('½ lb', 'ground beef', 3)).toBe('675 g');
    expect(metric('1 lb (4–5 links)', 'sausage', 0.5)).toBe('230 g (2–3 links)');
    expect(metric('2 lb (or a 28-oz can)', 'tomato', 3)).toBe('2.7 kg (or 3 800-g cans)');
    expect(us('2 lb (or a 28-oz can)', 'tomato', 3)).toBe('6 lb (or 3 28-oz cans)');
    expect(metric('a 28-oz can', 'tomato')).toBe('a 800-g can');
  });
  test('sizes are not scaled', () => {
    expect(us('2 (8-inch) tortillas', 'tortilla', 2)).toBe('4 (8-inch) tortillas');
  });
});

describe('unconvertible and uncountable', () => {
  test('to taste, a handful, a pinch stay as written', () => {
    for (const sys of ['us', 'metric'] as const)
      for (const f of [0.5, 1, 3]) {
        expect(displayAmount('to taste', 'salt', f, sys)).toBe('to taste');
        expect(displayAmount('a handful', 'basil', f, sys)).toBe('a handful');
        expect(displayAmount('a pinch', 'chili flakes', f, sys)).toBe('a pinch');
        expect(displayAmount('', 'pepper', f, sys)).toBe('');
      }
  });
  test('units we do not know keep their numbers (scaled) and words', () => {
    expect(metric('1 bunch', 'cilantro')).toBe('1 bunch');
    expect(metric('1 bunch', 'cilantro', 2)).toBe('2 bunches');
    expect(metric('2 handfuls (about 2 cups)', 'spinach')).toBe('2 handfuls (about 470 ml)');
    expect(metric('1 can (15 oz)', 'black bean')).toBe('1 can (430 g)');
  });
  test('percentages are not quantities', () => {
    expect(metric('1 cup 2%', 'milk')).toBe('240 ml 2%');
    expect(us('1 cup 2%', 'milk', 2)).toBe('2 cups 2%');
  });
  test('every built-in amount converts without breaking', () => {
    for (const r of BUILTIN_RECIPES)
      for (const i of r.ingredients) {
        const amount = i.amount ?? amountFor(r.id, i.name, r.servings ?? 2);
        if (!amount) continue;
        for (const sys of ['us', 'metric'] as const)
          for (const f of [0.25, 0.5, 1, 1.5, 3]) {
            const out = displayAmount(amount, i.name, f, sys);
            expect(out).not.toMatch(/NaN|undefined|Infinity/);
            expect(out.length).toBeGreaterThan(0);
          }
        expect(displayAmount(amount, i.name, 1, 'us')).toBe(amount);
      }
  });
});

describe('a can size between the number and the unit', () => {
  test('the unit agrees with the number', () => {
    expect(displayAmount('2 (15-oz) cans', 'beans', 0.5, 'us')).toBe('1 (15-oz) can');
    expect(displayAmount('1 (15-oz) can', 'beans', 2, 'us')).toBe('2 (15-oz) cans');
  });
});

describe('temperatures in step text', () => {
  test('°F to °C', () => {
    expect(convertTemperatures('Preheat the oven to 350°F.', 'metric')).toBe('Preheat the oven to 175°C.');
    expect(convertTemperatures('Bake at 425 °F', 'metric')).toBe('Bake at 220°C');
    expect(convertTemperatures('Roast at 400 degrees F', 'metric')).toBe('Roast at 205°C');
    expect(convertTemperatures('Heat to 375 degrees Fahrenheit', 'metric')).toBe('Heat to 190°C');
    expect(convertTemperatures('Oven at 450F', 'metric')).toBe('Oven at 230°C');
    expect(convertTemperatures('Bake at 350–375°F', 'metric')).toBe('Bake at 175–190°C');
    expect(convertTemperatures('until it reads 165°F inside', 'metric')).toBe('until it reads 74°C inside');
  });
  test('°C to °F', () => {
    expect(convertTemperatures('Bake at 180°C', 'us')).toBe('Bake at 350°F');
    expect(convertTemperatures('Roast at 200 °C', 'us')).toBe('Roast at 400°F');
    expect(convertTemperatures('Fan oven 220 degrees C', 'us')).toBe('Fan oven 425°F');
    expect(convertTemperatures('cook to 63°C', 'us')).toBe('cook to 145°F');
  });
  test('already in your system, or not a temperature: unchanged', () => {
    expect(convertTemperatures('Preheat the oven to 350°F.', 'us')).toBe('Preheat the oven to 350°F.');
    expect(convertTemperatures('Bake at 180°C', 'metric')).toBe('Bake at 180°C');
    expect(convertTemperatures('Bake 25 minutes in a 9x13 pan.', 'metric')).toBe('Bake 25 minutes in a 9x13 pan.');
    expect(convertTemperatures('Use 2 cups flour', 'metric')).toBe('Use 2 cups flour');
  });
  test('below zero keeps its sign; a fridge reads to the degree', () => {
    expect(convertTemperatures('Freeze at -18°C', 'us')).toBe('Freeze at 0°F');
    expect(convertTemperatures('Freeze at −18 °C', 'us')).toBe('Freeze at 0°F');
    expect(convertTemperatures('Freeze at 0°F', 'metric')).toBe('Freeze at -18°C');
    expect(convertTemperatures('Keep between -20 to -18°C', 'us')).toBe('Keep between -4 to 0°F');
    expect(convertTemperatures('Chill to 4°C', 'us')).toBe('Chill to 39°F');
    // A dash between numbers is a range, not a sign.
    expect(convertTemperatures('Bake 20-25 minutes at 350°F', 'metric')).toBe('Bake 20-25 minutes at 175°C');
  });
  test('"350 F", and an oven at "425 degrees" (too hot for Celsius) is °F', () => {
    expect(convertTemperatures('Bake at 350 F', 'metric')).toBe('Bake at 175°C');
    expect(convertTemperatures('Bake at 425 degrees for 10 minutes', 'metric')).toBe('Bake at 220°C for 10 minutes');
    expect(convertTemperatures('Bake at 425 degrees', 'us')).toBe('Bake at 425 degrees');
    // 200 degrees could be either: left as written. So are angles and big numbers.
    expect(convertTemperatures('Bake at 200 degrees', 'metric')).toBe('Bake at 200 degrees');
    expect(convertTemperatures('Turn the pan 90 degrees', 'metric')).toBe('Turn the pan 90 degrees');
    expect(convertTemperatures('Makes 200 Calories', 'metric')).toBe('Makes 200 Calories');
    expect(convertTemperatures('Kiln at 1350°F', 'metric')).toBe('Kiln at 1350°F');
  });
  test('the conversions round like an oven dial', () => {
    expect(fToC(350)).toBe(175);
    expect(fToC(375)).toBe(190);
    expect(fToC(212)).toBe(100);
    expect(cToF(190)).toBe(375);
    expect(cToF(160)).toBe(325);
    expect(cToF(74)).toBe(165);
  });
});

describe('step text', () => {
  const foods = ['flour', 'milk', 'egg', 'garlic', 'pasta', 'sugar'];
  test('measures and temperatures convert, times and pans stay', () => {
    expect(displayStep('Preheat to 350°F. Whisk 2 cups flour with 1 cup milk and 2 eggs. Bake 25 minutes in a 9x13 pan.', 1, foods, 'metric')).toBe(
      'Preheat to 175°C. Whisk 250 g flour with 240 ml milk and 2 eggs. Bake 25 minutes in a 9x13 pan.',
    );
    expect(displayStep('Stir in 1 cup of sugar.', 1, foods, 'metric')).toBe('Stir in 200 g of sugar.');
  });
  test('scaled steps round to easy measures', () => {
    expect(displayStep('Whisk 2 eggs with 1 cup milk.', 1.25, foods, 'us')).toBe('Whisk 3 eggs with 1¼ cups milk.');
    expect(displayStep('Add 2 cloves garlic and 8 oz pasta.', 0.5, foods, 'us')).toBe('Add 1 clove garlic and 4 oz pasta.');
    expect(displayStep('Add 2 cloves garlic and 8 oz pasta.', 0.5, foods, 'metric')).toBe('Add 1 clove garlic and 115 g pasta.');
  });
  test('US steps at 1x are exactly as written', () => {
    for (const r of BUILTIN_RECIPES)
      for (const st of r.steps) expect(displayStep(st, 1, r.ingredients.map((i) => i.name), 'us')).toBe(st);
  });
  test('cook mode uses the same', () => {
    const r: Recipe = {
      id: 't',
      title: 'T',
      minutes: 30,
      servings: 4,
      cuisine: 'american',
      tags: [],
      ingredients: [
        { name: 'flour', use: 'half', amount: '2 cups' },
        { name: 'egg', use: 'some', amount: '2' },
        { name: 'salt', use: 'some', amount: 'to taste' },
      ],
      steps: ['Heat the oven to 400°F.', 'Mix 2 cups flour and 2 eggs.'],
    };
    expect(cookSteps(r, 1.5, 'metric').map((s) => s.text)).toEqual(['Heat the oven to 205°C.', 'Mix 380 g flour and 3 eggs.']);
    expect(cookChecklist(r, 1.5, {}, () => undefined, 'metric').map((c) => c.label)).toEqual(['380 g flour', '3 eggs', 'to taste salt']);
    // Without a unit system cook mode behaves as before.
    expect(cookSteps(r, 2).map((s) => s.text)).toEqual(['Heat the oven to 400°F.', 'Mix 4 cups flour and 4 eggs.']);
  });
});

// ---- Matching against My Food keeps using the original recipe ----

const TODAY = new Date('2026-11-07T12:00:00');
let nextId = 1;
function item(name: string, daysLeft: number, extra: Partial<InventoryItem> = {}): InventoryItem {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + daysLeft);
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-11-01',
    expiresAt: d.toISOString().slice(0, 10),
    expiryEstimated: true,
    ...extra,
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

describe('matching against My Food uses the original amounts', () => {
  const fridge = [item('egg', 1, { count: 12 }), item('spinach', 2), item('chicken', 3), item('rice', 60), item('bell pepper', 4), item('onion', 10)];

  /** Everything the recipe page and cook mode show, in both systems, at odd servings. */
  function renderEverything(recipes: Recipe[]) {
    for (const r of recipes)
      for (const sys of ['us', 'metric'] as const)
        for (const f of [0.25, 1.5, 3]) {
          for (const i of r.ingredients) displayAmount(i.amount ?? amountFor(r.id, i.name, r.servings ?? 2) ?? '', i.name, f, sys);
          for (const st of r.steps) displayStep(st, f, r.ingredients.map((i) => i.name), sys);
          cookSteps(r, f, sys);
          cookChecklist(r, f, {}, (n) => amountFor(r.id, n, r.servings ?? 2), sys);
        }
  }

  test('showing amounts never changes the stored recipes', () => {
    const before = JSON.parse(JSON.stringify(BUILTIN_RECIPES));
    renderEverything(BUILTIN_RECIPES);
    expect(JSON.parse(JSON.stringify(BUILTIN_RECIPES))).toEqual(before);
  });

  test('suggestions are the same before and after showing metric amounts', () => {
    const run = () => suggest(BUILTIN_RECIPES, fridge, profile, [], { canBuy: 1 }, TODAY).map((s) => [s.recipe.id, s.have, s.missing]);
    const before = run();
    expect(before.length).toBeGreaterThan(0);
    renderEverything(BUILTIN_RECIPES);
    expect(run()).toEqual(before);
    // The unit setting is not part of matching.
    const withUnits = suggest(BUILTIN_RECIPES, fridge, { ...profile, units: 'metric' }, [], { canBuy: 1 }, TODAY);
    expect(withUnits.map((s) => [s.recipe.id, s.have, s.missing])).toEqual(before);
  });

  test('"I made this" uses the recipe and the batch, not the shown units', () => {
    const recipe = BUILTIN_RECIPES.find((r) => r.id === 'chicken-stir-fry')!;
    const before = changesForCooking(fridge, recipe, DEFAULT_STAPLES, TODAY, 1);
    renderEverything([recipe]);
    expect(changesForCooking(fridge, recipe, DEFAULT_STAPLES, TODAY, 1)).toEqual(before);
    // 6 servings of a 4-serving recipe uses 1.5x, as the servings stepper sends.
    const factor = servingsFactor(6, recipe.servings);
    expect(cookingChanges(fridge, recipe, DEFAULT_STAPLES, BUILTIN_RECIPES, TODAY, factor)).toEqual(
      changesForCooking(fridge, recipe, DEFAULT_STAPLES, TODAY, factor),
    );
  });
});

describe('bake by weight', () => {
  const grams = (amount: string, food: string, factor = 1, system: 'us' | 'metric' = 'us') => displayAmount(amount, food, factor, system, { weigh: true });

  test('weighable foods in grams, whatever the unit system', () => {
    expect(grams('1½ cups', 'all-purpose flour')).toBe('190 g');
    expect(grams('1½ cups', 'all-purpose flour', 1, 'metric')).toBe('190 g');
    expect(grams('¾ cup packed', 'brown sugar')).toBe('160 g packed');
    expect(grams('⅔ cup', 'cocoa powder')).toBe('57 g');
    expect(grams('1 cup chopped', 'walnuts')).toBe('115 g chopped');
    expect(grams('1 cup (2 sticks), melted', 'butter')).toBe('225 g (2 sticks), melted');
  });

  test('to the gram under 100 g, never kilograms', () => {
    expect(grams('2 tbsp', 'butter')).toBe('28 g');
    expect(grams('2-3 tbsp', 'sugar')).toBe('25-38 g');
    expect(grams('6 cups', 'bread flour', 2)).toBe('1560 g');
  });

  test('every weight in grams', () => {
    expect(grams('8 oz', 'cream cheese')).toBe('225 g');
    expect(grams('4 oz', 'bittersweet chocolate')).toBe('115 g');
    expect(grams('250 g', 'mascarpone')).toBe('250 g');
  });

  test('liquids, eggs, teaspoons and can sizes stay as they are', () => {
    expect(grams('1 cup', 'milk')).toBe('1 cup');
    expect(grams('1 cup', 'milk', 1, 'metric')).toBe('240 ml');
    expect(grams('2 large', 'egg')).toBe('2 large');
    expect(grams('1 tsp', 'sugar')).toBe('1 tsp');
    expect(grams('1 (14-oz) can', 'sweetened condensed milk')).toBe('1 (14-oz) can');
  });

  test('step text too', () => {
    expect(displayStep('Whisk 1 cup of the sugar with 2 tbsp cocoa powder and ½ cup milk.', 1, ['sugar', 'cocoa powder', 'milk'], 'us', { weigh: true })).toBe(
      'Whisk 200 g of the sugar with 11 g cocoa powder and ½ cup milk.',
    );
  });

  test('baking foods have their own weight per cup', () => {
    expect(metric('1 cup', 'almond flour')).toBe('95 g');
    expect(metric('1 cup', 'chickpea flour')).toBe('85 g');
    expect(metric('½ cup', 'dried cranberries')).toBe('55 g');
    expect(metric('1 cup', 'graham cracker crumbs')).toBe('100 g');
    expect(densityFor('almond milk')).toBeUndefined();
    expect(densityFor('peanut butter')).toBe(258);
  });

  test('only in bakes, and only when you turn it on', () => {
    const brownies = BUILTIN_RECIPES.find((r) => r.id === 'bake-cocoa-brownies')!;
    const savory = BUILTIN_RECIPES.find((r) => !isBaking(r) && !isDessert(r))!;
    expect(weighsIn(brownies, true)).toBe(true);
    expect(weighsIn(brownies, undefined)).toBe(false);
    expect(weighsIn(savory, true)).toBe(false);
    const sugar = cookChecklist(brownies, 1, {}, () => undefined, 'us', true).find((c) => c.key === 'sugar');
    expect(sugar?.label).toBe('200 g sugar');
  });
});
