// Allergies are a hard filter: a recipe with an allergen never shows. The check has to
// catch an allergen under its other names (ghee, orzo, prawns, miso, hummus) without
// hiding food that only sounds like one (butternut squash, coconut milk, eggplant).

import type { Recipe } from '../src/domain/types';
import { isAllergen, violatesAllergies } from '../src/domain/taste';
import { makeVariant } from '../src/domain/variants';

/** The foods in the list that don't count for the allergy. */
const missed = (allergy: string, foods: string[]) => foods.filter((f) => !isAllergen(f, [allergy]));
/** The foods in the list that count for the allergy. */
const flagged = (allergy: string, foods: string[]) => foods.filter((f) => isAllergen(f, [allergy]));

describe('allergens under other names', () => {
  test('fish and shrimp pastes from Southeast Asia', () => {
    expect(missed('fish', ['prahok', 'padaek', 'ngapi', 'bagoong', 'saltfish', 'stockfish', 'bacalao', 'sprat', 'swedish ansjovis'])).toEqual([]);
    expect(missed('shellfish', ['belacan', 'terasi', 'bagoong alamang'])).toEqual([]);
  });

  test('dairy', () => {
    expect(
      missed('dairy', [
        'butter', 'buttermilk', 'whole milk', 'heavy cream', 'sour cream', 'cream cheese', 'greek yogurt', 'cheddar cheese', 'parmesan',
        'ghee', 'whey protein powder', 'half-and-half', 'ricotta', 'mascarpone', 'paneer', 'halloumi', 'mexican crema', 'queso fresco',
        'pecorino romano', 'monterey jack', 'alfredo sauce', 'ranch dressing', 'pesto', 'brioche buns', 'chocolate chips',
        'white chocolate', 'milk chocolate', 'nutella', 'custard', 'kefir', 'protein powder', 'vanilla protein powder',
      ]),
    ).toEqual([]);
  });

  test('gluten and wheat', () => {
    const foods = [
      'bread', 'flour', 'spaghetti', 'soy sauce', 'tortillas', 'cheese ravioli', 'tortellini', 'egg roll wrappers', 'dumpling wrappers',
      'pierogi', 'pancake mix', 'saltine crackers', 'puff pastry', 'pie crust', 'elbow macaroni', 'orzo', 'semolina', 'farro', 'pearl barley',
      'malt vinegar', 'beer', 'cream of mushroom soup', 'teriyaki sauce', 'hoisin sauce', 'oyster sauce', 'imitation crab', 'couscous',
      'panko', 'udon noodles', 'soba noodles', 'gravy mix', 'stuffing mix', 'graham crackers', 'hoagie rolls', 'buckwheat pancakes',
    ];
    expect(missed('gluten', foods)).toEqual([]);
    expect(missed('wheat', foods)).toEqual([]);
  });

  test('egg', () => {
    expect(
      missed('egg', ['eggs', 'egg noodles', 'mayonnaise', 'aioli', 'meringue', 'hollandaise', 'brioche', 'lo mein noodles', 'quiche', 'caesar dressing']),
    ).toEqual([]);
  });

  test('tree nuts and peanuts', () => {
    const treeNuts = ['almonds', 'pine nuts', 'macadamia nuts', 'mixed nuts', 'chestnuts', 'almond flour', 'almond milk', 'marzipan', 'praline', 'pesto'];
    expect(missed('tree nuts', treeNuts)).toEqual([]);
    expect(missed('nuts', [...treeNuts, 'peanuts', 'peanut butter', 'satay sauce'])).toEqual([]);
    expect(missed('peanut', ['peanuts', 'peanut butter', 'peanut oil', 'satay sauce'])).toEqual([]);
  });

  test('fish and shellfish', () => {
    expect(
      missed('fish', [
        'salmon', 'tuna', 'anchovies', 'anchovy paste', 'fish sauce', 'worcestershire sauce', 'caesar dressing', 'bonito flakes',
        'dashi powder', 'sardines', 'trout', 'haddock', 'mahi-mahi', 'furikake', 'imitation crab', 'smoked salmon',
      ]),
    ).toEqual([]);
    expect(
      missed('shellfish', ['shrimp', 'prawns', 'squid', 'calamari', 'crayfish', 'crawfish', 'scallops', 'clams', 'mussels', 'octopus', 'lobster tail', 'crab meat', 'langostino']),
    ).toEqual([]);
  });

  test('soy and sesame', () => {
    expect(
      missed('soy', ['tofu', 'edamame', 'soy sauce', 'soy milk', 'miso', 'white miso paste', 'tempeh', 'tamari', 'teriyaki sauce', 'hoisin sauce', 'gochujang']),
    ).toEqual([]);
    expect(
      missed('sesame', ['sesame oil', 'tahini', 'hummus', 'everything bagel seasoning', 'furikake', "za'atar", 'halva', 'baba ganoush']),
    ).toEqual([]);
  });
});

