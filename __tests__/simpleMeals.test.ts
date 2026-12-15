// Simple meals (src/domain/simpleMeals.ts): the honest 2-, 3- and 4-ingredient count,
// the screen's sections and unlock suggestions, and the allergens packaged foods hide
// (src/domain/packagedAllergens.ts) that the allergy filter now reads.

import {
  freeFood,
  freeFoodsUsed,
  isSimpleMeal,
  simpleBucket,
  simpleCount,
  simpleIngredients,
  simpleKind,
  simpleMealsView,
  type SimpleInput,
} from '../src/domain/simpleMeals';
import { hiddenAllergens } from '../src/domain/packagedAllergens';
import { aliasFood } from '../src/domain/foodAliases';
import { ingredientMatches, matchName } from '../src/domain/normalize';
import { itemMatches } from '../src/domain/inventory';
import { classify } from '../src/domain/taxonomy';
import { matchesTypes } from '../src/domain/recipeTypes';
import { isAllergen, violatesAllergies } from '../src/domain/taste';
import { isSide } from '../src/domain/recipeTypes';
import { parseBankRecipe } from '../src/sync/bank';
import { categorize } from '../src/domain/shelfLife';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Recipe, RecipeIngredient } from '../src/domain/types';

const TODAY = new Date('2026-12-15T12:00:00Z');

let nextId = 1;
function item(name: string, daysLeft = 10): InventoryItem {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + daysLeft);
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-01',
    expiresAt: d.toISOString().slice(0, 10),
    expiryEstimated: true,
  };
}

const ing = (name: string, optional = false): RecipeIngredient => ({ name, use: 'some', optional });

function recipe(id: string, names: string[], extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: id,
    minutes: 15,
    kind: 'recipe',
    tags: ['dinner'],
    ingredients: names.map((n) => ing(n)),
    steps: ['Cook.'],
    source: 'bank',
    ...extra,
  };
}

const base: Omit<SimpleInput, 'recipes'> = { inventory: [], staples: DEFAULT_STAPLES, allergies: [], expiryWarnDays: 3, today: TODAY };

describe('the honest count', () => {
  test('only salt, pepper, plain cooking oil and water are free', () => {
    for (const n of ['salt', 'kosher salt', 'flaky sea salt', 'sea salt flakes', 'salt and pepper', 'black pepper', 'freshly ground black pepper', 'fresh ground black pepper', 'black peppercorns', 'pepper', 'olive oil', 'extra-virgin olive oil', 'vegetable oil', 'neutral oil', 'olive oil spray', 'olive oil cooking spray', 'avocado oil cooking spray', 'cooking spray', 'water', 'ice water', 'reserved pasta water', 'ice cubes']) {
      expect([n, freeFood(n)]).toEqual([n, expect.any(String)]);
    }
    for (const n of ['butter', 'sugar', 'flour', 'soy sauce', 'garlic', 'bell pepper', 'red pepper flake', 'white pepper', 'pepper jack', 'sesame oil', 'chili oil', 'coconut oil', 'truffle oil', 'peanut oil', 'sparkling water', 'coconut water', 'tonic water', 'garlic salt', 'celery salt', 'smoked salt']) {
      expect([n, freeFood(n)]).toEqual([n, undefined]);
    }
  });

  test('Spanish names work too', () => {
    expect(freeFood('sal')).toBe('salt');
    expect(freeFood('aceite de oliva')).toBe('oil');
    expect(freeFood('agua')).toBe('water');
    expect(freeFood('mantequilla')).toBeUndefined();
  });

  test('butter, sugar and flour count; salt, pepper, oil and optional garnishes do not', () => {
    const r = recipe('cookies', ['peanut butter', 'sugar', 'egg', 'salt'], { ingredients: [...['peanut butter', 'sugar', 'egg', 'salt'].map((n) => ing(n)), ing('flaky sea salt', true), ing('chocolate chip', true)] });
    expect(simpleIngredients(r).map((i) => i.name)).toEqual(['peanut butter', 'sugar', 'egg']);
    expect(simpleCount(r)).toBe(3);
    expect(isSimpleMeal(r)).toBe(true);
    expect(freeFoodsUsed(r)).toEqual(['salt']);
  });

  test('lemon bars are not a 2-ingredient recipe here, whatever the staples say', () => {
    const bars = recipe('lemon-bars', ['egg', 'lemon', 'butter', 'sugar', 'flour', 'powdered sugar', 'salt']);
    expect(simpleCount(bars)).toBe(6);
    expect(isSimpleMeal(bars)).toBe(false);
  });

  test('1-ingredient dishes go with the 2s; 5 or more are not simple', () => {
    expect(simpleBucket(recipe('hash browns', ['russet potato', 'vegetable oil', 'salt']))).toBe(2);
    expect(simpleBucket(recipe('two', ['banana', 'egg']))).toBe(2);
    expect(simpleBucket(recipe('three', ['banana', 'egg', 'oat']))).toBe(3);
    expect(simpleBucket(recipe('four', ['banana', 'egg', 'oat', 'milk']))).toBe(4);
    expect(simpleBucket(recipe('five', ['banana', 'egg', 'oat', 'milk', 'honey']))).toBeUndefined();
    expect(simpleBucket(recipe('nothing', ['water', 'salt']))).toBeUndefined();
  });

  test('oil, salt and pepper are named in the usual order', () => {
    expect(freeFoodsUsed(recipe('x', ['water', 'olive oil', 'egg', 'black pepper', 'kosher salt']))).toEqual(['salt', 'pepper', 'oil', 'water']);
  });

  test('some built-in recipes are simple', () => {
    const grilledCheese = BUILTIN_RECIPES.find((r) => r.id === 'grilled-cheese')!;
    expect(simpleCount(grilledCheese)).toBe(3); // bread, cheese, butter
  });
});

