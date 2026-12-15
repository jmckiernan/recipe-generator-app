// Baby-friendly: the rules (honey, heat, choking, raw, mercury, alcohol, caffeine,
// sweets, sugar and salt), the tips for the baby's portion, the allergens the note
// lists, and how the one-time review of the bank fits in.

import {
  BABY_ALLERGENS,
  BABY_TIPS,
  SMALL_TSP_PER_SERVING,
  babyAllergenText,
  babyCheck,
  babyReviewTips,
  babyTipText,
  isBabyFriendly,
  teaspoons,
} from '../src/domain/baby';
import { RECIPE_TYPES, describeTypes, matchesTypes, recipeTypeLabel } from '../src/domain/recipeTypes';
import { parseQuery, searchCollections, searchRecipes } from '../src/domain/search';
import { buildCollections, MIN_COLLECTION, RULES } from '../src/domain/collections';
import { countedIngredients } from '../src/domain/matcher';
import { violatesAllergies } from '../src/domain/taste';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import { BUILTIN_DRINKS } from '../src/data/drinks';
import { STORE_MEALS } from '../src/data/storeMeals';
import { setLanguage } from '../src/i18n';
import { buildUserRecipe, draftFrom } from '../src/domain/userRecipe';
import { babyGoal } from '../server/core';
import type { Recipe, RecipeIngredient } from '../src/domain/types';
import rawSample from './support/bankPerfSample.json';

afterEach(() => setLanguage('en'));

const ing = (name: string, amount?: string, extra: Partial<RecipeIngredient> = {}): RecipeIngredient => ({ name, use: 'all', amount, ...extra });
const recipe = (over: Partial<Recipe> = {}): Recipe => ({
  id: 'r',
  title: 'Weeknight chicken and rice',
  minutes: 30,
  kind: 'recipe',
  tags: ['dinner'],
  ingredients: [ing('chicken breast', '1 lb'), ing('rice', '1 cup')],
  steps: ['Cook the rice.', 'Cook the chicken until done.'],
  servings: 4,
  ...over,
});
/** The base dish plus these ingredients. */
const plus = (...more: RecipeIngredient[]) => recipe({ ingredients: [ing('chicken breast', '1 lb'), ing('rice', '1 cup'), ...more] });
const reasons = (r: Recipe) => babyCheck(r).reasons.map((x) => x.id);
const tips = (r: Recipe) => babyCheck(r).tips.map((x) => x.id);
const foodsFor = (r: Recipe, id: string) => babyCheck(r).tips.find((x) => x.id === id)?.foods ?? [];

const sample = rawSample as unknown as Recipe[];
const byTitle = (title: string) => {
  const r = sample.find((x) => x.title === title && !x.variantOf);
  if (!r) throw new Error(`not in the sample: ${title}`);
  return r;
};