describe('food that only sounds like an allergen', () => {
  test('is not dairy', () => {
    expect(
      flagged('dairy', [
        'butternut squash', 'coconut milk', 'canned light coconut milk', 'coconut cream', 'cream of coconut', 'almond milk', 'oat milk',
        'soy milk', 'cashew cream', 'almond milk yogurt', 'coconut yogurt', 'peanut butter', 'creamy peanut butter', 'almond butter',
        'cashew butter', 'sunflower seed butter', 'cocoa butter', 'apple butter', 'cream of tartar', 'butter beans', 'butter lettuce',
        'butterflied chicken', 'romano beans', 'buttercup squash', 'cheesecloth', 'pea protein powder', 'chocolate plant-based protein powder',
      ]),
    ).toEqual([]);
  });

  test('is not gluten', () => {
    const foods = [
      'buckwheat', 'buckwheat flour', 'almond flour', 'rice flour', 'chickpea flour', 'corn tortillas', 'rice noodles', 'rice vermicelli',
      'glass noodles', 'zucchini noodles', 'chickpea pasta', 'spaghetti squash', 'pasta sauce', 'everything bagel seasoning', 'ginger beer',
      'root beer', 'rice cakes', 'breadfruit', 'bunch of cilantro', 'bunching onions', 'pitaya', 'pitahaya', 'maltodextrin',
      'whole fryer chicken', 'papitas',
    ];
    expect(flagged('gluten', foods)).toEqual([]);
    expect(flagged('wheat', foods)).toEqual([]);
  });

  test('is not egg, nuts, fish, shellfish or soy', () => {
    expect(flagged('egg', ['eggplant', 'chinese eggplant', 'eggplants', 'veggie broth', 'frozen mixed veggies', 'parmigiano-reggiano'])).toEqual([]);
    expect(flagged('tree nuts', ['peanuts', 'doughnuts', 'coconut', 'coconut milk', 'water chestnuts', 'nutmeg'])).toEqual([]);
    expect(flagged('fish', ['crayfish', 'cuttlefish', 'shrimp', 'crab', 'posole', 'aceitunas'])).toEqual([]);
    expect(flagged('shellfish', ['oyster crackers', 'oyster mushrooms', 'lobster mushrooms', 'scalloped potatoes', 'crab apples'])).toEqual([]);
    expect(flagged('soy', ['tamarind', 'tamarind paste', 'annatto seeds'])).toEqual([]);
  });
});

