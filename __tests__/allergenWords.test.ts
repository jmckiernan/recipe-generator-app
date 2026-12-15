// The allergy filter's words (src/domain/taste.ts, src/domain/packagedAllergens.ts):
// every food that has the allergen is flagged, under any of its names.

import { isAllergen, violatesAllergies } from '../src/domain/taste';
import { hiddenAllergens } from '../src/domain/packagedAllergens';
import type { Recipe } from '../src/domain/types';

function recipe(...names: string[]): Recipe {
  return { id: 'r', title: 'r', minutes: 10, kind: 'recipe', tags: [], steps: [], ingredients: names.map((name) => ({ name, use: 'some' })) };
}

describe('dairy foods without a dairy word in their name', () => {
  test('half-and-half and crème fraîche are dairy', () => {
    for (const n of ['half-and-half', 'half and half', 'Half & Half', 'creme fraiche', 'crème fraîche']) {
      expect([n, isAllergen(n, ['dairy'])]).toEqual([n, true]);
    }
    expect(isAllergen('half-and-half', ['lácteos'])).toBe(true);
    // A soup with nothing else from milk.
    expect(violatesAllergies(recipe('corn', 'potato', 'chicken broth', 'half-and-half'), ['dairy'])).toBe(true);
  });

  test('protein powder is whey or casein unless it says it is from plants', () => {
    expect(isAllergen('protein powder', ['dairy'])).toBe(true);
    expect(isAllergen('vanilla protein powder', ['dairy'])).toBe(true);
    expect(isAllergen('pea protein powder', ['dairy'])).toBe(false);
    expect(isAllergen('vegan vanilla protein powder', ['dairy'])).toBe(false);
    expect(isAllergen('plant-based protein powder', ['dairy'])).toBe(false);
    // Typed as "milk" too: whey is milk, pea protein isn't.
    expect(isAllergen('vanilla protein powder', ['milk'])).toBe(true);
    expect(isAllergen('pea protein powder', ['milk'])).toBe(false);
  });

  test('granola, muesli and trail mix can have milk; plain nuts do not', () => {
    for (const n of ['granola', 'muesli', 'trail mix']) expect([n, isAllergen(n, ['dairy'])]).toEqual([n, true]);
    expect(hiddenAllergens('granola')).toEqual(expect.arrayContaining(['almond', 'cashew', 'peanut', 'wheat flour', 'milk']));
    expect(isAllergen('mixed nuts', ['dairy'])).toBe(false);
    expect(isAllergen('mixed nuts', ['tree nuts'])).toBe(true);
  });
});

/** [name, allergy, flagged?] for each case, so a failure names the case. */
function flags(cases: [string, string][]): [string, string, boolean][] {
  return cases.map(([n, g]) => [n, g, isAllergen(n, [g])]);
}
const all = (cases: [string, string][], flagged: boolean) => cases.map(([n, g]): [string, string, boolean] => [n, g, flagged]);