describe('baby-friendly: the rules', () => {
  test('a plain home-cooked dish passes', () => {
    const c = babyCheck(recipe());
    expect(c).toMatchObject({ ok: true, rulesOk: true, reasons: [] });
    expect(isBabyFriendly(recipe())).toBe(true);
  });

  test('no honey, cooked or not, unless it can stay off the baby\'s plate', () => {
    expect(reasons(plus(ing('honey', '2 tbsp')))).toContain('honey');
    expect(reasons(recipe({ title: 'Honey garlic chicken' }))).toContain('honey');
    expect(isBabyFriendly(plus(ing('honey', '1 tsp', { optional: true })))).toBe(true);
    expect(tips(plus(ing('honey', '1 tsp', { optional: true })))).toContain('noHoney');
    expect(isBabyFriendly(plus(ing('honey', 'for drizzling')))).toBe(true);
    // Not honey.
    expect(isBabyFriendly(plus(ing('honeydew melon', '1 cup')))).toBe(true);
    expect(isBabyFriendly(plus(ing('honeycrisp apple', '1')))).toBe(true);
  });

  test('nothing hot; mild spices are fine', () => {
    expect(reasons(plus(ing('jalapeño', '1, diced')))).toContain('spicy');
    expect(reasons(plus(ing('chili powder', '1 tbsp')))).toContain('spicy');
    expect(reasons(plus(ing('sriracha', '1 tbsp')))).toContain('spicy');
    expect(reasons(recipe({ title: 'Spicy chicken and rice' }))).toContain('spicy');
    expect(reasons(recipe({ title: 'Jerk chicken thighs' }))).toContain('spicy');
    expect(reasons(recipe({ tags: ['dinner', 'spicy'] }))).toContain('spicy');
    for (const mild of ['paprika', 'ground cumin', 'cinnamon', 'garam masala', 'mild green chiles', 'sweet peppers', 'buffalo mozzarella']) {
      expect([mild, isBabyFriendly(plus(ing(mild, '1 tsp')))]).toEqual([mild, true]);
    }
    // "Jerk" the verb isn't jerk seasoning.
    expect(isBabyFriendly(recipe({ steps: ['Give the peel a quick jerk to slide the pizza off.'] }))).toBe(true);
    // Optional heat is a tip: leave it out of the baby's portion.
    const flakes = plus(ing('red pepper flakes', '¼ tsp', { optional: true }));
    expect(isBabyFriendly(flakes)).toBe(true);
    expect(foodsFor(flakes, 'skip')).toEqual(['red pepper flakes']);
  });

  test('nothing a baby can choke on: whole nuts, popcorn, hot dogs; nut butters and flours are fine', () => {
    expect(reasons(plus(ing('whole almonds', '¼ cup')))).toContain('choking');
    expect(reasons(plus(ing('hot dogs', '4')))).toContain('choking');
    expect(reasons(plus(ing('popcorn', '4 cups')))).toContain('choking');
    expect(reasons(plus(ing('tortilla chips', '2 cups')))).toContain('choking');
    for (const fine of ['peanut butter', 'almond flour', 'ground almonds', 'water chestnuts', 'cashew milk', 'tahini']) {
      expect([fine, isBabyFriendly(plus(ing(fine, '2 tbsp')))]).toEqual([fine, true]);
    }
    expect(tips(plus(ing('peanut butter', '2 tbsp')))).toContain('nutButter');
    // Nuts a step scatters on top are a garnish: a tip.
    const topped = recipe({ steps: ['Cook the chicken.', 'Top with chopped walnuts.'] });
    expect(isBabyFriendly(topped)).toBe(true);
    expect(foodsFor(topped, 'skip')).toEqual(['walnuts']);
  });

  test('nothing that has to stay raw', () => {
    expect(reasons(recipe({ title: 'Salmon sushi bowl' }))).toContain('raw');
    expect(reasons(recipe({ title: 'Eggs Benedict' }))).toContain('raw');
    expect(reasons(recipe({ title: 'Spaghetti carbonara' }))).toContain('raw');
    expect(reasons(recipe({ steps: ['Whisk in the raw egg yolks.'] }))).toContain('raw');
    expect(reasons(plus(ing('hollandaise sauce', '½ cup')))).toContain('raw');
    expect(isBabyFriendly(recipe({ title: 'Oyster mushroom stir-fry' }))).toBe(true);
  });

  test('no fish high in mercury', () => {
    expect(reasons(plus(ing('swordfish steaks', '1 lb')))).toContain('mercury');
    expect(reasons(plus(ing('king mackerel', '1 lb')))).toContain('mercury');
    expect(isBabyFriendly(plus(ing('salmon fillets', '1 lb')))).toBe(true);
    expect(tips(plus(ing('salmon fillets', '1 lb')))).toContain('flakeFish');
  });

  test('no alcohol or caffeine; vinegars and extracts are fine', () => {
    expect(reasons(plus(ing('dry white wine', '½ cup')))).toContain('alcohol');
    expect(reasons(plus(ing('mirin', '2 tbsp')))).toContain('alcohol');
    expect(reasons(recipe({ title: 'Penne alla vodka' }))).toContain('alcohol');
    expect(reasons(plus(ing('espresso powder', '1 tsp')))).toContain('caffeine');
    for (const fine of ['red wine vinegar', 'rice wine vinegar', 'vanilla extract', 'apple cider vinegar']) {
      expect([fine, isBabyFriendly(plus(ing(fine, '1 tbsp')))]).toEqual([fine, true]);
    }
  });

  test('no sweets or desserts, unless the dish is made for little ones', () => {
    expect(reasons(recipe({ title: 'Chocolate chip cookies' }))).toContain('sweets');
    expect(reasons(recipe({ title: 'Lemon cake' }))).toContain('sweets');
    expect(reasons(recipe({ tags: ['dessert'] }))).toContain('sweets');
    expect(reasons(plus(ing('chocolate chips', '½ cup')))).toContain('sweets');
    expect(isBabyFriendly(recipe({ title: 'Crab cakes' }))).toBe(true);
    expect(isBabyFriendly(recipe({ title: 'Potato cakes' }))).toBe(true);
    expect(isBabyFriendly(recipe({ title: 'Baby banana oat cookies' }))).toBe(true);
    // A roux the colour of milk chocolate has no chocolate in it.
    expect(isBabyFriendly(recipe({ steps: ['Stir the roux until it is the color of milk chocolate.'] }))).toBe(true);
  });

  test(`added sugar: at most ${SMALL_TSP_PER_SERVING} tsp a serving, and then the tip is to leave it out`, () => {
    // Four servings.
    const little = plus(ing('brown sugar', '1 tbsp'));
    expect(isBabyFriendly(little)).toBe(true);
    expect(tips(little)).toContain('skipSugar');
    expect(reasons(plus(ing('brown sugar', '¼ cup')))).toContain('sugar');
    expect(reasons(plus(ing('maple syrup', '3 tbsp')))).toContain('sugar');
    expect(reasons(plus(ing('bbq sauce', '1 cup')))).toContain('sugar');
    // No amount: can't tell, so no.
    expect(reasons(plus(ing('sugar')))).toContain('sugar');
    expect(isBabyFriendly(plus(ing('sugar snap peas', '2 cups')))).toBe(true);
  });

  test('salty sauces: a little is a tip, more is a no', () => {
    const little = plus(ing('soy sauce', '1 tbsp'));
    expect(isBabyFriendly(little)).toBe(true);
    expect(foodsFor(little, 'setAsideSauce')).toEqual(['soy sauce']);
    expect(reasons(plus(ing('soy sauce', '¼ cup')))).toContain('saltySauce');
    expect(reasons(plus(ing('fish sauce', '3 tbsp')))).toContain('saltySauce');
    expect(reasons(plus(ing('kalamata olives', '½ cup')))).toContain('saltySauce');
    // In the steps: the amount there decides; with none, it goes in at the end.
    expect(isBabyFriendly(recipe({ steps: ['Cook the chicken.', 'Toss with soy sauce.'] }))).toBe(true);
    expect(tips(recipe({ steps: ['Cook the chicken.', 'Toss with soy sauce.'] }))).toContain('setAsideSauce');
    expect(reasons(recipe({ steps: ['Cook the chicken.', 'Stir in 4 tbsp soy sauce.'] }))).toContain('saltySauce');
  });

  test('no salty processed food', () => {
    expect(reasons(plus(ing('bacon', '4 slices')))).toContain('salty');
    expect(reasons(plus(ing('smoked sausage', '12 oz')))).toContain('salty');
    expect(reasons(plus(ing('taco seasoning', '1 packet')))).toContain('salty');
    expect(reasons(plus(ing('cream of chicken soup', '1 can')))).toContain('salty');
    expect(isBabyFriendly(plus(ing('bacon', '2 slices', { optional: true })))).toBe(true);
    // Turkey in a sandwich is deli meat; in a soup it isn't.
    const sandwich = recipe({ title: 'Turkey sandwich', kind: 'assembly', ingredients: [ing('bread', '2 slices'), ing('turkey', '3 oz')] });
    expect(reasons(sandwich)).toContain('salty');
    expect(isBabyFriendly(recipe({ title: 'Turkey soup', ingredients: [ing('turkey', '1 lb'), ing('carrots', '2')] }))).toBe(true);
  });

  test("a store's own sauce or seasoned meat is salty; plain marinara just gets a tip", () => {
    const sauce = plus(ing('teriyaki sauce', '1 bottle', { product: 'Soy Vay Veri Veri Teriyaki' }));
    expect(isBabyFriendly(sauce)).toBe(false);
    const marinara = plus(ing('marinara', '1 jar', { product: 'Rao\'s Marinara' }));
    expect(isBabyFriendly(marinara)).toBe(true);
    expect(tips(marinara)).toContain('lowSodium');
  });

  test('no salads of raw leaves; leaves in a wrap stay off the baby\'s plate', () => {
    const salad = recipe({ title: 'Simple green salad', kind: 'assembly', ingredients: [ing('lettuce', '1 head'), ing('cucumber', '1')] });
    expect(reasons(salad)).toContain('rawLeaves');
    const wrap = recipe({ title: 'Chicken wrap', kind: 'assembly', ingredients: [ing('tortilla', '2'), ing('cooked chicken', '1 cup'), ing('lettuce', '1 cup')] });
    expect(isBabyFriendly(wrap)).toBe(true);
    expect(foodsFor(wrap, 'skip')).toEqual(['lettuce']);
    // Cooked greens are just food.
    const soup = recipe({ title: 'White bean and kale soup', ingredients: [ing('kale', '1 bunch'), ing('white beans', '1 can')] });
    expect(isBabyFriendly(soup)).toBe(true);
    expect(tips(soup)).not.toContain('skip');
    // An egg salad sandwich is a sandwich.
    expect(isBabyFriendly(recipe({ title: 'Egg salad sandwich', kind: 'assembly', ingredients: [ing('eggs', '4'), ing('bread', '4 slices'), ing('lettuce', '2 leaves')] }))).toBe(true);
  });

  test('raw hard vegetables: grate or cook them, unless the dish already does', () => {
    const wrap = recipe({
      title: 'Veggie wrap',
      kind: 'assembly',
      ingredients: [ing('tortilla', '2'), ing('hummus', '½ cup'), ing('cucumber', '½'), ing('carrot', '1, grated')],
      steps: ['Slice the cucumber.', 'Layer the cucumber, carrot and roasted red pepper on the tortillas.'],
    });
    expect(foodsFor(wrap, 'softVeg')).toEqual(['cucumber']);
    const steak = recipe({
      title: 'Cheesesteak sandwiches',
      ingredients: [ing('steak', '1 lb'), ing('onion', '1'), ing('bell pepper', '1'), ing('hoagie rolls', '4')],
      steps: ['Sauté the onion and bell pepper until soft.', 'Cook the steak and pile onto the rolls.'],
    });
    expect(tips(steak)).not.toContain('softVeg');
    // Grated or mashed in a step is soft enough; sliced thin is still a hard raw piece.
    const gyros = recipe({
      title: 'Ground beef gyros with tzatziki',
      tags: ['lunch', 'wrap'],
      ingredients: [ing('ground beef', '1 lb'), ing('pita bread', '4'), ing('greek yogurt', '1 cup'), ing('english cucumber', '½ medium'), ing('red onion', '½ small')],
      steps: [
        'Grate the ½ cucumber on the large holes of a box grater, then squeeze dry.',
        'Stir the cucumber into the greek yogurt.',
        'Brown the ground beef until cooked to 160°F.',
        'Thinly slice the red onion and pile onto the pita bread with the beef.',
      ],
    });
    expect(foodsFor(gyros, 'softVeg')).toEqual(['red onion']);
    // "Grate the cheese" doesn't grate the carrots in the next sentence.
    const sub = recipe({
      title: 'Veggie sub',
      kind: 'assembly',
      ingredients: [ing('sub rolls', '2'), ing('cheddar cheese', '2 oz'), ing('carrot', '1')],
      steps: ['Grate the cheddar cheese.', 'Slice the carrot into thin coins and layer on the rolls.'],
    });
    expect(foodsFor(sub, 'softVeg')).toEqual(['carrot']);
  });

  test('no ingredients, no verdict', () => {
    expect(reasons(recipe({ ingredients: [] }))).toEqual(['unknown']);
  });
});

