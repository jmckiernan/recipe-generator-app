// What counts as having a recipe's ingredient. Two ways to get it wrong: saying you
// need something you have (it goes on the shopping list again), and saying you have
// something you don't (you find out halfway through the recipe). Each table is
// [what you have, what the recipe asks for, does it count].

import { ingredientMatches, ingredientMentions, isFormOf, matchName, SAID_AFTER, staplesCover } from '../src/domain/normalize';
import { itemMatches } from '../src/domain/inventory';
import { isAllergen, recipeHasFood } from '../src/domain/taste';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import type { Location, Recipe } from '../src/domain/types';

type Pair = [string, string, boolean];

const check = (rows: Pair[]) =>
  test.each(rows)('have %s, recipe asks for %s → %s', (have, want, ok) => {
    expect(ingredientMatches(have, want)).toBe(ok);
  });

describe('the same food written another way', () => {
  check([
    // Plain whole milk yogurt is the plain yogurt a tikka masala marinade asks for.
    ['plain whole milk yogurt', 'plain yogurt', true],
    ['plain whole milk yogurt', 'plain whole-milk yogurt', true],
    ['plain whole milk yogurt', 'whole-milk plain yogurt', true],
    ['whole milk yogurt', 'plain yogurt', true],
    ['semi-sweet chocolate chip', 'semisweet chocolate chips', true],
    ['full fat sour cream', 'full-fat sour cream', true],
    ['whole old fashioned rolled oats', 'old-fashioned rolled oats', true],
    ['garbanzo bean', 'canned chickpeas', true],
    ['shelled edamame', 'frozen shelled edamame', true],
    ['garlic chili sauce', 'chili garlic sauce', true],
    ['everything but bagel seasoning', 'everything bagel seasoning', true],
    ['mexican style cheese blend', 'shredded mexican cheese blend', true],
    ['sweet hawaiian roll', 'hawaiian sweet rolls', true],
    ['hamburger bun', 'burger buns', true],
    ['sunbutter', 'sunflower seed butter', true],
    ['ground mustard', 'dry mustard', true],
    ['tomatoes on the vine', 'tomatoes', true],
    ['bacon', 'thick cut bacon', true],
    ['jalapeno', 'jalapeno peppers', true],
    ['basil', 'basil leaves', true],
    ['lemon', 'lemon juice', true],
    ['lemon juice', 'lemon', false],
  ]);
});

describe('prep, size and packing words leave it the same food', () => {
  check([
    ['broccoli florets', 'frozen broccoli florets', true],
    ['pinto beans', 'canned pinto beans', true],
    ['cocoa powder', 'unsweetened cocoa powder', true],
    ['peeled garlic clove', 'minced garlic', true],
    ['trimmed and cleaned green bean', 'trimmed green beans', true],
    ['raw red shrimp', 'peeled shrimp', true],
    ['walnut', 'walnut halves', true],
    ['pecans', 'toasted pecans', true],
    ['roasted salted peanuts', 'peanuts', true],
    ['pickle', 'dill pickle slices', true],
    ['pickle', 'dill pickle chips', true],
    ['dill pickle spears', 'pickles', true],
    ['lean ground beef', 'ground beef', true],
    ['ground beef', 'lean ground beef', true],
    ['thick-cut bacon', 'bacon', true],
    ['eggs', 'pasteurized eggs', true],
    ['large eggs', 'egg whites', true],
    ['eggs', 'liquid egg whites', true],
    ['apple', 'firm apples', true],
    ['almond flour', 'blanched almond flour', true],
    ['mushrooms', 'pre-sliced cremini mushrooms', true],
  ]);
});