describe('look-alikes: foods named after an allergen they do not have', () => {
  test('the reported false positives are not flagged', () => {
    const cases: [string, string][] = [
      ['peanut butter', 'dairy'], ['apple butter', 'dairy'], ['butter beans', 'dairy'], ['butter lettuce', 'dairy'],
      ['butternut squash', 'dairy'], ['cocoa butter', 'dairy'], ['coconut milk', 'dairy'], ['almond milk', 'dairy'],
      ['oat milk', 'dairy'], ['cream of tartar', 'dairy'], ['eggplant', 'egg'], ['oyster mushrooms', 'shellfish'],
      // Through the English name: coconut milk, eggplant, and Biscoff's cookie butter.
      ['leche de coco', 'dairy'], ['berenjena', 'egg'], ['Biscoff', 'dairy'],
    ];
    expect(flags(cases)).toEqual(all(cases, false));
  });

  test('nor the same foods under other names, or with the Spanish allergy names', () => {
    const cases: [string, string][] = [
      ['creamy peanut butter', 'dairy'], ['natural peanut butter', 'dairy'], ['powdered peanut butter', 'dairy'],
      ['almond butter', 'dairy'], ['cashew butter', 'dairy'], ['cacao butter', 'dairy'], ['butterhead lettuce', 'dairy'],
      ['canned butter beans', 'dairy'], ['canned light coconut milk', 'dairy'], ['Chinese eggplant', 'eggs'],
      ['king oyster mushrooms', 'shellfish'], ['oyster crackers', 'shellfish'],
      ['crema de cacahuate', 'dairy'], ['crema de maní', 'lácteos'], ['crema de coco', 'dairy'], ['mantequilla de maní', 'dairy'],
      ['leche de almendra', 'dairy'], ['leche de avena', 'dairy'],
      ['peanut butter', 'lácteos'], ['cream of tartar', 'lácteos'], ['leche de coco', 'lácteos'], ['Biscoff', 'lácteos'],
      ['eggplant', 'huevo'], ['berenjena', 'huevos'], ['oyster mushrooms', 'mariscos'],
      // Spanish names whose English name is already clear: corn tortillas, pumpkin seeds, tomato paste,
      // ginger beer and root beer.
      ['tortillas de maíz', 'gluten'], ['tortilla de maíz', 'trigo'], ['pepitas', 'gluten'], ['pepita', 'trigo'],
      ['pasta de tomate', 'gluten'], ['pasta de tomate', 'trigo'], ['cerveza de jengibre', 'gluten'], ['cerveza de raíz', 'trigo'],
    ];
    expect(flags(cases)).toEqual(all(cases, false));
  });

  test('recipes made only with look-alikes pass', () => {
    expect(violatesAllergies(recipe('peanut butter', 'sugar', 'egg', 'salt'), ['dairy'])).toBe(false);
    expect(violatesAllergies(recipe('eggplant', 'red bell pepper', 'yellow onion', 'olive oil', 'salt'), ['eggs'])).toBe(false);
    expect(violatesAllergies(recipe('ground pork', 'butter lettuce', 'hoisin sauce', 'soy sauce', 'rice vinegar'), ['dairy'])).toBe(false);
    expect(violatesAllergies(recipe('chicken thigh', 'canned coconut milk', 'green curry paste', 'fish sauce', 'jasmine rice'), ['dairy'])).toBe(false);
    // Oyster crackers have no oysters, but the chowder still has fish and milk.
    const chowder = recipe('cod', 'yukon gold potato', 'whole milk', 'butter', 'oyster crackers');
    expect([violatesAllergies(chowder, ['shellfish']), violatesAllergies(chowder, ['fish']), violatesAllergies(chowder, ['dairy'])]).toEqual([false, true, true]);
  });
});

describe('foods that keep their flag', () => {
  test('the allergens that look-alikes resemble', () => {
    const cases: [string, string][] = [
      ['butter', 'dairy'], ['ghee', 'dairy'], ['buttermilk', 'dairy'], ['unsalted butter', 'dairy'], ['mantequilla', 'dairy'],
      ['crema', 'lácteos'], ['crema de leche', 'dairy'], ['oyster sauce', 'shellfish'], ['smoked oysters', 'shellfish'], ['fish sauce', 'fish'],
      ['Worcestershire sauce', 'fish'], ['egg noodles', 'egg'], ['mayonnaise', 'egg'], ['huevo', 'huevo'],
      ['ajonjolí', 'sesame'], ['sésamo', 'sesame'], ['semillas de sésamo', 'sesame'], ['mantequilla de maní', 'peanuts'],
      ['salsa de soja', 'soy'], ['tortilla de harina', 'gluten'], ['pita', 'gluten'], ['pita chips', 'trigo'], ['pasta', 'gluten'],
      ['pasta de trigo', 'gluten'], ['cerveza', 'gluten'], ['1 lata de cerveza', 'gluten'], ['una cerveza oscura', 'trigo'],
      ['cerveza sin alcohol', 'gluten'], ['cerveza de trigo', 'gluten'],
    ];
    expect(flags(cases)).toEqual(all(cases, true));
  });

  test('a look-alike still has its own allergens', () => {
    const cases: [string, string][] = [
      ['almond milk', 'tree nuts'], ['leche de almendra', 'nueces de árbol'], ['peanut butter', 'peanuts'],
      ['creamy peanut butter', 'nuts'], ['crema de cacahuate', 'peanuts'], ['mantequilla de maní', 'cacahuates'],
      ['Biscoff', 'gluten'], ['Biscoff', 'soy'],
    ];
    expect(flags(cases)).toEqual(all(cases, true));
  });

  test('a look-alike counts only as the whole name or its end; the rest of the name still counts', () => {
    const cases: [string, string][] = [
      // Other foods: peanut butter cups are milk chocolate, and coconut milk powder often has milk protein.
      ['peanut butter cups', 'dairy'], ['coconut milk powder', 'dairy'],
      ['butter-roasted butternut squash', 'dairy'], ['brown butter', 'dairy'], ['buttercream', 'dairy'],
      ['cream of mushroom soup', 'dairy'], ['oyster mushroom and oyster stew', 'shellfish'],
      // Cookie butter is made of cookies, which often have milk (packagedAllergens); Biscoff's don't.
      ['cookie butter', 'dairy'],
    ];
    expect(flags(cases)).toEqual(all(cases, true));
  });

  test('allergies typed as one food', () => {
    const notFlagged: [string, string][] = [
      ['coconut milk', 'milk'], ['peanut butter', 'butter'], ['cream of tartar', 'cream'], ['cream of tartar', 'crema'],
      ['eggplant', 'egg'], ['oyster mushrooms', 'oyster'], ['oyster mushrooms', 'oysters'], ['pepitas', 'pita'],
      ['ginger beer', 'cerveza'], ['cerveza de raíz', 'cerveza'],
    ];
    const flagged: [string, string][] = [
      ['buttermilk', 'milk'], ['brown butter', 'butter'], ['ice cream', 'cream'], ['crema', 'crema'], ['egg noodles', 'egg'],
      ['oyster sauce', 'oyster'], ['oyster sauce', 'oysters'],
      // Corn tortillas are tortillas: only the gluten group lets them through.
      ['corn tortillas', 'tortilla'], ['tortillas de maíz', 'tortilla'],
      // The rest of a look-alike's name is a food too.
      ['coconut milk', 'coconut'], ['almond milk', 'almond'], ['oat milk', 'oat'], ['apple butter', 'apple'],
      ['butternut squash', 'squash'], ['butter lettuce', 'lettuce'], ['oyster mushrooms', 'mushroom'], ['cocoa butter', 'cocoa'],
    ];
    expect(flags(notFlagged)).toEqual(all(notFlagged, false));
    expect(flags(flagged)).toEqual(all(flagged, true));
  });
});