describe('baby-friendly: amounts', () => {
  test.each([
    ['1 tsp', 1],
    ['2 tbsp', 6],
    ['¼ cup', 12],
    ['1-2 tsp', 2],
    ['1 to 2 tablespoons', 6],
    ['1 cup, packed', 48],
    ['20 g', 5],
    ['a pinch', 1 / 16],
    ['about 1 ½ tbsp', 4.5],
  ])('%s is %d tsp', (amount, tsp) => {
    expect(teaspoons(amount)).toBeCloseTo(tsp);
  });

  test("amounts that aren't a measure say nothing", () => {
    expect(teaspoons('to taste')).toBeUndefined();
    expect(teaspoons('2 cloves')).toBeUndefined();
    expect(teaspoons(undefined)).toBeUndefined();
  });
});

describe('baby-friendly: the note', () => {
  test('tips come safety first, in one fixed order', () => {
    const r = recipe({
      ingredients: [ing('chicken thighs', '1 lb'), ing('grapes', '1 cup'), ing('salt', '1 tsp'), ing('honey', 'for drizzling')],
      steps: ['Roast the chicken.', 'Halve the grapes.'],
    });
    const ids = tips(r);
    expect(ids).toEqual([...ids].sort((a, b) => BABY_TIPS.indexOf(a) - BABY_TIPS.indexOf(b)));
    expect(ids[0]).toBe('noHoney');
    expect(ids).toEqual(expect.arrayContaining(['setAsideSalt', 'cutRound', 'shredMeat']));
  });

  test('eggs that may be runny: cook the baby\'s until firm', () => {
    const toast = BUILTIN_RECIPES.find((r) => r.id === 'egg-toast')!;
    expect(isBabyFriendly(toast)).toBe(true);
    expect(tips(toast)).toContain('cookEggs');
    expect(tips(recipe({ steps: ['Fry the chicken over medium heat.'] }))).not.toContain('cookEggs');
  });

  test('allergens are listed, never held against the dish', () => {
    const toast = BUILTIN_RECIPES.find((r) => r.id === 'pb-banana')!;
    expect(babyCheck(toast)).toMatchObject({ ok: true, allergens: ['peanut', 'wheat'] });
    const c = babyCheck(plus(ing('soy sauce', '1 tsp'), ing('eggs', '2'), ing('almond milk', '1 cup'), ing('butternut squash', '1')));
    expect(c.allergens).toEqual(['egg', 'treeNut', 'wheat', 'soy']);
    expect(c.allergens).toEqual([...c.allergens].sort((a, b) => BABY_ALLERGENS.indexOf(a) - BABY_ALLERGENS.indexOf(b)));
    // Something optional isn't in every plate.
    expect(babyCheck(plus(ing('parmesan', '2 tbsp', { optional: true }))).allergens).toEqual([]);
    // Packaged products say what they contain.
    expect(babyCheck(plus(ing('pesto', '½ cup', { contains: ['pine nuts', 'parmesan'] }))).allergens).toEqual(['dairy', 'treeNut']);
    // Gear isn't food: corn arepa dough, the waffle iron.
    const arepas = recipe({ ingredients: [ing('masarepa', '2 cups')], steps: ['Make the dough with the masarepa.', 'Cook in the waffle iron.'] });
    expect(babyCheck(arepas).allergens).toEqual([]);
  });

  test('the verdict alone agrees with the full check', () => {
    for (const r of [...BUILTIN_RECIPES, ...sample.slice(0, 120)]) {
      const copy = { ...r };
      expect([r.id, isBabyFriendly(copy)]).toEqual([r.id, babyCheck(r).ok]);
    }
  });
});

