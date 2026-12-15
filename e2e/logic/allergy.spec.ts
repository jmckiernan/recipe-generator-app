// The allergy filter (src/domain/taste.ts isAllergen / violatesAllergies), without a browser.
// Allergies are a hard filter (README): a food with an allergen must never be suggested,
// under any of its names, and a food that only sounds like one must not be hidden.

import { expect, test } from '@playwright/test';
import { isAllergen, violatesAllergies } from '../../src/domain/taste';
import type { Recipe } from '../../src/domain/types';
import { bug } from '../support/fixtures';
import { random } from './seeded';

type Row = { allergy: string; blocks?: string[]; allows?: string[]; finding?: string };

/** The groups the Setup chips offer and the README promises, with the other names it lists. */
const GROUPS: Row[] = [
  { allergy: 'dairy', blocks: ['milk', 'cheese', 'butter', 'cream', 'yogurt', 'ghee', 'paneer', 'whey', 'parmesan', 'sour cream', 'ice cream', 'cream cheese', 'ricotta', 'buttermilk'], allows: ['butternut squash', 'coconut milk', 'oat milk', 'almond milk', 'peanut butter'] },
  { allergy: 'gluten', blocks: ['bread', 'pasta', 'flour', 'orzo', 'couscous', 'barley', 'beer'], allows: ['rice', 'buckwheat', 'quinoa', 'gluten-free pasta', 'gluten-free bread', 'ginger beer'] },
  { allergy: 'wheat', blocks: ['bread', 'pasta', 'flour', 'orzo', 'couscous', 'gluten-free bread'], allows: ['buckwheat', 'rice', 'corn tortilla'] },
  { allergy: 'shellfish', blocks: ['shrimp', 'prawns', 'crab', 'lobster', 'clams', 'mussels', 'oysters', 'scallops'], allows: ['salmon', 'chicken'] },
  { allergy: 'fish', blocks: ['salmon', 'tuna', 'cod', 'anchovies', 'fish sauce'], allows: ['chicken', 'tofu'] },
  { allergy: 'nuts', blocks: ['almonds', 'walnuts', 'cashews', 'pecans', 'pistachios', 'hazelnuts', 'almond milk', 'pesto'], allows: ['nutmeg', 'butternut squash', 'coconut'] },
  { allergy: 'peanuts', blocks: ['peanuts', 'peanut butter', 'satay sauce'], allows: ['chickpeas', 'butternut squash'] },
  { allergy: 'eggs', blocks: ['egg', 'eggs', 'mayonnaise', 'egg noodles'], allows: ['eggplant'] },
  { allergy: 'soy', blocks: ['tofu', 'soy sauce', 'miso', 'edamame', 'tempeh'], allows: ['chicken'] },
  { allergy: 'sesame', blocks: ['sesame oil', 'tahini', 'hummus', 'sesame seeds'], allows: ['sunflower seeds'] },
];

/** Free-from labels, as the README describes them. */
const LABELS: Row[] = [
  { allergy: 'gluten', allows: ['gluten-free pasta', 'gluten free bread'] },
  { allergy: 'wheat', blocks: ['gluten-free bread'] },
  { allergy: 'dairy', allows: ['vegan cheese', 'vegan butter', 'dairy-free yogurt'] },
  { allergy: 'eggs', allows: ['vegan mayonnaise'] },
];

/**
 * Allergies as people type them in Taste → Allergies & restrictions (not a Setup chip).
 * Each row is what that allergy must cover.
 */