describe('kinds of dish', () => {
  test('sweets, snacks and sides, breakfasts and mains', () => {
    expect(simpleKind(recipe('Fudge', ['chocolate chip', 'sweetened condensed milk'], { tags: ['dessert'] }))).toBe('sweet');
    expect(simpleKind(recipe('Brownies', ['chocolate hazelnut spread', 'egg'], { tags: [] }))).toBe('sweet');
    expect(simpleKind(recipe('Crispy chickpeas', ['canned chickpea', 'smoked paprika'], { tags: ['snack'] }))).toBe('snack');
    expect(simpleKind(recipe('Roasted carrots', ['carrot', 'honey'], { tags: ['side'] }))).toBe('snack');
    expect(simpleKind(recipe('Banana pancakes', ['banana', 'egg'], { tags: ['breakfast'] }))).toBe('breakfast');
    expect(simpleKind(recipe('Pesto pasta', ['pasta', 'pesto'], { tags: ['dinner'] }))).toBe('main');
  });

  test('snacks are not meals', () => {
    expect(isSide(recipe('nuts', ['almond', 'honey'], { tags: ['snack'] }))).toBe(true);
  });
});

describe('the Simple meals screen', () => {
  const pesto = recipe('pesto-pasta', ['spaghetti', 'pesto'], { title: 'Pesto pasta' });
  const eggs = recipe('chili-crisp-eggs', ['egg', 'chili crisp'], { title: 'Chili crisp eggs', tags: ['breakfast'] });
  const feta = recipe('feta-pasta', ['spaghetti', 'feta', 'cherry tomato'], { title: 'Baked feta pasta' });
  const fetaToast = recipe('feta-toast', ['bread', 'feta', 'honey'], { title: 'Whipped feta toast', tags: ['snack'] });
  const fetaEggs = recipe('feta-eggs', ['egg', 'feta'], { title: 'Feta eggs', tags: ['breakfast'] });
  const butterNoodles = recipe('butter-noodles', ['spaghetti', 'butter', 'parmesan'], { title: 'Butter noodles' });
  const big = recipe('stew', ['beef', 'carrot', 'onion', 'potato', 'stock'], { title: 'Stew' });
  const all = [pesto, eggs, feta, fetaToast, fetaEggs, butterNoodles, big];

  test('splits by what you have; your staples count as had', () => {
    const v = simpleMealsView({ ...base, recipes: all, inventory: [item('spaghetti'), item('egg'), item('parmesan'), item('bread'), item('honey')] });
    expect(v.total).toBe(6);
    // Butter is a staple: it still counts as an ingredient, but you have it.
    expect(v.canMake.map((e) => e.recipe.id)).toEqual(['butter-noodles']);
    expect(v.canMake[0].count).toBe(3);
    expect(v.oneAway.map((e) => e.recipe.id).sort()).toEqual(['chili-crisp-eggs', 'feta-eggs', 'feta-toast', 'pesto-pasta']);
    expect(v.more.map((e) => e.recipe.id)).toEqual(['feta-pasta']);
    expect(v.oneAway.find((e) => e.recipe.id === 'feta-toast')!.ingredients).toEqual([
      { name: 'bread', have: true },
      { name: 'feta', have: false },
      { name: 'honey', have: true },
    ]);
  });

  test('suggests what to buy to finish the most meals', () => {
    const v = simpleMealsView({ ...base, recipes: all, inventory: [item('spaghetti'), item('egg'), item('bread'), item('honey')] });
    expect(v.unlocks[0].name).toBe('feta');
    expect(v.unlocks[0].recipes.map((r) => r.id).sort()).toEqual(['feta-eggs', 'feta-toast']);
    // One meal isn't worth a suggestion.
    expect(v.unlocks.some((u) => u.name === 'pesto')).toBe(false);
  });

  test('two spellings of one food are one thing to buy, named the short way', () => {
    const toast = recipe('scallion-toast', ['bread', 'scallions'], { title: 'Scallion toast' });
    const eggs2 = recipe('green-onion-eggs', ['egg', 'green onion'], { title: 'Green onion eggs' });
    const v = simpleMealsView({ ...base, recipes: [toast, eggs2], inventory: [item('bread'), item('egg')] });
    expect(v.unlocks.map((u) => [u.name, u.recipes.length])).toEqual([['scallions', 2]]);
  });

  test('filters by count and kind, and counts each for the chips', () => {
    const v = simpleMealsView({ ...base, recipes: all, count: 2 });
    expect(v.total).toBe(3);
    expect(v.counts).toEqual({ 2: 3, 3: 3, 4: 0 });
    expect(v.kinds).toEqual({ breakfast: 2, main: 1, snack: 0, sweet: 0 });
    const b = simpleMealsView({ ...base, recipes: all, count: 2, kind: 'breakfast' });
    expect(b.canMake.concat(b.oneAway, b.more).map((e) => e.recipe.id).sort()).toEqual(['chili-crisp-eggs', 'feta-eggs']);
    expect(b.counts).toEqual({ 2: 2, 3: 0, 4: 0 });
  });

  test('allergies are a hard filter, packaged foods included', () => {
    const v = simpleMealsView({ ...base, recipes: all, allergies: ['nuts'] });
    expect([...v.canMake, ...v.oneAway, ...v.more].map((e) => e.recipe.id)).not.toContain('pesto-pasta');
    const soy = simpleMealsView({ ...base, recipes: all, allergies: ['soy'] });
    expect([...soy.canMake, ...soy.oneAway, ...soy.more].map((e) => e.recipe.id)).not.toContain('chili-crisp-eggs');
  });

  test('food about to expire comes first', () => {
    const v = simpleMealsView({ ...base, recipes: all, inventory: [item('spaghetti'), item('egg', 1), item('bread'), item('honey')] });
    expect(v.oneAway[0].usesExpiring).toEqual(['egg']);
  });

  test('a recipe listed twice shows once', () => {
    expect(simpleMealsView({ ...base, recipes: [pesto, pesto] }).total).toBe(1);
  });

  test('one thing away means you have the rest', () => {
    const salad = recipe('green-salad', ['lettuce'], { title: 'Green salad' });
    const v = simpleMealsView({ ...base, recipes: [salad, pesto], inventory: [item('spaghetti')] });
    expect(v.oneAway.map((e) => e.recipe.id)).toEqual(['pesto-pasta']);
    expect(v.more.map((e) => e.recipe.id)).toEqual(['green-salad']);
  });

  test('a staple covers its own food, not a different one that shares a word', () => {
    // Pepper, butter and flour are staples; shishito peppers, butter beans and flour tortillas aren't.
    const shishito = recipe('shishito', ['shishito pepper', 'lime'], { title: 'Blistered shishitos' });
    const beans = recipe('beans', ['canned butter bean', 'lemon'], { title: 'Lemony butter beans' });
    const quesadilla = recipe('quesadilla', ['flour tortilla', 'cheddar'], { title: 'Quesadilla' });
    const v = simpleMealsView({ ...base, recipes: [shishito, beans, quesadilla], inventory: [item('lime'), item('lemon'), item('cheddar')] });
    expect(v.canMake).toEqual([]);
    expect(v.oneAway.map((e) => e.missing[0]).sort()).toEqual(['canned butter bean', 'flour tortilla', 'shishito pepper']);
  });
});