describe('baby-friendly: the review of the bank', () => {
  test('a "no" from the review wins over the rules', () => {
    const c = babyCheck(recipe({ baby: { ok: false } }));
    expect(c).toMatchObject({ ok: false, rulesOk: true, reasons: [{ id: 'review', food: 'review' }] });
    expect(isBabyFriendly(recipe({ baby: { ok: false } }))).toBe(false);
  });

  test('a "yes" still has to pass the rules', () => {
    const r = plus(ing('honey', '2 tbsp'));
    r.baby = { ok: true, tips: ['Mash the rice.'] };
    expect(babyCheck(r)).toMatchObject({ ok: false, rulesOk: false });
  });

  test('editing what is in the dish, or how it is made, drops the review', () => {
    const bank = recipe({ id: 'bank-soup', title: 'Lentil soup', source: 'bank', baby: { ok: false }, steps: ['Simmer the lentils.', 'Blend.'] });
    const d = draftFrom(bank);
    expect(buildUserRecipe({ ...d, notes: 'Family favorite' }, bank).baby).toEqual({ ok: false });
    expect(buildUserRecipe({ ...d, ingredients: `${d.ingredients}\ncarrots` }, bank).baby).toBeUndefined();
    expect(buildUserRecipe({ ...d, steps: 'Simmer the lentils.\nBlend.\nAdd hot sauce.' }, bank).baby).toBeUndefined();
  });

  test("the review's tips, in the app's language", () => {
    const r = recipe({ baby: { ok: true, tips: ['Mash the rice.'], tipsEs: ['Haz puré el arroz.'] } });
    expect(babyReviewTips(r, 'en')).toEqual(['Mash the rice.']);
    expect(babyReviewTips(r, 'es')).toEqual(['Haz puré el arroz.']);
    expect(babyReviewTips(recipe({ baby: { ok: true, tips: ['Mash the rice.'] } }), 'es')).toEqual(['Mash the rice.']);
    expect(babyReviewTips(recipe({ baby: { ok: false, tips: ['x'] } }), 'en')).toEqual([]);
    expect(babyReviewTips(recipe(), 'en')).toEqual([]);
  });
});