describe('bread rolls, matzo and ditalini have gluten', () => {
  test('every bread roll by name, matzo and ditalini, also in Spanish', () => {
    const cases: [string, string][] = [
      ['bolillo roll', 'gluten'], ['bolillos', 'gluten'], ['pan bolillo', 'gluten'], ['teleras', 'gluten'], ['bolillos', 'trigo'],
      ['hero roll', 'gluten'], ['sandwich rolls', 'wheat'], ['slider rolls', 'gluten'], ['hamburger rolls', 'gluten'],
      ['hot dog rolls', 'gluten'], ['potato rolls', 'gluten'], ['split-top rolls', 'gluten'], ['parker house rolls', 'gluten'],
      ['matzo', 'gluten'], ['matzos', 'wheat'], ['matzoh', 'gluten'], ['matzah', 'gluten'], ['matzá', 'trigo'],
      ['matzo meal', 'gluten'], ['egg matzo', 'gluten'], ['whole wheat matzo', 'gluten'],
      ['ditalini', 'gluten'], ['ditalini', 'trigo'], ['ditalini pasta', 'wheat'],
      // A gluten-free label doesn't take wheat out (wheat starch).
      ['gluten-free matzo', 'wheat'],
    ];
    expect(flags(cases)).toEqual(all(cases, true));
  });

  test('not the same foods made without wheat, nor other rolls', () => {
    const cases: [string, string][] = [
      // Oat matzo is made for people who can't have gluten; ditalini made from beans or rice says so.
      ['oat matzo', 'gluten'], ['oat matzah', 'gluten'], ['oat matzos', 'wheat'], ['gluten-free matzo', 'gluten'],
      ['chickpea ditalini', 'gluten'], ['brown rice ditalini', 'wheat'], ['gluten-free ditalini', 'gluten'],
      ['gluten-free hamburger rolls', 'gluten'],
      // Rolls that aren't bread.
      ['pork roll', 'gluten'], ['summer rolls', 'gluten'], ['sushi rolls', 'gluten'], ['cabbage rolls', 'gluten'],
      ['california roll', 'gluten'], ['rolled oats', 'gluten'], ['rollos de col', 'gluten'],
      // Spanish words that only hold "telera": pastry cream and a cocktail shaker.
      ['crema pastelera', 'gluten'], ['coctelera', 'gluten'],
    ];
    expect(flags(cases)).toEqual(all(cases, false));
  });

  test('typed as one food, the food made without wheat is still that food', () => {
    const cases: [string, string][] = [['oat matzo', 'matzo'], ['chickpea ditalini', 'ditalini'], ['bolillos', 'bolillo']];
    expect(flags(cases)).toEqual(all(cases, true));
  });

  test('recipes made with them', () => {
    expect(violatesAllergies(recipe('matzo', 'egg', 'butter', 'salt'), ['gluten'])).toBe(true);
    expect(violatesAllergies(recipe('ditalini', 'cannellini beans', 'crushed tomatoes', 'garlic'), ['wheat'])).toBe(true);
    expect(violatesAllergies(recipe('bolillo roll', 'refried beans', 'monterey jack'), ['gluten'])).toBe(true);
    expect(violatesAllergies(recipe('oat matzo', 'egg', 'olive oil', 'salt'), ['gluten'])).toBe(false);
    expect(violatesAllergies(recipe('chickpea ditalini', 'frozen peas', 'olive oil', 'garlic'), ['gluten'])).toBe(false);
  });
});

