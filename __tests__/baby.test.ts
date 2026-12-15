// Baby-friendly: the rules (honey, heat, choking, raw, mercury, alcohol, caffeine,
// sweets, sugar and salt), the tips for the baby's portion, the allergens the note
// lists, and how the one-time review of the bank fits in.

import {
  BABY_ALLERGENS,
  BABY_TIPS,
  SMALL_CHILI_TSP_PER_SERVING,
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
    // Hot blends with no chili in their names.
    for (const hot of ['berbere', 'suya spice', 'shichimi togarashi', 'nduja', "frank's redhot"]) {
      expect([hot, reasons(plus(ing(hot, '1 tsp')))]).toEqual([hot, ['spicy']]);
    }
    expect(reasons(recipe({ title: 'Suya beef skewers' }))).toContain('spicy');
    // Spanish "suya" is "theirs".
    expect(isBabyFriendly(recipe({ steps: ['Cocina el pollo.', 'Cada quien sirve la suya.'] }))).toBe(true);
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
    // 1½ tbsp is 4½ tsp: more than a teaspoon a serving for four.
    expect(reasons(plus(ing('soy sauce', '1½ tbsp')))).toEqual(['saltySauce']);
    expect(reasons(recipe({ steps: ['Cook the chicken.', 'Stir in 1 1/2 tbsp soy sauce.'] }))).toEqual(['saltySauce']);
  });

  test('noodle soup bases are salty sauces; kecap manis is a sweet one, not a peanut', () => {
    expect(reasons(plus(ing('mentsuyu', '¼ cup')))).toEqual(['saltySauce']);
    expect(reasons(plus(ing('tsuyu', '3 tbsp')))).toEqual(['saltySauce']);
    const kecap = babyCheck(plus(ing('kecap mani', '2 tbsp')));
    expect(kecap.reasons.map((x) => x.id)).toEqual(['sugar']);
    expect(kecap.allergens).not.toContain('peanut');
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

describe('baby-friendly: a little plain chili powder', () => {
  // 1 tsp of chili powder for 4: a quarter teaspoon a serving.
  const tacos = (over: Partial<Recipe> = {}, ...more: RecipeIngredient[]) =>
    recipe({
      title: 'Chicken tacos',
      cuisine: 'mexican',
      ingredients: [ing('chicken breast', '1 lb'), ing('corn tortillas', '8'), ing('chili powder', '1 tsp'), ...more],
      steps: ['Season the chicken with the chili powder and cook it through.', 'Serve in warm tortillas.'],
      ...over,
    });
  /** Just these ingredients in the tacos. */
  const only = (over: Partial<Recipe>, ...ings: RecipeIngredient[]) => tacos({ ...over, ingredients: [ing('chicken breast', '1 lb'), ...ings] });
  const hot = (r: Recipe) =>
    babyCheck(r)
      .reasons.filter((x) => x.id === 'spicy')
      .map((x) => x.food);

  test(`less than ${SMALL_CHILI_TSP_PER_SERVING} tsp a serving stays in, with the tip to set the baby's portion aside first`, () => {
    expect(babyCheck(tacos())).toMatchObject({ ok: true, reasons: [] });
    expect(foodsFor(tacos(), 'setAsideChili')).toEqual(['chili powder']);
    expect(isBabyFriendly(tacos())).toBe(true);
    // Strictly less than ½ tsp a serving: 1½ tsp for 4 stays in; 2 tsp for 4 (exactly ½) doesn't.
    expect(isBabyFriendly(only({}, ing('chili powder', '1½ tsp')))).toBe(true);
    expect(hot(only({}, ing('chili powder', '2 tsp')))).toEqual(['chili powder']);
    expect(hot(only({ servings: 2 }, ing('chili powder', '1 tsp')))).toEqual(['chili powder']);
    expect(hot(only({}, ing('chili powder', '1 tbsp')))).toEqual(['chili powder']);
    expect(hot(only({ servings: 2 }, ing('chili powder', '1½ tsp')))).toEqual(['chili powder']);
    // All of it together: the tacos' 1 tsp and ½ tsp more is 1½ for 4; 1 tsp more is 2 (½ a serving, too much).
    expect(isBabyFriendly(tacos({}, ing('chili powder', '½ tsp')))).toBe(true);
    expect(hot(tacos({}, ing('chili powder', '1 tsp')))).toEqual(['chili powder']);
    // A weight reads at 2.5 g a teaspoon: 4 g for 4 is 1.6 teaspoons, 5 g is 2 (too much).
    expect(isBabyFriendly(only({}, ing('chili powder', '4 g')))).toBe(true);
    expect(isBabyFriendly(only({}, ing('chili powder', '5 g')))).toBe(false);
    expect(isBabyFriendly(only({}, ing('chili powder', '6 g')))).toBe(false);
    // An amount it doesn't give can't be told.
    expect(hot(only({}, ing('chili powder', 'to taste')))).toEqual(['chili powder']);
    expect(hot(only({}, ing('chili powder')))).toEqual(['chili powder']);
    // Optional is as before: leave it out of the baby's portion.
    expect(foodsFor(only({}, ing('chili powder', '1 tbsp', { optional: true })), 'skip')).toEqual(['chili powder']);
  });

  test('only plain chili powder, the American blend: every other kind is still hot', () => {
    for (const name of ['kashmiri chili powder', 'red chili powder', 'hot chili powder', 'ancho chili powder', 'chipotle chili powder', 'chile powder', 'chilli powder', 'chile en polvo', 'chili flakes', 'cayenne']) {
      expect([name, isBabyFriendly(only({}, ing(name, '¼ tsp')))]).toEqual([name, false]);
    }
    // Chili powder only a step adds: how much, and which, the list doesn't say.
    expect(hot(only({ steps: ['Brown the chicken with salt, cumin, and chili powder.'] }))).toEqual(['chili']);
    // "Mild" chili powder never counted as hot.
    expect(babyCheck(only({}, ing('mild chili powder', '1 tbsp')))).toMatchObject({ ok: true });
  });

  test('never in Indian or other Asian dishes: by cuisine, name or spices', () => {
    for (const cuisine of ['indian', 'Indian', 'Indian-American', 'pakistani', 'thai', 'korean', 'japanese', 'chinese', 'Asian fusion', 'caribbean', 'ethiopian', 'british', 'mediterranean']) {
      expect([cuisine, isBabyFriendly(tacos({ cuisine }))]).toEqual([cuisine, false]);
    }
    for (const cuisine of ['american', 'Mexican', 'Tex-Mex', 'Southwestern', 'southern', 'Mexican-inspired', undefined]) {
      expect([cuisine, isBabyFriendly(tacos({ cuisine }))]).toEqual([cuisine, true]);
    }
    // No cuisine, or one that allows it: the dish's name and spices still tell.
    for (const title of ['Chicken tikka masala', 'Red lentil dal', 'Easy chicken curry', 'Aloo gobi', 'Keema with peas', 'Thai basil chicken']) {
      expect([title, isBabyFriendly(tacos({ cuisine: undefined, title }))]).toEqual([title, false]);
      expect([title, isBabyFriendly(tacos({ cuisine: 'american', title }))]).toEqual([title, false]);
    }
    for (const spice of ['garam masala', 'curry powder', 'ground turmeric', 'fenugreek leaves', 'curry leaves', 'ghee']) {
      expect([spice, hot(tacos({ cuisine: undefined }, ing(spice, '1 tsp')))]).toEqual([spice, ['chili powder']]);
    }
    expect(isBabyFriendly(tacos({ cuisine: undefined, tags: ['dinner', 'indian'] }))).toBe(false);
    // Garam masala on its own is still a mild spice.
    expect(isBabyFriendly(plus(ing('garam masala', '1 tsp')))).toBe(true);
  });

  test('never with anything else hot, even something optional or on top', () => {
    expect(hot(tacos({}, ing('jalapeño', '1')))).toEqual(['jalapeño', 'chili powder']);
    expect(hot(tacos({}, ing('jalapeño', '1', { optional: true })))).toEqual(['chili powder']);
    expect(hot(tacos({}, ing('hot sauce', 'for serving')))).toEqual(['chili powder']);
    expect(hot(tacos({}, ing('cayenne', 'pinch')))).toEqual(['cayenne', 'chili powder']);
    expect(hot(tacos({}, ing('chipotle in adobo', '1 tbsp')))).toEqual(['chipotle in adobo', 'chili powder']);
    expect(hot(tacos({}, ing('berbere', '½ tsp')))).toEqual(['berbere', 'chili powder']);
    expect(hot(tacos({ title: 'Spicy chicken tacos' }))).toEqual(['spicy', 'chili powder']);
    expect(hot(tacos({ tags: ['dinner', 'spicy'] }))).toEqual(['spicy', 'chili powder']);
    // A step that adds other chili: the list's chili powder isn't it.
    expect(hot(tacos({ steps: ['Season the chicken with the chili powder.', 'Add 2 dried chiles de árbol.'] }))).toEqual(expect.arrayContaining(['chili powder']));
    const flakes = tacos({ steps: ['Season the chicken with the chili powder.', 'Sprinkle with chili flakes if you like.'] });
    expect(hot(flakes)).toEqual(['chili powder']);
    expect(foodsFor(flakes, 'skip')).toEqual(['chili']);
    // Mild chiles aren't heat.
    expect(isBabyFriendly(tacos({}, ing('mild green chiles', '1 can')))).toBe(true);
  });

  test('a step that names the chili powder from the list, in either language, is the same chili powder', () => {
    expect(isBabyFriendly(tacos({ steps: ['Mix the chili powder, cumin and salt.', 'Rub it on the chicken and grill.'] }))).toBe(true);
    // The AI's Spanish recipes: English ingredient names, Spanish steps.
    expect(isBabyFriendly(tacos({ title: 'Tacos de pollo', steps: ['Sazona el pollo con el chile en polvo y cocínalo bien.'] }))).toBe(true);
    // A Spanish recipe of your own: "chile en polvo" may be straight ground chile.
    const propios = recipe({
      title: 'Tacos de pollo',
      ingredients: [ing('pechuga de pollo', '500 g'), ing('tortillas de maíz', '8'), ing('chile en polvo', '1 cucharadita')],
      steps: ['Sazona el pollo con el chile en polvo.'],
    });
    expect(hot(propios)).toEqual(['chile en polvo']);
  });

  test('bank dishes: an Indian dish and a lot of it still no', () => {
    // 1 tsp for 4, but in an Indian dish.
    expect(hot(byTitle('Egg curry'))).toEqual(['chili powder']);
    // 3 tbsp for 4.
    expect(hot(byTitle('Tex-Mex cheese enchiladas'))).toEqual(['chili powder']);
    // 1 tsp for 4 in an American dish is a tip now; the ketchup's sugar still says no.
    expect(reasons(byTitle('Lentil sloppy joes'))).toEqual(['sugar']);
    expect(foodsFor(byTitle('Lentil sloppy joes'), 'setAsideChili')).toEqual(['chili powder']);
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
    ['1½ tbsp', 4.5],
    ['1 1/2 cups', 72],
    ['100 g', 25],
    ['1 cucharadita', 1],
    ['2 cucharadas', 6],
    ['media taza', 24],
    ['media cucharadita', 0.5],
    ['1 y ½ cucharadas', 4.5],
    ['1/4 de taza', 12],
    ['un cuarto de taza', 12],
    ['tres cuartos de taza', 36],
    ['1 a 2 cucharaditas', 2],
    ['una pizca', 1 / 16],
    ['aprox. 2 cdas', 6],
  ])('%s is %d tsp', (amount, tsp) => {
    expect(teaspoons(amount)).toBeCloseTo(tsp);
  });

  test("amounts that aren't a measure say nothing", () => {
    expect(teaspoons('to taste')).toBeUndefined();
    expect(teaspoons('2 cloves')).toBeUndefined();
    expect(teaspoons(undefined)).toBeUndefined();
    // Not "a l(iter)".
    expect(teaspoons('al gusto')).toBeUndefined();
    expect(teaspoons('2 dientes')).toBeUndefined();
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
    // More than a teaspoon of soy sauce a serving (it's in their steps, and listed as an ingredient).
    'chicken-stir-fry',
    'fried-rice',
    'salmon-rice-bowl',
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
    expect(babyTipText({ id: 'setAsideChili', foods: ['chili powder'] })).toBe('Set aside the baby’s portion before you add the chili powder.');
    setLanguage('es');
    expect(babyTipText({ id: 'setAsideChili', foods: ['chili powder'] })).toBe('Aparta la porción del bebé antes de añadir el chile en polvo.');
    expect(babyTipText({ id: 'skip', foods: ['red pepper flakes', 'walnuts'] })).toBe('Deja fuera de la porción del bebé: red pepper flakes y walnuts.');
  });

  test("the sugar tip doesn't name sugar twice, in either language", () => {
    expect(babyTipText({ id: 'skipSugar', foods: ['azúcar'] })).toBe('Leave out the sugar if you can: babies under 2 shouldn’t have added sugar.');
    setLanguage('es');
    expect(babyTipText({ id: 'skipSugar', foods: ['azúcar'] })).toBe('Si puedes, no le pongas azúcar: los menores de 2 años no deben comer azúcar añadido.');
    expect(babyTipText({ id: 'skipSugar', foods: ['piloncillo'] })).toBe('Si puedes, deja fuera el azúcar añadido: piloncillo. Los menores de 2 años no deben comer azúcar añadido.');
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

describe('baby-friendly: Spanish recipes', () => {
  // A user's own recipe in Spanish: Spanish names and amounts.
  const plato = (...more: RecipeIngredient[]) =>
    recipe({
      title: 'Pollo con arroz',
      ingredients: [ing('pechuga de pollo', '1 lb'), ing('arroz', '1 taza'), ...more],
      steps: ['Cocina el arroz.', 'Cocina el pollo hasta que esté bien cocido.'],
    });
  // The AI's recipes in Spanish: Spanish steps, English ingredient names.
  const ai = (more: RecipeIngredient[], step: string) =>
    recipe({ title: 'Pollo con arroz', ingredients: [ing('chicken breast', '1 lb'), ing('rice', '1 cup'), ...more], steps: ['Cocina el arroz.', step] });

  test('the Spanish dish itself passes', () => {
    expect(babyCheck(plato())).toMatchObject({ ok: true, reasons: [] });
  });

  test.each([
    ['miel', '2 cucharadas', 'honey'],
    ['miel de abeja', '2 cucharadas', 'honey'],
    ['nueces enteras', '1 taza', 'choking'],
    ['cacahuates', '½ taza', 'choking'],
    ['palomitas de maíz', '2 tazas', 'choking'],
    ['salchichas', '4', 'choking'],
    ['salsa picante', '2 cucharadas', 'spicy'],
    ['chile de árbol', '2', 'spicy'],
    ['vino blanco', '1 taza', 'alcohol'],
    ['cerveza', '1 taza', 'alcohol'],
    ['café', '1 taza', 'caffeine'],
    ['té negro', '1 taza', 'caffeine'],
    ['pez espada', '1 lb', 'mercury'],
    ['cazón', '1 lb', 'mercury'],
    ['tocino', '4 rebanadas', 'salty'],
    ['jamón', '100 g', 'salty'],
    ['queso amarillo', '4 rebanadas', 'salty'],
    ['azúcar', '1 taza', 'sugar'],
    ['salsa de soya', '½ taza', 'saltySauce'],
    ['leche sin pasteurizar', '1 taza', 'raw'],
    ['huevo crudo', '1', 'raw'],
  ])('%s (%s) is a no: %s', (name, amount, reason) => {
    expect(reasons(plato(ing(name, amount)))).toContain(reason);
  });

  test('look-alikes are fine: nutmeg, wine vinegar, sweet peppers, alcohol-free beer', () => {
    const fine = [
      ['nuez moscada', '1 pizca'],
      ['vinagre de vino tinto', '1 cucharada'],
      ['cerveza sin alcohol', '1 taza'],
      ['pimientos dulces', '2'],
      ['chile dulce', '1'],
      ['zanahoria rallada', '1'],
      ['epazote', '2 ramas'],
      ['nopales', '2 tazas'],
    ];
    for (const [name, amount] of fine) expect([name, isBabyFriendly(plato(ing(name, amount)))]).toEqual([name, true]);
  });

  test('agave "honey" is a sugar, measured like one', () => {
    expect(isBabyFriendly(plato(ing('miel de agave', '1 cucharadita')))).toBe(true);
    expect(foodsFor(plato(ing('miel de agave', '1 cucharadita')), 'skipSugar')).toEqual(['miel de agave']);
    expect(reasons(plato(ing('miel de agave', '½ taza')))).toEqual(['sugar']);
  });

  test('Spanish amounts: a little sugar or soy sauce is a tip, more or "al gusto" a no', () => {
    expect(foodsFor(plato(ing('azúcar', '1 cucharadita')), 'skipSugar')).toEqual(['azúcar']);
    expect(foodsFor(plato(ing('salsa de soya', 'media cucharadita')), 'setAsideSauce')).toEqual(['salsa de soya']);
    expect(foodsFor(plato(ing('azúcar morena', '1 a 2 cucharaditas')), 'skipSugar')).toEqual(['azúcar morena']);
    expect(reasons(plato(ing('salsa de soya', '1 y ½ cucharadas')))).toEqual(['saltySauce']);
    expect(reasons(plato(ing('azúcar', 'al gusto')))).toEqual(['sugar']);
  });

  test('tips and allergens read Spanish too', () => {
    const c = babyCheck(plato(ing('crema de cacahuate', '2 cucharadas'), ing('uvas', '1 taza')));
    expect(c.ok).toBe(true);
    expect(c.tips.map((x) => x.id)).toEqual(expect.arrayContaining(['nutButter', 'cutRound']));
    expect(c.allergens).toContain('peanut');
    expect(babyCheck(plato(ing('bolillos', '2'))).allergens).toContain('wheat');
  });

  test('Spanish titles: desserts, heat and raw fish', () => {
    expect(reasons(recipe({ title: 'Pastel de chocolate' }))).toContain('sweets');
    expect(reasons(recipe({ title: 'Arroz con leche' }))).toContain('sweets');
    expect(reasons(recipe({ title: 'Camarones a la diabla' }))).toContain('spicy');
    expect(reasons(recipe({ title: 'Ceviche de pescado' }))).toContain('raw');
    expect(reasons(recipe({ title: 'Tiradito de pescado' }))).toContain('raw');
    expect(reasons(recipe({ title: 'Café de olla' }))).toContain('caffeine');
    // Meatloaf, oyster sauce and a glaze aren't any of those.
    expect(isBabyFriendly(recipe({ title: 'Pastel de carne' }))).toBe(true);
    expect(isBabyFriendly(recipe({ title: 'Pollo en salsa de ostión' }))).toBe(true);
    expect(isBabyFriendly(recipe({ title: 'Pollo glaseado con naranja' }))).toBe(true);
    // In English a cafe is a place.
    expect(isBabyFriendly(recipe({ title: 'Hong Kong cafe chicken and rice' }))).toBe(true);
    // Made for babies: the title isn't a dessert, the ingredients still have to pass.
    expect(isBabyFriendly(recipe({ title: 'Galletas de avena para bebé', ingredients: [ing('avena', '1 taza'), ing('plátano', '2')] }))).toBe(true);
    // One reason, however the accents fall.
    expect(reasons(recipe({ title: 'Torta de jamón', ingredients: [ing('bolillo', '1'), ing('jamón', '2 rebanadas'), ing('aguacate', '½')] }))).toEqual(['salty']);
  });

  test('a Spanish step that adds honey, wine, bacon or sugar is a no', () => {
    expect(reasons(ai([], 'Agrega 2 cucharadas de miel y mezcla.'))).toEqual(['honey']);
    expect(reasons(ai([], 'Agrega un chorrito de vino blanco.'))).toEqual(['alcohol']);
    expect(reasons(ai([], 'Fríe el tocino hasta que esté crujiente.'))).toEqual(['salty']);
    expect(reasons(ai([], 'Agrega 2 cucharadas de azúcar.'))).toEqual(['sugar']);
    expect(reasons(ai([], 'Agrega 1 y 1/2 cucharadas de salsa de soya.'))).toEqual(['saltySauce']);
    expect(foodsFor(ai([], 'Agrega 1/4 de cucharadita de azúcar.'), 'skipSugar')).toEqual(['azúcar']);
  });

  test("a step's Spanish name for a listed ingredient isn't a new food", () => {
    expect(isBabyFriendly(ai([ing('honey', '1 tbsp', { optional: true })], 'Sirve con un poco de miel, si quieres.'))).toBe(true);
    expect(isBabyFriendly(ai([ing('maple syrup', '1 tsp')], 'Rocía el jarabe de maple.'))).toBe(true);
    expect(isBabyFriendly(ai([ing('apricot preserves', '1 tsp')], 'Unta la mermelada.'))).toBe(true);
    expect(foodsFor(ai([ing('chicken broth', '2 cups')], 'Agrega el caldo.'), 'lowSodium')).toEqual(['chicken broth']);
    expect(foodsFor(ai([ing('tomato puree', '1 cup')], 'Agrega el puré de tomate.'), 'lowSodium')).toEqual(['tomato puree']);
    expect(foodsFor(ai([ing('diced tomatoes', '1 can')], 'Agrega los tomates en lata.'), 'lowSodium')).toEqual(['diced tomatoes']);
    expect(foodsFor(ai([ing('capers', '1 tsp')], 'Agrega las alcaparras.'), 'setAsideSauce')).toEqual(['capers']);
    expect(foodsFor(ai([ing('oyster sauce', '1 tsp')], 'Agrega la salsa de ostión.'), 'setAsideSauce')).toEqual(['oyster sauce']);
  });

  test('"la salsa" is the dish\'s own sauce; "salsa" alone is a jar of it', () => {
    expect(tips(ai([], 'Vierte la salsa sobre el pollo.'))).not.toContain('lowSodium');
    expect(foodsFor(ai([], 'Sirve con salsa.'), 'lowSodium')).toEqual(['salsa']);
    expect(foodsFor(ai([], 'Agrega la salsa de tomate.'), 'lowSodium')).toEqual(['salsa de tomate']);
    const soy = ai([], 'Agrega 1 cucharadita de salsa de soya.');
    expect(foodsFor(soy, 'setAsideSauce')).toEqual(['salsa de soya']);
    expect(tips(soy)).not.toContain('lowSodium');
  });

  test("garnishes and drinks on the side are tips, in the step's own spelling", () => {
    expect(foodsFor(ai([], 'Decora con nueces picadas.'), 'skip')).toEqual(['nueces']);
    expect(foodsFor(ai([], 'Acompaña con un té helado.'), 'skip')).toEqual(['té helado']);
    expect(foodsFor(ai([], 'Sirve con salsa picante al gusto, si quieres.'), 'skip')).toEqual(['salsa picante']);
  });

  test('brown is a color, not coffee; nutmeg is not a nut', () => {
    expect(isBabyFriendly(ai([], 'Dora el pollo hasta que tome un color café.'))).toBe(true);
    expect(isBabyFriendly(ai([], 'Espolvorea nuez moscada.'))).toBe(true);
    expect(isBabyFriendly(ai([], 'Agrega 1 cucharada de vinagre de vino tinto.'))).toBe(true);
  });

  test("foods the rules can't read: any in a Spanish recipe, most in any recipe, is a no", () => {
    expect(babyCheck(plato(ing('huauzontle', '2'))).reasons).toEqual([{ id: 'unknown', food: 'huauzontle' }]);
    expect(reasons(plato(ing('huitzitzilin', '1')))).toEqual(['unknown']);
    // "Blanquillo" is an egg in Mexico: read as "huevo" is.
    expect(reasons(plato(ing('blanquillo', '2')))).toEqual(reasons(plato(ing('huevo', '2'))));
    // A Caesar salad comes with the dressing's raw egg, in either language.
    expect(reasons(plato(ing('ensalada césar', '1')))).toContain('raw');
    expect(reasons(recipe({ ingredients: [ing('caesar salad kit', '1'), ing('rice', '1 cup')] }))).toContain('raw');
    expect(reasons(recipe({ ingredients: [ing('flurb', '1 cup'), ing('zixel', '2'), ing('rice', '1 cup')] }))).toEqual(['unknown']);
    // One the rules don't know among English foods they do isn't enough.
    expect(isBabyFriendly(plus(ing('shiso leaves', '4')))).toBe(true);
    expect(isBabyFriendly(recipe({ ingredients: [ing('silken tofu', '1 block'), ing('mexican crema', '2 tbsp'), ing('rice', '1 cup')] }))).toBe(true);
    expect(isBabyFriendly(recipe({ ingredients: [ing('labneh', '1 cup'), ing("za'atar", '1 tsp'), ing('olive oil', '1 tbsp')] }))).toBe(true);
  });
});
