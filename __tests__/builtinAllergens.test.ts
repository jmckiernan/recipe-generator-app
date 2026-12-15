// The allergy filter reads a recipe's ingredients, not its steps. So whatever
// allergen a recipe's steps call for must be in its ingredients too, staples like
// butter and soy sauce included, or a recipe that uses it would pass the filter.

import { BUILTIN_RECIPES } from '../src/data/recipes';
import { BUILTIN_DRINKS } from '../src/data/drinks';
import { COCKTAILS } from '../src/data/cocktails';
import { STORE_MEALS } from '../src/data/storeMeals';
import { violatesAllergies } from '../src/domain/taste';

/** Words in a step that mean the recipe contains an allergen. */
const STEP_ALLERGENS: { words: RegExp; allergies: string[] }[] = [
  { words: /\bsoy sauce\b/i, allergies: ['soy', 'gluten'] },
  { words: /(?<!peanut |almond |nut |apple |cocoa |cashew |seed )\bbutter\b(?!nut|milk)/i, allergies: ['dairy'] },
  { words: /(?<!almond |rice |corn |coconut |oat |chickpea |gluten-free )\bflour\b/i, allergies: ['gluten'] },
  { words: /(?<!coconut |almond |oat |soy |rice |cashew )\bmilk\b/i, allergies: ['dairy'] },
  { words: /\b(cheese|parmesan|cheddar|mozzarella|feta)\b/i, allergies: ['dairy'] },
  { words: /\beggs?\b/i, allergies: ['egg'] },
  { words: /\bmayo(nnaise)?\b/i, allergies: ['egg'] },
  { words: /\bfish sauce\b/i, allergies: ['fish'] },
  { words: /\boyster sauce\b/i, allergies: ['shellfish'] },
  { words: /\b(sesame|tahini)\b/i, allergies: ['sesame'] },
  { words: /\bpeanuts?\b/i, allergies: ['peanut'] },
];

test("every allergen a built-in recipe's steps use is in its ingredients", () => {
  const missing: string[] = [];
  for (const recipe of [...BUILTIN_RECIPES, ...STORE_MEALS, ...BUILTIN_DRINKS, ...COCKTAILS]) {
    for (const { words, allergies } of STEP_ALLERGENS) {
      const step = recipe.steps.find((s) => words.test(s));
      if (!step) continue;
      for (const allergy of allergies) {
        if (!violatesAllergies(recipe, [allergy])) missing.push(`${recipe.id}: "${step}" needs a ${allergy} ingredient`);
      }
    }
  }
  expect(missing).toEqual([]);
});