describe('a plain food covers its everyday kinds', () => {
  check([
    ['basmati rice', 'long-grain white rice', true],
    ['basmati rice', 'rice', true],
    ['rice', 'jasmine rice', true],
    ['basmati rice', 'microwave rice', true],
    ['sweet corn', 'frozen corn', true],
    ['sweet corn', 'frozen corn kernels', true],
    ['sharp cheddar', 'cheese', true],
    ['smoked gouda', 'cheese', true],
    ['spaghetti', 'pasta', true],
    ['yellow mustard', 'mustard', true],
    ['mustard', 'yellow mustard', true],
    ['paprika', 'sweet paprika', true],
    ['heavy cream', 'cream', true],
    ['red wine', 'dry red wine', true],
    ['canola oil', 'vegetable oil', true],
    ['russet potato', 'yukon gold potatoes', true],
    ['grape tomatoes', 'cherry tomatoes', true],
    ['cannellini beans', 'white beans', true],
    ['almond milk', 'unsweetened almond milk', true],
    ['2% milk', 'whole milk', true],
    ['fresh mozzarella', 'mozzarella', true],
    ['tri-color bell pepper', 'green bell pepper', true],
    ['bell pepper', 'red bell pepper', true],
    ['onion', 'yellow onion', true],
    ['sweet onion', 'onion', true],
    ['red onion', 'onion', true],
    ['firm tofu', 'extra-firm tofu', true],
    ['crushed tomatoes', 'diced tomatoes', true],
    ['mexican style cheese blend', 'shredded cheese', true],
    ['whole wheat english muffin', 'english muffin', true],
    ['total greek yogurt', 'greek yogurt', true],
    ['total greek yogurt', 'plain yogurt', true],
    ['vegetable fried rice', 'fried rice', true],
    ['sun-dried tomato pesto', 'pesto', true],
    ['roasted garlic marinara sauce', 'marinara sauce', true],
    ['buffalo sauce with avocado oil', 'buffalo sauce', true],
    ['chicken sausage with spinach and feta', 'chicken sausage', true],
  ]);
});

describe('another kind is another food', () => {
  check([
    ['plain whole milk yogurt', 'greek yogurt', false],
    ['skyr', 'greek yogurt', false],
    ['basmati rice', 'jasmine rice', false],
    ['basmati rice', 'brown rice', false],
    ['basmati rice', 'instant rice', false],
    ['basmati rice', 'beaten rice', false],
    ['rice', 'yellow rice', false],
    ['rice', 'wild rice', false],
    ['wild rice', 'rice', false],
    ['garbanzo bean', 'white beans', false],
    ['whole old fashioned rolled oats', 'quick oats', false],
    ['yellow mustard', 'dijon mustard', false],
    ['yellow mustard', 'dry mustard', false],
    ['yellow mustard', 'whole-grain mustard', false],
    ['paprika', 'smoked paprika', false],
    ['paprika', 'hot paprika', false],
    ['smoked paprika', 'paprika', false],
    ['chili powder', 'kashmiri chili powder', false],
    ['chili powder', 'red chili powder', false],
    ['breadcrumbs', 'panko breadcrumbs', false],
    ['breadcrumbs', 'italian breadcrumbs', false],
    ['cheese', 'goat cheese', false],
    ['babybel cheese', 'queso fresco', false],
    ['shredded mozzarella', 'fresh mozzarella', false],
    ['silken tofu', 'firm tofu', false],
    ['white wine', 'dry red wine', false],
    ['red wine vinegar', 'white wine vinegar', false],
    ['olive oil', 'vegetable oil', false],
    ['cherry tomato', 'roma tomatoes', false],
    ['onion', 'green onion', false],
    ['whipped cream', 'cream', false],
    ['whipped cream', 'crema', false],
    ['pea', 'dried black-eyed peas', false],
    ['pea', 'yellow split peas', false],
    ['pea', 'snow peas', false],
    ['pea', 'sugar snap peas', false],
    ['egg', 'garden egg', false],
    ['peeled garlic clove', 'whole cloves', false],
    ['banana', 'green bananas', false],
    ['honey', 'manuka honey', false],
    ['pumpkin', 'sugar pumpkin', false],
    ['nutmeg', 'calabash nutmeg', false],
    ['whole wheat flour', 'flour', false],
    ['flour', 'whole wheat flour', false],
    ['ground beef', 'beef', false],
    ['chickpea spaghetti', 'pasta', false],
    ['chickpea pasta', 'pasta', false],
    ['brown rice pasta', 'pasta', false],
    ['spaghetti', 'chickpea spaghetti', false],
    ['spaghetti', 'protein spaghetti', false],
    ['spaghetti squash', 'spaghetti', false],
    ['basil pesto sauce', 'pesto', false],
    ['rotel', 'green chiles', false],
    ['san marzano tomato', 'canned diced tomatoes with green chiles', false],
    ['rotel', 'diced tomatoes with green chiles', true],
  ]);
});