describe('brand names and other spellings', () => {
  test('a brand or another spelling finds the product type', () => {
    expect(aliasFood('Boursin')).toBe('garlic and herb cheese spread');
    expect(aliasFood('SPAM')).toBe('canned luncheon meat');
    expect(aliasFood('Nutella')).toBe('chocolate hazelnut spread');
    expect(aliasFood('scallions')).toBe('green onion');
    expect(aliasFood("za'atar")).toBe('zaatar');
    expect(aliasFood('Kewpie mayo')).toBe('kewpie mayonnaise');
    expect(aliasFood('banana')).toBeUndefined();
  });

  test('the pantry and the recipe match across them', () => {
    expect(ingredientMatches('Boursin', 'garlic and herb cheese spread')).toBe(true);
    expect(ingredientMatches('scallions', 'green onion')).toBe(true);
    expect(ingredientMatches('spring onions', 'green onion')).toBe(true);
    expect(ingredientMatches('Spam', 'canned luncheon meat')).toBe(true);
    expect(ingredientMatches('heavy whipping cream', 'heavy cream')).toBe(true);
    expect(ingredientMatches('Old Bay', 'seafood seasoning')).toBe(true);
    expect(matchName('Parmigiano-Reggiano')).toBe(matchName('parmesan'));
  });

  test('only matching sees the alias: shelf life and aisle keep the name you gave', () => {
    expect(classify('Old Bay')).not.toBe(classify('shrimp'));
    expect(categorize('Old Bay')).not.toBe(categorize('shrimp'));
  });

  test('the same food by name matches, whatever aisle each spelling files under', () => {
    expect(itemMatches(item('tortilla chips'), 'tortilla chip')).toBe(true);
    expect(itemMatches(item('egg noodles'), 'egg noodle')).toBe(true);
  });

  test("the eggs you have give a recipe its egg yolks", () => {
    expect(ingredientMatches('eggs', 'egg yolk')).toBe(true);
    expect(ingredientMatches('large eggs', 'egg yolk')).toBe(true);
    expect(ingredientMatches('egg roll wrapper', 'egg yolk')).toBe(false);
  });

  test('luncheon meat and pork rinds are meat; cookie butter and marshmallow creme have their aisles', () => {
    expect(matchesTypes(recipe('spam-fries', ['canned luncheon meat', 'sriracha mayo']), ['vegetarian'])).toBe(false);
    expect(matchesTypes(recipe('nachos', ['chicharron', 'salsa']), ['vegetarian'])).toBe(false);
    expect(matchesTypes(recipe('chips', ['tortilla chip', 'salsa']), ['vegetarian'])).toBe(true);
    expect(classify('cookie butter')).toBe(classify('peanut butter'));
    expect(classify('marshmallow creme')).toBe(classify('strawberry jam'));
  });
});