describe('baby-friendly: real recipes', () => {
  const NOT_FOR_BABIES = [
    'turkey-sandwich',
    'side-salad',
    'shallot-vinaigrette-salad',
    'sheet-pan-sausage',
    'beef-tacos',
    'copycat-burrito-bowl',
    'copycat-chicken-sandwich',
    'copycat-crunchwrap',
    'copycat-orange-chicken',
    'remix-chili-mac',
    'remix-chili-potatoes',
    'remix-chicken-fried-rice',
    'remix-buffalo-chicken-wraps',
    'remix-rice-pudding',
    'remix-bbq-pork-sweet-potatoes',
    // Desserts and bakes: sweets and added sugar (and honey in the bark).
    'bake-apple-crisp',
    'bake-banana-bread',
    'bake-blueberry-muffins',
    'bake-chocolate-chip-cookies',
    'bake-chocolate-mug-cake',
    'bake-cocoa-brownies',
    'bake-frozen-yogurt-bark',
    'bake-lemon-yogurt-cake',
    'bake-strawberry-shortcake',
    'copycat-banana-pudding',
    'copycat-blueberry-muffins',
    'copycat-chocolate-chip-cookies',
    'copycat-cinnamon-rolls',
    'copycat-cinnamon-sugar-pretzels',
    'copycat-lemon-loaf',
    'copycat-original-cheesecake',
    'copycat-pumpkin-loaf',
    'remix-cake-trifle',
    'remix-cake-truffles',
    'remix-cookie-ice-cream-sandwiches',
  ];

  test('the built-in recipes', () => {
    const no = BUILTIN_RECIPES.filter((r) => !isBabyFriendly(r)).map((r) => r.id);
    expect(no.sort()).toEqual([...NOT_FOR_BABIES].sort());
  });

  test('drinks never are: juice and sweet drinks aren\'t for babies', () => {
    // Orange juice with grenadine passes every food rule; the drink block decides it.
    expect(BUILTIN_DRINKS.length).toBeGreaterThan(0);
    expect(BUILTIN_DRINKS.filter((r) => isBabyFriendly(r)).map((r) => r.id)).toEqual([]);
    const juice = BUILTIN_DRINKS.find((r) => r.id === 'zp-orange-sunrise')!;
    expect(babyCheck(juice).reasons.map((x) => x.id)).toEqual(['drink']);
  });

  test('most 2- and 3-ingredient recipes qualify', () => {
    const small = BUILTIN_RECIPES.filter((r) => r.ingredients.length <= 3);
    const yes = small.filter((r) => isBabyFriendly(r));
    expect(yes.length / small.length).toBeGreaterThan(0.6);
  });

  test('bank dishes', () => {
    for (const title of ['Instant Pot chicken noodle soup', 'Instant Pot red lentil dal', 'Tuscan white bean and kale soup', 'Lemon herb roast chicken']) {
      expect([title, isBabyFriendly(byTitle(title))]).toEqual([title, true]);
    }
    for (const title of [
      'Stand mixer chocolate chip cookies',
      'No-Bake strawberry cheesecake jars',
      'French dip sandwiches',
      'Cullen skink (Scottish smoked haddock chowder)',
      'Turkey Reuben sandwich',
      'Honey sriracha salmon bites',
      'Chicken marsala',
    ]) {
      expect([title, isBabyFriendly(byTitle(title))]).toEqual([title, false]);
    }
    // The dal's chili flakes are optional: a tip, not a no.
    expect(foodsFor(byTitle('Instant Pot red lentil dal'), 'skip')).toEqual(['red pepper flake']);
  });

  test('about a third of the bank qualifies: strict, not empty', () => {
    const mains = sample.filter((r) => !r.variantOf);
    const share = mains.filter((r) => isBabyFriendly(r)).length / mains.length;
    expect(share).toBeGreaterThan(0.2);
    expect(share).toBeLessThan(0.5);
  });

  test('store meals: sauces and seasoned meat no, rotisserie chicken and salmon yes', () => {
    const verdict = (title: string) => STORE_MEALS.filter((r) => r.title === title).map((r) => isBabyFriendly(r));
    expect(verdict('Salmon, rice & broccoli')).toEqual([true]);
    expect(verdict('Rotisserie chicken noodle soup').every(Boolean)).toBe(true);
    expect(verdict('Orange chicken stir-fry')).toEqual([false]);
    expect(verdict('Ground beef tacos').some(Boolean)).toBe(false);
  });

  test('fast enough to check every recipe in a big bank', () => {
    const many = Array.from({ length: 6 }, () => sample.map((r) => ({ ...r }))).flat();
    expect(many.length).toBeGreaterThan(2000);
    const start = Date.now();
    many.forEach((r) => isBabyFriendly(r));
    expect(Date.now() - start).toBeLessThan(1500);
  });
});