describe('a product made from the food is not the food', () => {
  check([
    ['fried shallot', 'shallot', false],
    ['candied walnuts', 'walnut', false],
    ['walnut', 'candied walnuts', false],
    ['smoked salmon', 'salmon', false],
    ['coconut shrimp', 'shrimp', false],
    ['coconut sugar', 'sugar', false],
    ['pickled jalapeno', 'jalapeno', false],
    ['teriyaki baked tofu', 'tofu', false],
    ['sun-dried tomatoes', 'tomato', false],
    ['roma tomato', 'sun-dried tomatoes', false],
    ['peanut butter', 'powdered peanut butter', false],
    ['powdered peanut butter', 'peanut butter', false],
    ['cherry', 'maraschino cherries', false],
    ['pickle', 'branston pickle', false],
    ['buffalo sauce with avocado oil', 'avocado oil', false],
  ]);
});

describe('flavored is not plain', () => {
  check([
    ['strawberry banana yogurt', 'plain yogurt', false],
    ['strawberry banana yogurt', 'yogurt', false],
    ['strawberry greek yogurt', 'greek yogurt', false],
    ['greek yogurt with honey', 'greek yogurt', false],
    ['vanilla almond milk', 'unsweetened almond milk', false],
    ['chocolate milk', 'milk', false],
    ['spanish-style rice', 'rice', false],
  ]);
});

describe('cooked, raw and cuts of meat', () => {
  check([
    // A recipe asking for it cooked takes it raw or cooked; a cooked one isn't raw meat to cook.
    ['basmati rice', 'cooked rice', true],
    ['chicken breast', 'cooked chicken', true],
    ['rotisserie chicken', 'cooked chicken', true],
    ['rotisserie chicken', 'chicken breast', false],
    ['chicken breast', 'rotisserie chicken', false],
    ['eggs', 'hard-boiled eggs', true],
    ['hard-boiled eggs', 'eggs', false],
    ['shrimp cooked', 'cooked shrimp', true],
    // A recipe naming the meat bare ("turkey" in a sandwich) takes it cooked or raw.
    ['rotisserie chicken', 'chicken', true],
    ['shrimp cooked', 'shrimp', true],
    ['roasted turkey breast', 'turkey', true],
    ['fully cooked bacon', 'bacon', true],
    ['roasted turkey breast', 'deli turkey', true],
    ['roasted turkey breast', 'turkey breast', false],
    ['deli turkey', 'turkey breast', false],
    ['deli ham', 'ham', true],
    ['ham', 'deli ham', true],
    // A cut is that cut.
    ['boneless skinless chicken thigh', 'chicken thighs', true],
    ['boneless skinless chicken thigh', 'chicken', true],
    ['boneless skinless chicken thigh', 'bone-in chicken thighs', false],
    ['chicken thigh', 'whole chicken', false],
    ['chicken', 'whole chicken', true],
  ]);
});

describe('canned, frozen and fresh', () => {
  check([
    ['chunk light tuna', 'canned tuna', true],
    ['chunk light tuna', 'canned tuna in olive oil', true],
    ['san marzano tomato', 'canned whole peeled tomatoes', true],
    ['pumpkin', 'canned pumpkin puree', true],
  ]);
});