const TYPED: Row[] = [
  // Singular words already work as the literal food.
  { allergy: 'almond', blocks: ['almonds', 'almond milk', 'almond flour', 'almond butter'] },
  { allergy: 'strawberry', blocks: ['strawberries', 'strawberry jam'] },
  { allergy: 'tomato', blocks: ['tomatoes', 'tomato sauce', 'cherry tomatoes'] },
  { allergy: 'kiwi', blocks: ['kiwis', 'kiwi fruit'] },
  { allergy: 'mustard', blocks: ['dijon mustard'] },
  { allergy: 'coconut', blocks: ['coconut milk'] },
  { allergy: 'MILK ', blocks: ['ghee', 'whey'] },
  { allergy: 'cherries', blocks: ['cherry'], allows: ['cherry tomatoes'] },
  // E2E-043: plurals, the way allergies are usually written, miss foods named in the singular.
  { allergy: 'almonds', blocks: ['almond milk', 'almond flour', 'almond butter', 'almond extract'], finding: 'E2E-043' },
  { allergy: 'cashews', blocks: ['cashew butter', 'cashew milk', 'cashew cream'], finding: 'E2E-043' },
  { allergy: 'pecans', blocks: ['pecan pie', 'pecan halves'], finding: 'E2E-043' },
  { allergy: 'clams', blocks: ['clam juice', 'clam chowder'], finding: 'E2E-043' },
  { allergy: 'strawberries', blocks: ['strawberry jam', 'strawberry yogurt'], finding: 'E2E-043' },
  { allergy: 'peaches', blocks: ['peach jam'], finding: 'E2E-043' },
  { allergy: 'chickpeas', blocks: ['chickpea flour'], finding: 'E2E-043' },
  { allergy: 'lentils', blocks: ['lentil soup'], finding: 'E2E-043' },
  { allergy: 'oranges', blocks: ['orange juice', 'orange zest'], finding: 'E2E-043' },
  { allergy: 'tomatoes', blocks: ['tomato sauce', 'tomato paste'], finding: 'E2E-043' },
  { allergy: 'onions', blocks: ['onion powder', 'green onion'], finding: 'E2E-043' },
  // E2E-044: the names on labels and in everyday speech aren't read as their group.
  { allergy: 'milk', blocks: ['cheese', 'butter', 'cream', 'yogurt', 'parmesan', 'sour cream'], allows: ['coconut milk', 'butternut squash'], finding: 'E2E-044' },
  { allergy: 'lactose', blocks: ['milk', 'cheese', 'ice cream'], finding: 'E2E-044' },
  { allergy: 'shrimp', blocks: ['prawns', 'prawn', 'scampi'], finding: 'E2E-044' },
  { allergy: 'prawns', blocks: ['shrimp'], finding: 'E2E-044' },
  { allergy: 'seafood', blocks: ['shrimp', 'crab', 'salmon'], finding: 'E2E-044' },
  { allergy: 'shell fish', blocks: ['shrimp'], finding: 'E2E-044' },
  { allergy: 'crustaceans', blocks: ['shrimp', 'crab', 'lobster'], finding: 'E2E-044' },
  { allergy: 'molluscs', blocks: ['clams', 'oysters', 'squid'], finding: 'E2E-044' },
  { allergy: 'tree nut', blocks: ['almonds', 'walnuts', 'pesto'], finding: 'E2E-044' },
  { allergy: 'tree-nuts', blocks: ['almonds'], finding: 'E2E-044' },
  { allergy: 'nut', blocks: ['almonds', 'cashews'], allows: ['nutmeg'], finding: 'E2E-044' },
  { allergy: 'sesame seeds', blocks: ['hummus', 'tahini', 'sesame oil'], finding: 'E2E-044' },
  { allergy: 'soybeans', blocks: ['tofu', 'soy sauce'], finding: 'E2E-044' },
  { allergy: 'celiac', blocks: ['bread', 'pasta'], finding: 'E2E-044' },
  { allergy: 'wheat flour', blocks: ['bread', 'pasta'], finding: 'E2E-044' },
  { allergy: 'egg whites', blocks: ['egg'], finding: 'E2E-044' },
];

/** Spanish names (the app is in Spanish too, and so are the foods people type). */
const SPANISH: Row[] = [
  { allergy: 'lácteos', blocks: ['queso', 'leche', 'mantequilla', 'crema'] },
  { allergy: 'mariscos', blocks: ['camarones'] },
  { allergy: 'cacahuates', blocks: ['cacahuates'] },
  { allergy: 'gluten', blocks: ['trigo'], finding: 'E2E-044' },
];

function check(rows: Row[], title: string) {
  test.describe(title, () => {
    for (const row of rows) {
      const parts = [row.blocks?.length ? `blocks ${row.blocks.join(', ')}` : '', row.allows?.length ? `allows ${row.allows.join(', ')}` : ''].filter(Boolean);
      test(`"${row.allergy}" ${parts.join('; ')}`, () => {
        if (row.finding) bug(row.finding);
        for (const food of row.blocks ?? []) expect.soft(isAllergen(food, [row.allergy]), `${food} with allergy "${row.allergy}"`).toBe(true);
        for (const food of row.allows ?? []) expect.soft(isAllergen(food, [row.allergy]), `${food} with allergy "${row.allergy}"`).toBe(false);
      });
    }
  });
}

check(GROUPS, 'allergy groups');
check(LABELS, 'free-from labels');
check(TYPED, 'typed allergies');
check(SPANISH, 'Spanish');

const recipe = (title: string, names: string[]): Recipe =>
  ({
    id: title.toLowerCase().replace(/\W+/g, '-'),
    title,
    minutes: 20,
    servings: 2,
    tags: ['dinner'],
    ingredients: names.map((name) => ({ name, amount: '1' })),
    steps: ['Cook it.'],
  }) as unknown as Recipe;