describe('Baby-friendly: the kind of recipe', () => {
  test('a diet kind: it narrows whatever else is picked', () => {
    const kind = RECIPE_TYPES.find((x) => x.id === 'baby-friendly')!;
    expect(kind.group).toBe('diet');
    const soup = recipe({ title: 'Lentil soup', tags: ['soup', 'vegetarian'], ingredients: [ing('red lentils', '1 cup'), ing('carrots', '2')] });
    const spicySoup = recipe({ ...soup, id: 's2', ingredients: [...soup.ingredients, ing('jalapeño', '1')] });
    expect(matchesTypes(soup, ['baby-friendly', 'vegetarian', 'soup'])).toBe(true);
    expect(matchesTypes(spicySoup, ['baby-friendly', 'soup'])).toBe(false);
    expect(describeTypes(['baby-friendly', 'soup'])).toBe('a soup & stew; baby-friendly');
  });

  test('the AI is told the rules only when it is picked', () => {
    expect(babyGoal({})).toBe('');
    expect(babyGoal({ types: 'a soup; high protein' })).toBe('');
    const goal = babyGoal({ types: describeTypes(['soup', 'baby-friendly']) });
    expect(goal).toMatch(/6 months/);
    expect(goal).toMatch(/no honey/);
    expect(goal).toMatch(new RegExp(`at most ${SMALL_TSP_PER_SERVING} tsp of added sugar`));
  });

  test('named in both languages', () => {
    expect(recipeTypeLabel('baby-friendly')).toBe('Baby-friendly');
    setLanguage('es');
    expect(recipeTypeLabel('baby-friendly')).toBe('Apto para bebés');
  });
});