describe('fresh herbs and spices, dried and ground', () => {
  check([
    ['oregano', 'dried oregano', true],
    ['dried oregano', 'oregano', true],
    ['dried oregano', 'fresh oregano', false],
    ['ground ginger', 'fresh ginger', false],
    ['ground cumin', 'cumin', true],
    ['cumin', 'ground cumin', true],
    ['cinnamon stick', 'ground cinnamon', false],
    // Parsley flakes are dried parsley, not the fresh bunch a plain "parsley" means.
    ['parsley flakes', 'dried parsley', true],
    ['parsley flakes', 'parsley', false],
    ['parsley flakes', 'fresh parsley', false],
    ['parsley flakes', 'flat-leaf parsley', false],
  ]);
});

describe('where it is kept says what it is', () => {
  test.each<[string, Location | undefined, string, boolean]>([
    // A jar in the pantry is dried; a bunch in the fridge is fresh.
    ['oregano', 'pantry', 'fresh oregano', false],
    ['oregano', 'pantry', 'dried oregano', true],
    ['basil', 'fridge', 'dried basil', false],
    ['basil', 'pantry', 'dried basil', true],
    ['basil', 'fridge', 'fresh basil', true],
    ['parsley', 'fridge', 'fresh parsley', true],
    ['parsley flake', 'pantry', 'parsley', false],
    ['parsley flake', 'pantry', 'dried parsley', true],
    ['turmeric', 'pantry', 'ground turmeric', true],
    ['ground ginger', 'pantry', 'fresh ginger', false],
    ['ground ginger', 'pantry', 'ginger', false],
    // Ginger in the pantry may be the jar or a root on the counter; in the fridge it's a root.
    ['ginger', 'pantry', 'ground ginger', true],
    ['ginger', 'pantry', 'fresh ginger', true],
    ['ginger', 'fridge', 'ground ginger', false],
    // Cranberries in the pantry are dried ones; in the fridge, fresh.
    ['cranberries', 'pantry', 'dried cranberries', true],
    ['cranberries', 'pantry', 'fresh cranberries', false],
    ['cranberries', 'fridge', 'dried cranberries', false],
    ['cranberries', 'fridge', 'fresh cranberries', true],
    ['apples', 'pantry', 'dried apples', false],
    // Canned tomatoes are crushed or diced ones, not the fresh tomatoes a plain "tomatoes" means.
    ['san marzano tomato', 'pantry', 'crushed tomatoes', true],
    ['san marzano tomato', 'pantry', 'tomatoes', false],
    ['san marzano tomato', 'pantry', 'roma tomatoes', false],
    ['roma tomato', 'fridge', 'canned diced tomatoes', false],
    // Frozen corn does for canned; fresh corn on the cob doesn't.
    ['sweet corn', 'freezer', 'canned corn', true],
    ['corn', 'fridge', 'canned corn', false],
    ['lemons', undefined, 'fresh lemon juice', true],
    ['ground mustard', 'pantry', 'dry mustard', true],
    ['bread', 'pantry', 'day-old french bread', true],
    ['bread', 'pantry', 'sourdough bread', false],
    ['bread', 'pantry', 'garlic bread', false],
    ['tortilla', 'fridge', 'flour tortilla', true],
    ['tortilla', 'fridge', 'corn tortilla', false],
    ['fully cooked bacon', 'fridge', 'thick-cut bacon', false],
    ['bacon bits', 'pantry', 'bacon', false],
  ])('have %s in the %s, recipe asks for %s → %s', (name, location, want, ok) => {
    expect(itemMatches({ name, location }, want)).toBe(ok);
  });
});

describe('the default staples', () => {
  test.each<[string, boolean]>([
    ['white vinegar', true],
    ['distilled white vinegar', true],
    ['crushed red pepper', true],
    ['crushed red pepper flakes', true],
    ['freshly ground black pepper', true],
    ['extra virgin olive oil', true],
    ['all purpose flour', true],
    // Not the black pepper and all-purpose flour everyone has.
    ['white pepper', false],
    ['ground white pepper', false],
    ['ground red pepper', false],
    ['red pepper', false],
    ['whole wheat flour', false],
  ])('%s → %s', (name, ok) => {
    expect(staplesCover(DEFAULT_STAPLES, name)).toBe(ok);
  });
});