describe('mac and cheese has gluten; bread and butter pickles have no bread or butter', () => {
  test('mac and cheese is macaroni, however it is spelled', () => {
    const cases: [string, string][] = [
      ['mac and cheese', 'gluten'], ['Mac & Cheese', 'gluten'], ['mac-and-cheese', 'gluten'], ["mac 'n' cheese", 'gluten'],
      ['mac n cheese', 'gluten'], ['Kraft Mac & Cheese', 'gluten'], ['kraft mac and cheese', 'wheat'],
      ['white cheddar mac and cheese', 'gluten'], ['vegan mac and cheese', 'gluten'], ['mac and cheese', 'trigo'],
      ['macaroni and cheese', 'gluten'],
      // A gluten-free label doesn't take wheat out (wheat starch).
      ['gluten-free mac and cheese', 'wheat'],
      // Still cheese.
      ['mac and cheese', 'dairy'], ['Mac & Cheese', 'lácteos'],
    ];
    expect(flags(cases)).toEqual(all(cases, true));
  });

  test('not gluten-free mac and cheese, nor other foods that start with "mac"', () => {
    const cases: [string, string][] = [
      ['gluten-free mac and cheese', 'gluten'], ['gluten free Mac & Cheese', 'gluten'],
      ['macadamia nuts', 'gluten'], ['mackerel', 'wheat'],
    ];
    expect(flags(cases)).toEqual(all(cases, false));
  });

  test('bread and butter pickles, however the jar spells them', () => {
    const cases: [string, string][] = [
      ['bread and butter pickles', 'dairy'], ['bread and butter pickles', 'gluten'], ['bread and butter pickle', 'wheat'],
      ['bread & butter pickles', 'dairy'], ['bread-and-butter pickles', 'gluten'], ["bread 'n' butter pickles", 'dairy'],
      ['Claussen bread n butter pickles', 'gluten'], ['bread and butter pickle chips', 'dairy'], ['bread & butter chips', 'gluten'],
      ['bread and butter spears', 'dairy'], ['bread and butter zucchini pickles', 'gluten'],
      ['bread and butter pickles', 'lácteos'], ['bread and butter pickles', 'trigo'],
      // Typed as one food.
      ['bread and butter pickles', 'butter'], ['bread and butter pickles', 'bread'],
    ];
    expect(flags(cases)).toEqual(all(cases, false));
  });

  test('bread and butter, and pudding made with them, keep their flags; so does the rest of a name', () => {
    const cases: [string, string][] = [
      ['bread and butter', 'dairy'], ['bread and butter', 'gluten'], ['bread & butter', 'dairy'],
      ['bread and butter pudding', 'dairy'], ['bread and butter pudding', 'gluten'],
      // Three foods, not a jar of pickles.
      ['bread and butter and pickles', 'gluten'], ['bread and butter and pickles', 'dairy'],
      ['bread and butter pickles and butter', 'dairy'],
      ['butter', 'dairy'], ['bread', 'gluten'], ['butter', 'butter'], ['bread', 'bread'],
    ];
    expect(flags(cases)).toEqual(all(cases, true));
  });

  test('recipes made with them', () => {
    expect(violatesAllergies(recipe('mac and cheese', 'hot dogs', 'ketchup'), ['gluten'])).toBe(true);
    expect(violatesAllergies(recipe('Mac & Cheese', 'frozen peas'), ['wheat'])).toBe(true);
    expect(violatesAllergies(recipe('gluten-free mac and cheese', 'broccoli'), ['gluten'])).toBe(false);
    const burger = recipe('ground beef', 'cheddar', 'bread and butter pickles', 'iceberg lettuce');
    expect([violatesAllergies(burger, ['gluten']), violatesAllergies(burger, ['dairy'])]).toEqual([false, true]);
  });
});

