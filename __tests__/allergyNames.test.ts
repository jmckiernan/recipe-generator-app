// Allergies as people type them (src/domain/taste.ts): in the plural, by another name for
// the allergen, or with words around it. Each still blocks every food that has it.

import { allergenIngredients, isAllergen, violatesAllergies } from '../src/domain/taste';
import type { Recipe } from '../src/domain/types';
import { hiddenAllergens } from '../src/domain/packagedAllergens';

/** [food, allergy, blocked?] for each case, so a failure names the case. */
function blocked(cases: [string, string][]): [string, string, boolean][] {
  return cases.map(([food, allergy]) => [food, allergy, isAllergen(food, [allergy])]);
}
const all = (cases: [string, string][], flag: boolean) => cases.map(([f, a]): [string, string, boolean] => [f, a, flag]);

test('a food typed in the plural blocks it in the singular too', () => {
  const cases: [string, string][] = [
    ['almond milk', 'almonds'], ['almond flour', 'almonds'], ['almond butter', 'almonds'], ['almond extract', 'almonds'],
    ['cashew butter', 'cashews'], ['cashew milk', 'cashews'], ['pecan pie', 'pecans'], ['walnut oil', 'walnuts'],
    ['pistachio gelato', 'pistachios'], ['hazelnut spread', 'hazelnuts'], ['pine nut pesto', 'pine nuts'],
    ['clam juice', 'clams'], ['mussel broth', 'mussels'], ['shrimp paste', 'shrimps'],
    ['strawberry jam', 'strawberries'], ['strawberry', 'strawberries'], ['tomato sauce', 'tomatoes'], ['peach yogurt', 'peaches'],
    ['mango salsa', 'mangoes'], ['oat milk', 'oats'], ['split peas', 'peas'], ['pea protein powder', 'peas'], ['green bean', 'beans'],
    ['chickpea flour', 'chickpeas'], ['lentil soup', 'lentils'], ['orange juice', 'oranges'], ['onion powder', 'onions'], ['peach jam', 'peaches'],
    ['cashew cream', 'cashews'], ['clam chowder', 'clams'],
    // In Spanish, and through the English name.
    ['leche de almendra', 'almendras'], ['almond flour', 'almendras'], ['camarón', 'camarones'], ['shrimp', 'camarones'],
  ];
  expect(blocked(cases)).toEqual(all(cases, true));
});

test('shrimp and prawns are the same food, and scampi either', () => {
  const cases: [string, string][] = [
    ['shrimp', 'prawns'], ['prawn', 'shrimp'], ['king prawns', 'shrimp'], ['scampi', 'shrimp'], ['shrimp scampi', 'prawns'], ['gambas', 'shrimp'],
  ];
  expect(blocked(cases)).toEqual(all(cases, true));
});

test('other names for an allergy group block the whole group', () => {
  const cases: [string, string][] = [
    // Milk is dairy: someone allergic to milk can't have cheese or whey either.
    ['cheese', 'milk'], ['butter', 'milk'], ['cream', 'milk'], ['yogurt', 'milk'], ['parmesan', 'milk'], ['ghee', 'milk'],
    ['vanilla protein powder', 'milk'], ['cheese', 'cow milk'], ['cheese', "cow's milk"], ['milk', 'lactose'], ['cheese', 'casein'],
    ['cheese', 'whey'],
    ['shrimp', 'seafood'], ['salmon', 'seafood'], ['crab', 'crustaceans'], ['clam', 'molluscs'], ['squid', 'mollusks'], ['shrimp', 'shell fish'],
    ['almond', 'tree nut'], ['almond', 'tree-nuts'], ['almond', 'nut'], ['cashew', 'nut'], ['peanut', 'nut'],
    ['hummus', 'sesame seeds'], ['tahini', 'sesame seeds'], ['tofu', 'soybeans'], ['tofu', 'soybean'], ['miso', 'soya'],
    ['bread', 'celiac'], ['pasta', 'coeliac'], ['bread', 'celiac disease'], ['bread', 'wheat flour'], ['pasta', 'wheat flour'],
    ['meringue', 'egg whites'], ['mayo', 'egg yolk'],
    // In Spanish.
    ['cheese', 'leche'], ['queso', 'lactosa'], ['pan', 'celíaco'], ['calamar', 'moluscos'], ['salmón', 'pescados y mariscos'],
    ['tahini', 'semillas de sésamo'], ['trigo', 'gluten'], ['trigo', 'wheat'], ['cebada', 'gluten'], ['centeno', 'trigo'],
  ];
  expect(blocked(cases)).toEqual(all(cases, true));
});