describe('names made only of words said after a food', () => {
  // These words move to the front ("shrimp, cooked" → "cooked shrimp"). A name that is
  // nothing but them ("canned sliced", left when an allergy rule takes "water chestnut"
  // out of "canned sliced water chestnut") once rotated them forever and froze the app.
  // Run in a vm with a timeout so a loop fails the test rather than hanging the run.
  const finishes = (fn: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const vm = require('node:vm') as typeof import('node:vm');
    vm.runInNewContext('fn()', { fn }, { timeout: 5000 });
  };

  test.each(['canned sliced', 'sliced canned', 'drained canned', 'chopped cooked', 'cooked', 'canned'])('%s', (name) => {
    finishes(() => {
      matchName(name);
      ingredientMatches(name, 'chestnut');
      ingredientMatches('chestnut', name);
      ingredientMatches(name, name);
    });
    expect(ingredientMatches(name, 'chestnut')).toBe(false);
  });

  test('a food is still read with them in front', () => {
    expect(matchName('canned sliced water chestnut')).toBe(matchName('water chestnuts, canned, sliced'));
    expect(matchName('shrimp cooked')).toBe(matchName('cooked shrimp'));
  });

  test('canned sliced water chestnuts are not a nut', () => {
    finishes(() => {
      isAllergen('canned sliced water chestnut', ['nuts']);
      isAllergen('canned sliced water chestnut', ['tree nuts']);
    });
    expect(isAllergen('canned sliced water chestnut', ['nuts'])).toBe(false);
  });

  test('every word alone and every pair of them finishes', () => {
    const words = [...SAID_AFTER];
    finishes(() => {
      for (const a of words) {
        matchName(a);
        ingredientMatches(a, 'onion');
        ingredientMatches('onion', a);
        for (const b of words) {
          const name = `${a} ${b}`;
          matchName(name);
          ingredientMatches(name, a);
          ingredientMatches(a, name);
          ingredientMatches(name, 'onion');
          ingredientMatches(`onion ${name}`, 'onion');
        }
      }
    });
  });
});

describe('allergies and dislikes count the food however it was made', () => {
  // The fridge says precooked octopus won't stand in for raw, but it's still shellfish
  // to someone allergic, and powdered peanut butter is still peanut butter to someone
  // who dislikes it. ("octopu" is how the recipe bank spells it.)
  test.each(['precooked octopu', 'cooked octopu', 'smoked octopu', 'octopu', 'precooked octopus', 'grilled octopus'])(
    '%s is shellfish',
    (name) => {
      for (const allergy of ['shellfish', 'seafood', 'crustacean', 'mollusk', 'shell fish', 'mariscos']) {
        expect([allergy, isAllergen(name, [allergy])]).toEqual([allergy, true]);
      }
    },
  );

  test.each(['powdered peanut butter', 'pb2 powdered peanut butter'])('a recipe with %s has peanut butter', (name) => {
    const recipe = { tags: [], ingredients: [{ name, use: 'some' }] } as unknown as Recipe;
    expect(recipeHasFood(recipe, 'peanut butter')).toBe(true);
    expect(ingredientMentions(name, 'peanut butter')).toBe(true);
  });

  test('what it is still counts', () => {
    expect(isFormOf('precooked octopus', 'octopus')).toBe(true);
    expect(isFormOf('smoked salmon', 'salmon')).toBe(true);
    expect(isFormOf('powdered peanut butter', 'peanut butter')).toBe(true);
    expect(isFormOf('peanut butter', 'butter')).toBe(false);
    expect(isFormOf('chickpea pasta', 'chickpea')).toBe(false);
    expect(ingredientMentions('powdered peanut butter', 'butter')).toBe(false);
    // The fridge is unchanged: precooked octopus doesn't cover a recipe's raw octopus.
    expect(ingredientMatches('smoked salmon', 'salmon')).toBe(false);
  });
});