describe('allergy groups typed another way', () => {
  test('stand for the whole group', () => {
    const cases: [string, string][] = [
      ['almonds', 'tree nut'], ['cashews', 'Tree-Nut'], ['walnuts', 'treenuts'], ['pecans', 'tree nut allergy'],
      ['almonds', 'nut'], ['cashews', 'nut'], ['peanut butter', 'nut'], ['peanut butter', 'peanut allergy'],
      ['butter', 'milk'], ['cheddar cheese', 'milk'], ['heavy cream', 'lactose'], ['parmesan', 'lactose intolerant'],
      ['greek yogurt', "cow's milk"], ['ghee', 'milk allergy'], ['ice cream', 'no dairy'], ['butter', 'casein'],
      ['shrimp', 'shell fish'], ['crab', 'crustaceans'], ['clams', 'mollusk'], ['mussels', 'molluscs'],
      ['salmon', 'seafood'], ['shrimp', 'seafood'], ['mayonnaise', 'egg whites'], ['tofu', 'soybeans'], ['edamame', 'soya'],
      ['tahini', 'sesame seeds'], ['bread', 'celiac'], ['spaghetti', 'coeliac'], ['soy sauce', 'gluten free'],
      ['crackers', 'gluten intolerance'],
    ];
    expect(flags(cases)).toEqual(all(cases, true));
  });

  test('with the group’s look-alikes and free-from labels', () => {
    const cases: [string, string][] = [
      ['coconut milk', 'milk'], ['almond milk', 'lactose'], ['peanut butter', "cow's milk"], ['vegan butter', 'lactose'],
      ['eggplant', 'egg whites'], ['oyster mushrooms', 'shell fish'], ['gluten-free bread', 'celiac'], ['buckwheat', 'celiac'],
      ['peanuts', 'tree nut'], ['kiwi', 'nut'],
    ];
    expect(flags(cases)).toEqual(all(cases, false));
    // Lactose-free milk is still milk.
    expect(isAllergen('lactose-free milk', ['lactose'])).toBe(true);
  });

  test('in recipes', () => {
    expect(violatesAllergies(recipe('spaghetti', 'parmesan', 'olive oil', 'garlic'), ['lactose'])).toBe(true);
    expect(violatesAllergies(recipe('chicken thigh', 'cashews', 'soy sauce'), ['tree nut'])).toBe(true);
    expect(violatesAllergies(recipe('chicken thigh', 'jasmine rice', 'garlic'), ['lactose', 'tree nut', 'shell fish'])).toBe(false);
  });

  test('a name that is no group stays no group, even an object key', () => {
    expect(isAllergen('butter', ['constructor allergy'])).toBe(false);
    expect(isAllergen('butter', ['to string'])).toBe(false);
  });
});

describe('mac and cheese and bread and butter pickles: more spellings', () => {
  test('mac and cheese is wheat too, also boxed; mace is not', () => {
    const cases: [string, string][] = [
      ['mac and cheese', 'wheat'], ['Mac & Cheese', 'wheat'], ["mac 'n' cheese", 'wheat'], ['mac n cheese', 'wheat'],
      ['boxed mac and cheese', 'gluten'], ['boxed mac and cheese', 'wheat'],
    ];
    expect(flags(cases)).toEqual(all(cases, true));
    expect(isAllergen('ground mace', ['wheat'])).toBe(false);
  });

  test('bread and butter pickles under more spellings and cuts', () => {
    const cases: [string, string][] = [
      ['bread & butter pickles', 'wheat'], ['bread-and-butter pickle chips', 'dairy'], ["bread 'n butter pickles", 'gluten'],
      ["bread n' butter pickles", 'dairy'], ['bread and butter pickle slices', 'dairy'], ['bread and butter pickle relish', 'gluten'],
    ];
    expect(flags(cases)).toEqual(all(cases, false));
  });
});
