// A fixed, realistic scenario for timing and for the golden test of suggest() and planWeek():
// a 30-item fridge, a profile with allergies, staples, likes and dislikes, a few ratings
// and someone at the table who prefers mild food.

import { addDays, categorize } from '../../src/domain/shelfLife';
import { DEFAULT_STAPLES } from '../../src/data/recipes';
import type { InventoryItem, Profile, Rating } from '../../src/domain/types';

export const START = new Date('2026-12-10T18:00:00');

const FRIDGE: [string, number, Partial<InventoryItem>?][] = [
  ['chicken breast', 1, { count: 2 }],
  ['ground beef', 3],
  ['salmon', 2],
  ['shrimp', 4, { location: 'freezer' }],
  ['bacon', 6, { qtyLevel: 'half' }],
  ['sausage', 5],
  ['egg', 20, { count: 12 }],
  ['cheddar cheese', 20],
  ['parmesan', 40, { qtyLevel: 'little' }],
  ['milk', 4],
  ['greek yogurt', 6],
  ['butter', 30],
  ['heavy cream', 5],
  ['spinach', 2, { useSoon: true }],
  ['broccoli', 4],
  ['bell pepper', 6, { count: 3 }],
  ['red onion', 20, { count: 3 }],
  ['potatoes', 20, { count: 4 }],
  ['sweet potato', 15],
  ['carrots', 14],
  ['tomatoes', 5, { count: 4 }],
  ['cucumber', 5],
  ['zucchini', 3],
  ['mushrooms', 2],
  ['avocado', 1],
  ['lemon', 10],
  ['cilantro', 3],
  ['rice', 300],
  ['penne pasta', 300],
  ['flour tortillas', 9],
  ['black beans', 400],
  ['coconut milk', 300],
  ['chickpeas', 400],
  ['leftover chili', 2, { category: 'leftovers' }],
];

export function fridge(): InventoryItem[] {
  let id = 1;
  return FRIDGE.map(([name, daysLeft, extra]) => ({
    id: id++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-08',
    expiresAt: addDays('2026-12-10', daysLeft),
    expiryEstimated: true,
    ...extra,
  }));
}

export const profile: Profile = {
  likes: ['garlic', 'mexican', 'chicken', 'lemon'],
  dislikes: ['olives', 'mushroom'],
  allergies: ['peanut', 'shellfish'],
  staples: DEFAULT_STAPLES,
  favoriteRestaurants: ['chipotle'],
  favoriteSites: [],
  favoriteCreators: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
  cookingForPrefs: { dislikes: [{ who: 'Sam', food: 'onion' }], mild: ['Mia'] },
};

export const ratings: Rating[] = [
  { recipeId: 'x1', stars: 5, tags: ['italian', 'pasta'], ingredients: ['penne', 'parmesan', 'garlic'] },
  { recipeId: 'x2', stars: 2, tags: ['seafood'], ingredients: ['salmon', 'dill'] },
  { recipeId: 'x3', stars: 4, tags: ['mexican', 'tacos'], ingredients: ['tortilla', 'ground beef'] },
  { recipeId: 'x4', stars: 1, tags: ['spicy'], ingredients: ['jalapeno'] },
];