describe('wheat foods as the recipe bank names them', () => {
  // Each is the only wheat in some published recipe: tortas and molletes, sliders, sandwiches, matzo brei,
  // pasta e fagioli, wedding soup, channa with roti, doro wat and misir wot.
  test('bread rolls, matzo and ditalini', () => {
    const foods = [
      'bolillo roll', 'slider roll', 'hero roll', 'sandwich roll', 'hawaiian sweet roll', 'sweet hawaiian roll', "King's Hawaiian rolls",
      'matzo', 'ditalini',
    ];
    expect(missed('gluten', foods)).toEqual([]);
    expect(missed('wheat', foods)).toEqual([]);
  });

  test('flatbreads, tiny pasta and dumplings', () => {
    const foods = ['roti', 'rotis', 'dhalpuri roti', 'chicken roti', 'injera', 'acini di pepe', 'acini de pepe', 'pelmeni'];
    expect(missed('gluten', foods)).toEqual([]);
    expect(missed('wheat', foods)).toEqual([]);
  });

  test('not rotisserie chicken, other rolls, or the same food made without wheat', () => {
    const foods = ['rotisserie chicken', 'rotisserie chicken breast', 'rollmops', 'chickpea ditalini', 'gluten-free rolls', 'gluten-free injera'];
    expect(flagged('gluten', foods)).toEqual([]);
    // Gluten-free food can be made with wheat starch.
    expect(flagged('wheat', foods)).toEqual(['gluten-free rolls', 'gluten-free injera']);
    // Rotisserie chicken isn't roti, even typed as an allergy.
    expect(flagged('roti', ['rotisserie chicken', 'chicken roti'])).toEqual(['chicken roti']);
  });

  test('recipes made with them', () => {
    const recipe = (...names: string[]): Recipe => ({
      id: 'r', title: 'r', minutes: 10, kind: 'recipe', tags: [], steps: [], ingredients: names.map((name) => ({ name, use: 'some' })),
    });
    const sliders = recipe('hawaiian sweet roll', 'deli ham', 'swiss cheese', 'butter', 'dijon mustard');
    const channa = recipe('canned chickpea', 'russet potato', 'yellow onion', 'curry powder', 'scotch bonnet pepper');
    const soup = recipe('ground beef', 'parmesan', 'chicken broth', 'acini di pepe', 'baby spinach');
    const wot = recipe('red lentil', 'red onion', 'berbere', 'garlic', 'injera');
    for (const r of [sliders, soup, wot, recipe(...channa.ingredients.map((i) => i.name), 'roti')]) {
      expect(violatesAllergies(r, ['gluten'])).toBe(true);
      expect(violatesAllergies(r, ['wheat'])).toBe(true);
    }
    // The roti was the only wheat.
    expect(violatesAllergies(channa, ['gluten'])).toBe(false);
    expect(violatesAllergies(recipe('rotisserie chicken', 'cooked white rice', 'black beans', 'salsa'), ['gluten'])).toBe(false);
  });
});

describe('more wheat flatbreads', () => {
  // No recipe in the bank names one yet, but a recipe or a fridge can.
  test('chapati, paratha, puri, bhatura, lavash and mantou, under their usual spellings', () => {
    const foods = [
      'chapati', 'chapatis', 'chapatti', 'chapathi', 'paratha', 'aloo parathas', 'parantha', 'kerala parotta', 'puri', 'puris', 'poori',
      'pani puri', 'sev puri', 'bhelpuri', 'bhatura', 'chole bhature', 'lavash', 'lavosh crackers', 'mantou', 'Mantou buns',
    ];
    expect(missed('gluten', foods)).toEqual([]);
    expect(missed('wheat', foods)).toEqual([]);
  });

  test('not purified water or purée', () => {
    const foods = ['purified water', 'Purified Water', 'agua purificada', 'tomato purée', 'pumpkin puree', 'gluten-free chapati'];
    expect(flagged('gluten', foods)).toEqual([]);
    // Purified water isn't puri, even typed as an allergy.
    expect(flagged('puri', ['purified water', 'pani puri'])).toEqual(['pani puri']);
  });
});

describe('food made with a safe look-alike still counts for what else is in it', () => {
  test('the rest of the name is still checked', () => {
    // Peanut butter cups are milk chocolate; butternut squash soup usually has cream;
    // eggplant parmesan is breaded in egg; buckwheat pancakes are mostly wheat flour.
    expect(isAllergen('peanut butter cups', ['dairy'])).toBe(true);
    expect(isAllergen('peanut buttercup', ['dairy'])).toBe(true);
    expect(isAllergen('veggie egg rolls', ['egg'])).toBe(true);
    expect(isAllergen('butternut squash soup', ['dairy'])).toBe(true);
    expect(isAllergen('coconut milk and butter', ['dairy'])).toBe(true);
    expect(isAllergen('eggplant parmesan', ['egg'])).toBe(true);
    expect(isAllergen('buckwheat pancakes', ['gluten'])).toBe(true);
  });

  test('a safe look-alike for one allergy is not safe for another', () => {
    expect(isAllergen('peanut butter', ['peanut'])).toBe(true);
    expect(isAllergen('almond milk', ['tree nuts'])).toBe(true);
    expect(isAllergen('soy milk', ['soy'])).toBe(true);
    expect(isAllergen('almond flour', ['nuts'])).toBe(true);
    expect(isAllergen('chickpea pasta', ['gluten'])).toBe(false);
  });
});