describe('Baby-friendly: search', () => {
  const pool: Recipe[] = [
    recipe({ id: 'dal', title: 'Red lentil dal', ingredients: [ing('red lentils', '1 cup'), ing('baby spinach', '2 cups')] }),
    recipe({ id: 'ribs', title: 'Baby back ribs', ingredients: [ing('baby back ribs', '2 racks'), ing('bbq sauce', '1 cup')] }),
    recipe({ id: 'bars', title: 'Baby-friendly honey oat bars', ingredients: [ing('oats', '2 cups'), ing('honey', '¼ cup')] }),
    recipe({ id: 'chili', title: 'Spicy chili', ingredients: [ing('ground beef', '1 lb'), ing('chili powder', '2 tbsp')] }),
  ];
  const ids = (q: string) => searchRecipes(pool, q).map((h) => h.recipe.id);

  test('"baby", "toddler", "bebés" mean the kind', () => {
    for (const q of ['baby', 'babies', 'baby friendly', 'baby-led weaning', 'toddler', 'infant', 'para bebés', 'apto para bebés', 'BLW']) {
      expect([q, parseQuery(q).types]).toEqual([q, ['baby-friendly']]);
    }
    expect(parseQuery('toddler soup')).toMatchObject({ types: expect.arrayContaining(['baby-friendly', 'soup']) });
  });

  test('foods sold as "baby" stay food', () => {
    expect(parseQuery('baby spinach')).toMatchObject({ types: [], words: ['baby', 'spinach'] });
    expect(parseQuery('baby back ribs')).toMatchObject({ types: [], words: ['baby', 'back', 'ribs'] });
    expect(parseQuery('espinacas baby')).toMatchObject({ types: [], words: ['espinacas', 'baby'] });
    expect(parseQuery('baby carrots for baby')).toMatchObject({ types: ['baby-friendly'], words: ['baby', 'carrots'] });
    expect(ids('baby spinach')).toEqual(['dal']);
    expect(ids('baby back ribs')).toEqual(['ribs']);
  });

  test('only the rules decide, never the words in a title', () => {
    expect(ids('baby')).toEqual(['dal']);
    expect(ids('baby friendly')).toEqual(['dal']);
    expect(searchRecipes(pool, '', { types: ['baby-friendly'] }).map((h) => h.recipe.id)).toEqual(['dal']);
  });

  test('an edited amount is a new verdict', () => {
    const light = recipe({ id: 'stir-fry', title: 'Stir-fry', ingredients: [ing('chicken', '1 lb'), ing('soy sauce', '1 tbsp')] });
    expect(searchRecipes([light], 'baby')).toHaveLength(1);
    const salty = { ...light, ingredients: [ing('chicken', '1 lb'), ing('soy sauce', '½ cup')] };
    expect(searchRecipes([salty], 'baby')).toHaveLength(0);
    expect(searchRecipes([{ ...light, baby: { ok: false } }], 'baby')).toHaveLength(0);
  });

  test('finds the collection', () => {
    const collections = [
      { id: 'baby-friendly', title: 'Baby-friendly', blurb: 'For the whole family' },
      { id: 'vegetarian', title: 'Vegetarian', blurb: 'No meat or fish' },
    ];
    expect(searchCollections(collections, 'baby').map((c) => c.id)).toEqual(['baby-friendly']);
    expect(searchCollections(collections, 'baby spinach')).toEqual([]);
  });
});