test.describe('recipes', () => {
  test('a recipe breaks an allergy when any one ingredient does', () => {
    const pad = recipe('Pad thai', ['rice noodles', 'egg', 'peanuts', 'lime']);
    expect(violatesAllergies(pad, ['peanuts'])).toBe(true);
    expect(violatesAllergies(pad, ['eggs'])).toBe(true);
    expect(violatesAllergies(pad, ['dairy'])).toBe(false);
    expect(violatesAllergies(pad, [])).toBe(false);
  });

  test('several allergies: any one of them is enough', () => {
    const r = recipe('Cheese toast', ['bread', 'cheddar']);
    expect(violatesAllergies(r, ['shellfish', 'dairy'])).toBe(true);
    expect(violatesAllergies(r, ['shellfish', 'fish'])).toBe(false);
  });

  test('blank or odd allergy entries never crash and never hide everything', () => {
    const r = recipe('Rice bowl', ['rice', 'black beans', 'onion']);
    for (const odd of ['', ' ', '  ', ',', '-', '🥜', '<b>', '"', 'x'.repeat(300)]) {
      expect(() => violatesAllergies(r, [odd])).not.toThrow();
      expect(violatesAllergies(r, [odd]), JSON.stringify(odd)).toBe(false);
    }
  });
});

test.describe('typed allergies match whole foods', () => {
  // E2E-048: a typed allergy is matched as a bare substring, so it hides foods that only
  // contain its letters. ("pea" is a real allergy; peaches and pears aren't peas.)
  const ROWS: [string, string[]][] = [
    ['pea', ['peach', 'pear', 'peanut butter cookies']],
    ['ice', ['rice', 'spice blend']],
    ['gin', ['ginger', 'gingerbread']],
    ['tea', ['steak']],
    ['rum', ['bread crumbs']],
    ['corn', ['peppercorns', 'acorn squash']],
    ['a', ['bread', 'pasta', 'banana']],
  ];
  for (const [allergy, foods] of ROWS) {
    test(`"${allergy}" doesn't hide ${foods.join(', ')}`, () => {
      bug('E2E-048');
      for (const food of foods) expect.soft(isAllergen(food, [allergy]), `${food} with allergy "${allergy}"`).toBe(false);
    });
  }
  test('"pea" still hides peas and split pea soup', () => {
    expect(isAllergen('peas', ['pea'])).toBe(true);
    expect(isAllergen('split pea soup', ['pea'])).toBe(true);
  });
});

test.describe('properties (seeded random)', () => {
  const ALL = GROUPS.flatMap((g) => g.blocks ?? []);

  test('case, spacing and extra words around a food never clear an allergen', () => {
    const rnd = random(20261215);
    const wraps = [(f: string) => f.toUpperCase(), (f: string) => `  ${f}  `, (f: string) => `fresh ${f}`, (f: string) => `${f}, chopped`, (f: string) => `organic ${f}`];
    for (let i = 0; i < 400; i++) {
      const g = GROUPS[Math.floor(rnd() * GROUPS.length)];
      const food = g.blocks![Math.floor(rnd() * g.blocks!.length)];
      const wrapped = wraps[Math.floor(rnd() * wraps.length)](food);
      expect.soft(isAllergen(wrapped, [g.allergy]), `"${wrapped}" with ${g.allergy}`).toBe(true);
    }
  });

  test('adding unrelated allergies never clears one that applies', () => {
    const rnd = random(42);
    const names = GROUPS.map((g) => g.allergy);
    for (let i = 0; i < 300; i++) {
      const g = GROUPS[Math.floor(rnd() * GROUPS.length)];
      const food = g.blocks![Math.floor(rnd() * g.blocks!.length)];
      const others = names.filter(() => rnd() < 0.4);
      expect.soft(isAllergen(food, [...others, g.allergy]), `${food} with ${[...others, g.allergy].join('+')}`).toBe(true);
    }
  });

  test('random text never throws', () => {
    const rnd = random(7);
    const alphabet = 'abcdefghijklmnopqrstuvwxyz ,.-\'"()/½éñ🥜🍤<>';
    for (let i = 0; i < 500; i++) {
      const s = Array.from({ length: Math.floor(rnd() * 30) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join('');
      const a = Array.from({ length: Math.floor(rnd() * 12) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join('');
      expect(() => isAllergen(s, [a, ...ALL.slice(0, 3)])).not.toThrow();
    }
  });
});