describe('allergens packaged foods hide', () => {
  test('sauces, spice mixes and spreads', () => {
    expect(hiddenAllergens('tsuyu')).toEqual(expect.arrayContaining(['soy', 'wheat flour', 'fish']));
    expect(hiddenAllergens('japanese curry roux')).toEqual(expect.arrayContaining(['wheat flour', 'soy', 'milk']));
    expect(hiddenAllergens('mole paste')).toEqual(expect.arrayContaining(['peanut', 'sesame']));
    expect(hiddenAllergens('suya spice')).toEqual(['peanut']);
    expect(hiddenAllergens('kaya')).toEqual(['egg']);
    expect(hiddenAllergens('guacamole')).toEqual([]);
  });

  test('known products', () => {
    expect(hiddenAllergens('basil pesto')).toEqual(expect.arrayContaining(['pine nut', 'milk']));
    expect(hiddenAllergens('frozen puff pastry')).toEqual(expect.arrayContaining(['wheat flour', 'milk']));
    expect(hiddenAllergens('kimchi')).toEqual(expect.arrayContaining(['fish', 'shrimp']));
    expect(hiddenAllergens('chili crisp')).toEqual(expect.arrayContaining(['soy', 'sesame', 'peanut']));
    expect(hiddenAllergens('chocolate hazelnut spread')).toEqual(expect.arrayContaining(['hazelnut', 'milk']));
    expect(hiddenAllergens('everything bagel seasoning')).toEqual(['sesame']);
    expect(hiddenAllergens('lemon curd')).toEqual(expect.arrayContaining(['egg']));
  });

  test('whole foods and look-alikes hide nothing', () => {
    for (const n of ['banana', 'chicken thigh', 'chicken tenders', 'bean curd', 'caramelized onion', 'cocoa powder', 'ranchero sauce', 'oyster mushroom']) {
      expect([n, hiddenAllergens(n)]).toEqual([n, []]);
    }
    expect(hiddenAllergens('breaded chicken tenders')).toEqual(expect.arrayContaining(['wheat flour', 'egg']));
  });

  test('a food named vegan, dairy-free or plant protein hides no milk or egg', () => {
    expect(hiddenAllergens('vegan pesto')).not.toContain('milk');
    expect(hiddenAllergens('vegan pesto')).toContain('pine nut');
    expect(hiddenAllergens('dairy-free chocolate chips')).toEqual(['soy']);
    expect(hiddenAllergens('chocolate plant-based protein powder')).not.toContain('milk');
    expect(hiddenAllergens('chocolate chips')).toContain('milk');
  });

  test('the allergy filter reads them, even when a recipe does not say', () => {
    const pesto = recipe('p', ['spaghetti', 'pesto']);
    expect(violatesAllergies(pesto, ['nuts'])).toBe(true);
    expect(violatesAllergies(pesto, ['dairy'])).toBe(true);
    expect(violatesAllergies(recipe('k', ['rice', 'kimchi']), ['fish'])).toBe(true);
    expect(violatesAllergies(recipe('b', ['brie', 'frozen puff pastry']), ['gluten'])).toBe(true);
    expect(violatesAllergies(recipe('t', ['tortilla chip', 'salsa']), ['nuts'])).toBe(false);
  });

  test('cheeses, fish and shellfish the old lists missed', () => {
    expect(isAllergen('pecorino romano', ['dairy'])).toBe(true);
    expect(isAllergen('ricotta', ['dairy'])).toBe(true);
    expect(isAllergen('halloumi', ['dairy'])).toBe(true);
    expect(isAllergen('king prawn', ['shellfish'])).toBe(true);
    expect(isAllergen('calamari', ['shellfish'])).toBe(true);
    expect(isAllergen('smoked trout', ['fish'])).toBe(true);
    expect(isAllergen('canned sardine', ['fish'])).toBe(true);
    expect(isAllergen('macadamia nut', ['tree nuts'])).toBe(true);
    expect(isAllergen('white miso', ['soy'])).toBe(true);
    // Not hiding inside other foods.
    expect(isAllergen('orange peel', ['fish'])).toBe(false);
    expect(isAllergen('jackfruit', ['dairy'])).toBe(false);
  });
});

test('bank recipes keep what a product contains and the brand tip', () => {
  const r = parseBankRecipe({
    id: 'boursin-pasta',
    status: 'published',
    variant_of: null,
    variant: null,
    updated_at: '2026-12-15T00:00:00Z',
    recipe: {
      id: 'boursin-pasta',
      title: 'Boursin pasta',
      minutes: 20,
      kind: 'recipe',
      tags: ['dinner'],
      ingredients: [
        { name: 'penne', use: 'half', amount: '8 oz', contains: ['wheat flour'] },
        { name: 'garlic and herb cheese spread', use: 'all', amount: '1 wheel', contains: ['milk'], brand: 'Boursin' },
      ],
      steps: ['Boil the penne.', 'Stir in the cheese spread with pasta water.'],
    },
  })!;
  expect(r.ingredients[1]).toEqual(expect.objectContaining({ contains: ['milk'], brand: 'Boursin' }));
  expect(simpleCount(r)).toBe(2);
});