describe('Baby-friendly: the collection', () => {
  const recipes = [...sample.filter((r) => !r.variantOf), ...BUILTIN_RECIPES];
  const build = () => buildCollections({ recipes, inventory: [], staples: DEFAULT_STAPLES, allergies: [], expiryWarnDays: 3 });

  test('right after Vegetarian, with only baby-friendly dishes, simplest first', () => {
    expect(RULES.map((r) => r.id).indexOf('baby-friendly')).toBe(RULES.map((r) => r.id).indexOf('vegetarian') + 1);
    const c = build().find((x) => x.id === 'baby-friendly')!;
    expect(c).toMatchObject({ title: 'Baby-friendly', icon: '👶' });
    expect(c.entries.length).toBeGreaterThanOrEqual(MIN_COLLECTION);
    expect(c.entries.every((e) => isBabyFriendly(e.recipe))).toBe(true);
    const sizes = c.entries.map((e) => countedIngredients(e.recipe, DEFAULT_STAPLES).length);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
  });

  test('allergies still come first', () => {
    const c = buildCollections({ recipes, inventory: [], staples: DEFAULT_STAPLES, allergies: ['egg'], expiryWarnDays: 3 }).find((x) => x.id === 'baby-friendly')!;
    expect(c.entries.length).toBeGreaterThan(0);
    expect(c.entries.some((e) => violatesAllergies(e.recipe, ['egg']))).toBe(false);
  });
});

describe('Baby-friendly: the note in words', () => {
  test('tips read as sentences, in both languages', () => {
    expect(babyTipText({ id: 'skip', foods: ['red pepper flakes', 'walnuts'] })).toBe('Leave out of the baby’s portion: red pepper flakes and walnuts.');
    expect(babyTipText({ id: 'skipSugar', foods: ['sugar'] })).toBe('Leave out the sugar if you can: babies under 2 shouldn’t have added sugar.');
    expect(babyTipText({ id: 'skipSugar', foods: ['brown sugar'] })).toBe('Leave out the brown sugar if you can: babies under 2 shouldn’t have added sugar.');
    expect(babyTipText({ id: 'setAsideSalt' })).toBe('Set aside the baby’s portion before you add salt.');
    setLanguage('es');
    expect(babyTipText({ id: 'skip', foods: ['red pepper flakes', 'walnuts'] })).toBe('Deja fuera de la porción del bebé: red pepper flakes y walnuts.');
  });

  test('every tip has its words', () => {
    for (const lang of ['en', 'es'] as const) {
      setLanguage(lang);
      for (const id of BABY_TIPS) {
        const text = babyTipText({ id, foods: ['x'] });
        expect([lang, id, text.includes('plan.recipe')]).toEqual([lang, id, false]);
      }
    }
  });

  test('allergens in a sentence', () => {
    expect(babyAllergenText([])).toBeUndefined();
    expect(babyAllergenText(['egg', 'dairy', 'wheat'])).toMatch(/^This dish has egg, dairy and wheat\./);
    setLanguage('es');
    expect(babyAllergenText(['egg', 'treeNut'])).toMatch(/^Este platillo tiene huevo y frutos secos\./);
  });
});
