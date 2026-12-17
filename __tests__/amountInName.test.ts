// An amount written into an ingredient's name ("pinch paprika", "2 cloves garlic",
// "salt, to taste") is still that food: you have it if you have the food, and the
// shopping list gets the food, not "pinch paprika".

import { ingredientMatches, splitAmount, staplesCover } from '../src/domain/normalize';
import { findItemFor } from '../src/domain/inventory';
import { checkRecipe } from '../src/domain/recipeCheck';
import { listName } from '../src/domain/storeMeals';
import { categorize } from '../src/domain/shelfLife';
import type { InventoryItem } from '../src/domain/types';

describe('splitAmount', () => {
  test.each([
    ['pinch paprika', 'paprika', 'pinch'],
    ['a pinch of paprika', 'paprika', 'a pinch'],
    ['Pinch of salt', 'salt', 'Pinch'],
    ['dash cumin', 'cumin', 'dash'],
    ['splash of milk', 'milk', 'splash'],
    ['handful spinach', 'spinach', 'handful'],
    ['a handful of fresh basil', 'fresh basil', 'a handful'],
    ['sprinkle cinnamon', 'cinnamon', 'sprinkle'],
    ['drizzle olive oil', 'olive oil', 'drizzle'],
    ['1 tsp paprika', 'paprika', '1 tsp'],
    ['tsp paprika', 'paprika', 'tsp'],
    ['1 1/2 cups flour', 'flour', '1 1/2 cups'],
    ['½ cup milk', 'milk', '½ cup'],
    ['2-3 tbsp butter', 'butter', '2-3 tbsp'],
    ['2 cloves garlic', 'garlic', '2 cloves'],
    ['1 (14 oz) can diced tomatoes', 'diced tomatoes', '1 (14 oz) can'],
    ['1 lb ground beef', 'ground beef', '1 lb'],
    ['200g rice', 'rice', '200g'],
    ['a few sprigs thyme', 'thyme', 'a few sprigs'],
    ['pizca de pimentón', 'pimentón', 'pizca'],
    ['paprika, to taste', 'paprika', ''],
    ['salt (optional)', 'salt', ''],
    ['cilantro for garnish', 'cilantro', ''],
    ['black pepper, plus more to taste', 'black pepper', ''],
    ['2 pounds chicken thighs', 'chicken thighs', '2 pounds'],
    ['1/2 pound ground pork', 'ground pork', '1/2 pound'],
    ['200 grams flour', 'flour', '200 grams'],
    ['1 gram saffron', 'saffron', '1 gram'],
  ])('%s → %s', (written, name, amount) => {
    expect(splitAmount(written)).toEqual({ name, amount });
  });

  test.each([
    // Foods whose names start like an amount stay whole.
    'cloves',
    'ground cloves',
    'cup noodles',
    'dash seasoning',
    'pound cake',
    'gram flour',
    'a pound cake',
    'a green pepper',
    'half and half',
    'canned tuna',
    'paprika',
    // Only an amount: nothing to take it from.
    'a pinch',
    'to taste',
  ])('%s stays as written', (written) => {
    expect(splitAmount(written).name).toBe(written);
  });
});

describe('a food you have counts however the recipe writes the amount', () => {
  test.each([
    ['paprika', 'pinch paprika'],
    ['paprika', 'a pinch of paprika'],
    ['paprika', '1 tsp paprika'],
    ['paprika', 'paprika, to taste'],
    ['cumin', 'dash cumin'],
    ['milk', 'splash milk'],
    ['spinach', 'handful of spinach'],
    ['garlic', '2 cloves garlic'],
    ['canned tomatoes', '1 (14 oz) can diced tomatoes'],
    ['ground beef', '1 lb ground beef'],
    ['pimentón', 'pizca de pimentón'],
  ])('have %s, recipe asks for %s', (have, want) => {
    expect(ingredientMatches(have, want)).toBe(true);
  });

  test('an amount never turns one food into another', () => {
    // Smoked paprika is its own spice, with or without the pinch.
    expect(ingredientMatches('paprika', 'pinch smoked paprika')).toBe(false);
    expect(ingredientMatches('ground beef', '1 lb ground turkey')).toBe(false);
  });

  test('staples count too', () => {
    expect(staplesCover(['salt'], 'pinch salt')).toBe(true);
    expect(staplesCover(['salt', 'black pepper'], 'salt and pepper, to taste')).toBe(true);
  });

  test('My Food finds the item', () => {
    const paprika: InventoryItem = {
      id: 1,
      name: 'Paprika',
      category: categorize('paprika'),
      location: 'pantry',
      count: 1,
      qtyLevel: 'full',
      purchasedAt: '2026-12-01',
      expiresAt: '2027-12-01',
      expiryEstimated: true,
    };
    expect(findItemFor([paprika], 'pinch paprika', new Date('2026-12-17T12:00:00'))).toBe(paprika);
  });
});

describe('recipes that come in with the amount in the name', () => {
  test('the amount moves out of the name', () => {
    const r = checkRecipe({
      id: 'x',
      title: 'Roast potatoes',
      minutes: 30,
      ingredients: [
        { name: 'pinch paprika', use: 'some' },
        { name: '2 cloves garlic', use: 'some', amount: '2 cloves' },
        { name: 'potato', use: 'all', amount: '1 lb' },
      ],
      steps: [],
    });
    expect(r?.ingredients).toEqual([
      { name: 'paprika', use: 'some', amount: 'pinch' },
      { name: 'garlic', use: 'some', amount: '2 cloves' },
      { name: 'potato', use: 'all', amount: '1 lb' },
    ]);
  });

  test('the shopping list gets the food', () => {
    expect(listName({ name: 'pinch paprika', use: 'some' })).toBe('paprika');
    expect(listName({ name: 'paprika', use: 'some', product: 'McCormick Paprika' })).toBe('mccormick paprika');
  });
});