test('the words people put around an allergy', () => {
  const cases: [string, string][] = [
    ['peanut', 'peanut allergy'], ['peanut butter', 'peanut allergy'], ['bread', 'wheat allergy'], ['shrimp', 'allergic to shrimp'],
    ['shrimp', 'an allergy to shellfish'], ['egg', 'allergy to eggs'], ['cheese', 'lactose intolerance'], ['cheese', 'lactose intolerant'],
    ['bread', 'gluten-free'], ['bread', 'gluten free'], ['cheese', 'dairy-free'], ['almond', 'nut-free'], ['walnut', 'no nuts'],
    ['maní', 'alergia al maní'], ['cacahuate', 'alérgico a los cacahuates'], ['queso', 'intolerancia a la lactosa'], ['pan', 'sin gluten'],
    ['peanut', 'peanuts.'], ['cheese', '(dairy)'],
  ];
  expect(blocked(cases)).toEqual(all(cases, true));
});

test('several allergies typed as one', () => {
  const cases: [string, string][] = [
    ['peanut', 'peanuts and tree nuts'], ['almond', 'peanuts and tree nuts'], ['cheese', 'dairy & eggs'], ['mayo', 'dairy & eggs'],
    ['butter', 'milk/eggs'], ['meringue', 'milk/eggs'], ['almond milk', 'peanuts and almonds'], ['satay', 'peanuts and almonds'],
    ['shrimp', 'allergic to shellfish or fish'], ['salmon', 'allergic to shellfish or fish'], ['pan', 'gluten y lácteos'], ['queso', 'gluten y lácteos'],
    ['maní', 'alergia al maní y a las nueces'], ['nuez', 'alergia al maní y a las nueces'],
    // Half and half is one food, however it's written.
    ['half-and-half', 'half & half'], ['half and half', 'half and half'],
  ];
  expect(blocked(cases)).toEqual(all(cases, true));
});

test('foods made with milk under their own names, with or without accents', () => {
  const cases: [string, string][] = [
    ['chèvre', 'dairy'], ['comté', 'dairy'], ['neufchâtel', 'dairy'], ['edam', 'dairy'], ['grana padano', 'dairy'], ['munster', 'milk'],
    ['curd', 'dairy'], ['dahi', 'dairy'], ['lassi', 'dairy'], ['cuajada', 'dairy'], ['hollandaise', 'dairy'], ['beurre blanc', 'dairy'],
    ['margarine', 'dairy'], ['tiramisu', 'dairy'], ['tiramisu', 'eggs'], ['tiramisu', 'gluten'], ['crème brûlée', 'dairy'],
    ['crème brûlée', 'eggs'], ['crêpes', 'dairy'], ['crêpes', 'eggs'],
  ];
  expect(blocked(cases)).toEqual(all(cases, true));
  expect(hiddenAllergens('bean curd')).toEqual([]);
  expect(hiddenAllergens('vegan margarine')).toEqual([]);
});

test('foods that only look like the allergy stay', () => {
  const cases: [string, string][] = [
    // Plant milks and nut butters have no milk; buckwheat, corn and rice no gluten.
    ['almond milk', 'milk'], ['coconut milk', 'milk'], ['oat milk', 'milk'], ['peanut butter', 'milk'], ['cocoa butter', 'milk'],
    ['butternut squash', 'milk'], ['pea protein powder', 'milk'], ['leche de almendra', 'lactosa'],
    ['eggplant', 'egg whites'], ['buckwheat', 'celiac'], ['corn tortillas', 'celiac'], ['rice noodles', 'coeliac'], ['rice', 'gluten free'],
    ['trigo sarraceno', 'gluten'], ['alforfón', 'trigo'],
    // Peanuts aren't tree nuts; coconut, nutmeg, doughnuts and water chestnuts aren't nuts.
    ['peanut', 'tree nut'], ['coconut', 'nuts'], ['nutmeg', 'nuts'], ['nuez moscada', 'nueces'], ['doughnut', 'nuts'], ['water chestnuts', 'nuts'],
    ['oyster mushrooms', 'molluscs'], ['crab apples', 'crustaceans'], ['crab apples', 'crabs'], ['oyster crackers', 'oysters'],
    ['salmon', 'shellfish'], ['crayfish', 'fish'], ['sesame oil', 'soybeans'],
    // A whole word only: peanuts aren't peas, goat cheese isn't oats, and white chocolate isn't any chocolate.
    ['peanut', 'peas'], ['pear', 'peas'], ['goat cheese', 'oats'], ['vanilla bean', 'green beans'], ['banana', 'strawberries'],
    ['chocolate', 'white chocolate'], ['dark chocolate', 'white chocolate'], ['pasta sauce', 'pasta'], ['butternut squash', 'butters'],
    // The allergy, not the words around it.
    ['cashew', 'peanut allergy'], ['cheese', 'peanut allergy'],
  ];
  expect(blocked(cases)).toEqual(all(cases, false));
});