describe('allergens named in several words', () => {
  test('need the whole food, not one of its words', () => {
    // "cream of chicken" (gluten), "nut milk" (tree nuts), "everything bagel" (sesame),
    // "black bean sauce" (soy) and "imitation crab" (fish) don't make each word an allergen.
    expect(flagged('gluten', ['chicken', 'mushrooms', 'celery', 'potato', 'salad'])).toEqual([]);
    expect(flagged('tree nuts', ['whole milk', 'butter'])).toEqual([]);
    expect(isAllergen('bagel', ['sesame'])).toBe(false);
    expect(isAllergen('black beans', ['soy'])).toBe(false);
    expect(isAllergen('crab', ['fish'])).toBe(false);
  });

  test('still match the food in other words', () => {
    // Spanish for soy sauce.
    expect(isAllergen('salsa de soya', ['gluten'])).toBe(true);
    expect(isAllergen('salsa de soya', ['soy'])).toBe(true);
  });
});

describe('free-from foods', () => {
  test('are safe for the allergy they are free of', () => {
    expect(flagged('gluten', ['gluten-free pasta', 'gluten free bread', 'gluten-free soy sauce'])).toEqual([]);
    expect(flagged('dairy', ['vegan butter', 'dairy-free cheese', 'dairy free milk'])).toEqual([]);
    expect(flagged('egg', ['vegan mayo', 'eggless mayonnaise', 'egg-free pasta'])).toEqual([]);
  });

  test('only for that allergy, and only for claims that hold', () => {
    // Gluten-free food can be made with wheat starch.
    expect(isAllergen('gluten-free pasta', ['wheat'])).toBe(true);
    // Non-dairy creamer can hold milk protein, and lactose-free milk is milk.
    expect(isAllergen('non-dairy creamer', ['dairy'])).toBe(true);
    expect(isAllergen('lactose-free milk', ['dairy'])).toBe(true);
    // Free of one allergen says nothing of another.
    expect(isAllergen('vegan pesto', ['tree nuts'])).toBe(true);
    expect(isAllergen('gluten-free soy sauce', ['soy'])).toBe(true);
    expect(isAllergen('egg-free pasta', ['gluten'])).toBe(true);
  });
});

describe('names as people type them', () => {
  test('accents and capitals', () => {
    expect(flagged('dairy', ['Crème Fraîche', 'Gruyère', 'Queso Fresco', 'BUTTER'])).toEqual(['Crème Fraîche', 'Gruyère', 'Queso Fresco', 'BUTTER']);
    expect(isAllergen('Eggplant', ['Egg'])).toBe(false);
  });

  test('an allergy that is not a group matches its food', () => {
    expect(isAllergen('kiwi', ['kiwi'])).toBe(true);
    expect(isAllergen('kiwi fruit', ['kiwi'])).toBe(true);
    expect(isAllergen('strawberry jam', ['Strawberry'])).toBe(true);
    expect(isAllergen('banana', ['kiwi'])).toBe(false);
  });

  test('a food you type means every one of it, even made without a group allergen', () => {
    // Corn tortillas are safe for gluten, but not for someone who types "tortilla".
    expect(flagged('protein powder', ['plant protein powder', 'pea protein powder', 'vanilla protein powder'])).toEqual([
      'plant protein powder', 'pea protein powder', 'vanilla protein powder',
    ]);
    expect(flagged('tortilla', ['corn tortillas', 'flour tortillas'])).toEqual(['corn tortillas', 'flour tortillas']);
    expect(flagged('flour', ['almond flour', 'rice flour'])).toEqual(['almond flour', 'rice flour']);
    expect(flagged('noodles', ['rice noodles', 'glass noodles'])).toEqual(['rice noodles', 'glass noodles']);
    expect(flagged('pasta', ['chickpea pasta', 'pasta sauce'])).toEqual(['chickpea pasta']);
    expect(flagged('rye', ['rye whiskey', 'rye bread', 'whole fryer chicken'])).toEqual(['rye whiskey', 'rye bread']);
    // Food that only sounds like it is still safe.
    expect(flagged('butter', ['butternut squash', 'peanut butter', 'butter'])).toEqual(['butter']);
    expect(flagged('cheese', ['cheesecloth', 'goat cheese'])).toEqual(['goat cheese']);
  });
});