test('a short food you type counts in foods made of it; typed in the plural, its singular as a whole word', () => {
  const hidden: [string, string][] = [
    ['peas', 'pea'], ['split pea soup', 'pea'], ['sugar snap peas', 'pea'], ['green tea', 'tea'], ['dark rum', 'rum'], ['gin', 'gin'],
    ['smoked ham hock', 'ham'], ['rolled oats', 'oat'], ['oatmeal', 'oats'], ['oatmeal', 'oat'], ['té verde', 'té'],
  ];
  const kept: [string, string][] = [
    ['peach', 'peas'], ['pear', 'peas'], ['peanut butter cookies', 'peas'], ['rice', 'ices'], ['spice blend', 'ices'],
    ['ginger', 'gins'], ['steak', 'teas'], ['bread crumbs', 'rums'], ['orange peel', 'eels'], ['graham crackers', 'hams'],
  ];
  expect(blocked(hidden)).toEqual(all(hidden, true));
  expect(blocked(kept)).toEqual(all(kept, false));
});

test('the allergy as typed counts anywhere in a name: the safe reading', () => {
  // Typed alone, a short name keeps out foods that only hold its letters too, unless they
  // never hold the allergen (NOT_ALLERGEN).
  const cases: [string, string][] = [['peach', 'pea'], ['rice', 'ice'], ['coconut', 'nut'], ['pineapple', 'apple'], ['peppercorns', 'corn']];
  expect(blocked(cases)).toEqual(all(cases, true));
});

test('a longer food you type counts inside other words, but not in foods that only look like it', () => {
  const hidden: [string, string][] = [
    ['cornstarch', 'corn'], ['popcorn', 'corn'], ['sweetcorn', 'corn'], ['cornmeal', 'corn'], ['corn tortillas', 'corn'],
    ['maicena', 'maíz'], ['cherry', 'cherries'], ['cherry pie', 'cherry'], ['blueberries', 'berries'], ['strawberry jam', 'berries'],
    ['watermelon', 'melon'], ['applesauce', 'apple'], ['lemonade', 'lemon'], ['black peppercorns', 'pepper'], ['brown rice', 'rice'],
    ['cornstarch', 'maíz'], ['honey mustard', 'miel'], ['apple juice', 'manzanas'],
  ];
  const kept: [string, string][] = [
    ['pineapple', 'apples'], ['lemongrass', 'lemons'], ['pearl barley', 'pears'], ['peppermint tea', 'peppers'],
    // In Spanish, under the English name: maize isn't in peppercorns, rice in licorice or honey in honeydew.
    ['peppercorns', 'maíz'], ['acorn squash', 'maíz'], ['cherry tomatoes', 'cerezas'], ['pineapple', 'manzanas'], ['licorice', 'arroz'],
    ['beefsteak tomatoes', 'carne de res'], ['honeydew melon', 'miel'],
  ];
  expect(blocked(hidden)).toEqual(all(hidden, true));
  expect(blocked(kept)).toEqual(all(kept, false));
});

test('a recipe says which of its ingredients hold an allergen', () => {
  const ingredients = ['bread', 'cheddar', 'butter', 'pesto', 'tomato'].map((name) => ({ name, use: 'some' as const }));
  const r = { id: 'x', title: 'Grilled cheese', minutes: 10, kind: 'assembly', tags: [], steps: [], ingredients } as unknown as Recipe;
  // Pesto is made with parmesan (packaged allergens).
  expect(allergenIngredients(r, ['dairy'])).toEqual(['cheddar', 'butter', 'pesto']);
  expect(allergenIngredients(r, ['shellfish'])).toEqual([]);
  expect(allergenIngredients(r, [])).toEqual([]);
  // The same test as the filter's.
  for (const a of [['dairy'], ['gluten'], ['shellfish'], ['pine nuts'], ['tomatoes']]) {
    expect(allergenIngredients(r, a).length > 0).toBe(violatesAllergies(r, a));
  }
});