describe('a food typed in the plural', () => {
  test('counts where the singular does, in names of foods of their own', () => {
    // "almonds" isn't in "almond milk", and almond milk is a food of its own, not almonds.
    const compounds: [string, string[]][] = [
      ['almonds', ['almond milk', 'almond butter', 'almond flour', 'almond extract']],
      ['cashews', ['cashew milk', 'cashew butter', 'cashew cream']],
      ['walnuts', ['walnut oil', 'black walnut extract']],
      ['pecans', ['pecan pie', 'butter pecan ice cream']],
      ['hazelnuts', ['hazelnut milk', 'hazelnut butter', 'hazelnut flour']],
      ['pistachios', ['pistachio gelato', 'pistachio butter', 'pistachio cream']],
      ['oysters', ['oyster sauce', 'smoked oysters']],
      ['clams', ['clam juice', 'clam chowder', 'clam sauce']],
    ];
    for (const [plural, foods] of compounds) {
      expect(missed(plural, foods)).toEqual([]);
      expect(missed(plural.slice(0, -1), foods)).toEqual([]);
    }
  });

  test('in names of several words, in plurals in -es, and in Spanish', () => {
    expect(isAllergen('pine nut pesto', ['pine nuts'])).toBe(true);
    expect(isAllergen('sesame seed bun', ['sesame seeds'])).toBe(true);
    // The app's own singulars are "mangoe", "brioch" and "quich".
    expect(isAllergen('mango salsa', ['mangoes'])).toBe(true);
    expect(isAllergen('brioche buns', ['brioches'])).toBe(true);
    expect(isAllergen('quiche lorraine', ['quiches'])).toBe(true);
    expect(isAllergen('leche de almendra', ['almendras'])).toBe(true);
    expect(isAllergen('caldo de camarón', ['camarones'])).toBe(true);
  });

  test('in plurals in -uses, whose singular the app reads as a plural itself', () => {
    // The app reads "octopus" as "octopu", as it does the English of "pulpo".
    expect(missed('octopuses', ['octopus', 'grilled octopus', 'pulpo', 'pulpo a la gallega'])).toEqual([]);
    expect(missed('citruses', ['citrus', 'citrus juice'])).toEqual([]);
    expect(missed('couscouses', ['pearl couscous', 'cuscús'])).toEqual([]);
    expect(missed('asparaguses', ['asparagus', 'espárragos'])).toEqual([]);
    expect(missed('cactuses', ['cactus', 'cactus salad'])).toEqual([]);
  });

  test('inside longer words, as the singular does', () => {
    // Foods made of it are often one word: oatmeal is oats, Clamato has clams.
    const runTogether: [string, string, string[]][] = [
      ['oats', 'oat', ['oatmeal', 'banana oatmeal', 'oatcakes', 'oatmilk']],
      ['clams', 'clam', ['Clamato', 'clamato juice']],
      ['almonds', 'almond', ['almondmilk', 'trout almondine']],
      ['berries', 'berry', ['strawberry jam', 'blueberry muffins', 'raspberries']],
      ['melons', 'melon', ['watermelon']],
      ['lemons', 'lemon', ['lemonade']],
      ['apples', 'apple', ['applesauce']],
      ['peas', 'pea', ['peapods']],
      ['crabs', 'crab', ['crabmeat']],
      ['corns', 'corn', ['cornmeal', 'popcorn', 'cornstarch']],
    ];
    for (const [plural, singular, foods] of runTogether) {
      expect([plural, missed(plural, foods)]).toEqual([plural, []]);
      expect([singular, missed(singular, foods)]).toEqual([singular, []]);
    }
    // Not in foods that only look like it, which the singular typed alone keeps out too, by
    // the safe reading of a name as typed.
    const lookAlikes: [string, string, string[]][] = [
      ['oats', 'oat', ['goat cheese', 'queso de cabra']],
      ['apples', 'apple', ['pineapple', 'pineapple juice']],
      ['lemons', 'lemon', ['lemongrass']],
      ['peppers', 'pepper', ['peppermint tea']],
      ['corns', 'corn', ['acorn squash']],
    ];
    for (const [plural, singular, foods] of lookAlikes) {
      expect([plural, flagged(plural, foods)]).toEqual([plural, []]);
      expect([singular, missed(singular, foods)]).toEqual([singular, []]);
    }
  });

  test('as a whole word only', () => {
    // A singular found anywhere would put oats in goat cheese and peas in peanuts.
    expect(flagged('oats', ['oat milk', 'oat flour', 'goat cheese'])).toEqual(['oat milk', 'oat flour']);
    expect(flagged('peas', ['pea protein powder', 'split pea soup', 'peanuts', 'peanut butter', 'pears'])).toEqual([
      'pea protein powder', 'split pea soup',
    ]);
    // Only a plural word, and a singular of three letters or more: "red 40" isn't read as "red",
    // nor "des" as "de".
    expect(isAllergen('red onion', ['red 40'])).toBe(false);
    expect(isAllergen('dulce de leche', ['des'])).toBe(false);
  });

  test('is still not in food that only looks like it', () => {
    expect(flagged('oysters', ['oyster sauce', 'oyster mushrooms', 'oyster crackers'])).toEqual(['oyster sauce']);
    expect(flagged('crabs', ['crab cakes', 'crab apples'])).toEqual(['crab cakes']);
    expect(flagged('scallops', ['seared scallops', 'scalloped potatoes'])).toEqual(['seared scallops']);
    expect(flagged('lobsters', ['lobster bisque', 'lobster mushrooms'])).toEqual(['lobster bisque']);
    expect(isAllergen('coconut milk', ['milk'])).toBe(false);
    expect(isAllergen('eggplant', ['eggs'])).toBe(false);
  });
});

test('an allergy named like something every object has is a food like any other', () => {
  // A plain lookup of "constructor" or "__proto__" finds Object's own, and the check threw.
  expect(isAllergen('peanut butter', ['constructor'])).toBe(false);
  expect(isAllergen('peanut butter', ['__proto__'])).toBe(false);
  for (const typed of ['constructor', '__proto__', 'Constructor', 'constructors', 'constructor cheese', '__proto__ milk']) {
    expect(isAllergen('peanut butter', [typed])).toBe(false);
    expect(isAllergen(typed, [typed])).toBe(true);
    expect(isAllergen('cheddar', [typed, 'dairy'])).toBe(true);
  }
  // Each table a typed name is looked up in: the allergy groups (any food), the kinds a food is
  // named with ("beef stew", "olive oil") and what a food gives ("chicken broth", "soy sauce").
  for (const typed of ['constructor allergy', '__proto__ allergy', 'toString allergy']) {
    for (const food of ['peanut butter', 'beef stew', 'olive oil', 'chicken broth', 'soy sauce']) {
      expect(isAllergen(food, [typed])).toBe(false);
    }
    expect(isAllergen('soy sauce', [typed, 'soy'])).toBe(true);
  }
});

test('what packaged food contains counts too', () => {
  const burger: Recipe = {
    id: 'veggie-burger',
    title: 'Veggie burger',
    minutes: 15,
    kind: 'assembly',
    tags: [],
    steps: ['Cook.'],
    ingredients: [{ name: 'veggie burger patty', use: 'all', contains: ['wheat gluten', 'soy protein'] }],
  };
  expect(violatesAllergies(burger, ['gluten'])).toBe(true);
  expect(violatesAllergies(burger, ['soy'])).toBe(true);
  expect(violatesAllergies(burger, ['dairy'])).toBe(false);
});

test('with a dairy allergy, a high-protein version adds plant protein powder', () => {
  const oatmeal: Recipe = {
    id: 'oatmeal',
    title: 'Banana oatmeal',
    minutes: 10,
    kind: 'recipe',
    tags: ['breakfast'],
    servings: 1,
    steps: ['Cook.'],
    ingredients: [
      { name: 'rolled oats', use: 'all', amount: '1/2 cup' },
      { name: 'water', use: 'all', amount: '1 cup' },
      { name: 'banana', use: 'all', amount: '1' },
    ],
  };
  const version = (allergies: string[], have?: (name: string) => boolean) => makeVariant(oatmeal, 'high-protein', allergies, have);
  const added = (allergies: string[]) => version(allergies).recipe.ingredients.map((i) => i.name).slice(3);
  // Most protein powder is whey: plant protein instead, and only then.
  expect(added([])).toEqual(['greek yogurt', 'protein powder']);
  expect(added(['dairy'])).toEqual(['plant protein powder']);
  expect(version(['dairy']).macros.protein).toBeGreaterThanOrEqual(25);
  // An allergy to protein powder itself: none at all.
  expect(added(['protein powder'])).toEqual(['greek yogurt']);
  // None at home: a tip, not a shopping trip.
  expect(version(['dairy'], () => false).changes).toContain('Add plant protein powder if you have some, for more protein');
});
