// Store meals: dinners built from 2-3 products at one grocery chain plus a protein or
// pantry basic. "Trader Joe's Thai red curry sauce + frozen stir-fry vegetables + chicken."
//
// Each store ingredient keeps the product name as it reads on the shelf, so the shopping
// list says exactly what to look for. Its `name` is what the matcher compares with your
// food, and the product name must still match it once it's in My Food (see the tests).
// Stores change their shelves often: these lists were written from general knowledge and
// haven't been checked in a store yet. `contains` lists allergens the product name hides,
// erring on the side of filtering too much; the app also asks people to check the label.

import type { Aisle, Recipe, RecipeIngredient, StoreId, UseAmount } from '../domain/types';

export interface StoreInfo {
  id: StoreId;
  name: string;
  /** One line about shopping there. */
  blurb: string;
  /** Typical household size a meal feeds, from how the store packs food. */
  defaultServings: number;
}

export const STORES: StoreInfo[] = [
  {
    id: 'trader-joes',
    name: "Trader Joe's",
    blurb: 'Sauces and frozen sides that turn into dinner with one protein',
    defaultServings: 2,
  },
  {
    id: 'costco',
    name: 'Costco',
    blurb: 'Big packs that cover several dinners, starting with the rotisserie chicken',
    defaultServings: 4,
  },
];

export const STORE_IDS = STORES.map((s) => s.id);

export const isStoreId = (x: unknown): x is StoreId => typeof x === 'string' && (STORE_IDS as string[]).includes(x);

export function storeInfo(id: StoreId): StoreInfo {
  return STORES.find((s) => s.id === id) ?? STORES[0];
}

export const storeName = (id: StoreId): string => storeInfo(id).name;

/** A product from the store. */
const p = (
  name: string,
  product: string,
  aisle: Aisle,
  opts: { use?: UseAmount; amount?: string; contains?: string[]; optional?: boolean } = {},
): RecipeIngredient => ({
  name,
  product,
  aisle,
  use: opts.use ?? 'all',
  amount: opts.amount,
  contains: opts.contains,
  optional: opts.optional,
});

/** Something you can buy anywhere (or already have). */
const g = (name: string, opts: { use?: UseAmount; amount?: string; optional?: boolean } = {}): RecipeIngredient => ({
  name,
  use: opts.use ?? 'all',
  amount: opts.amount,
  optional: opts.optional,
});

// Allergen hints for packaged foods, in words the allergy filter understands.
const WHEAT = 'wheat flour';

const TRADER_JOES: Omit<Recipe, 'store' | 'source'>[] = [
  {
    id: 'tj-thai-curry-chicken',
    title: 'Thai red curry chicken stir-fry',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'thai',
    tags: ['dinner', 'stir-fry', 'curry', 'high-protein'],
    servings: 3,
    ingredients: [
      p('thai red curry sauce', 'Thai Red Curry Sauce', 'pantry', { amount: '1 jar', contains: ['coconut', 'fish'] }),
      p('stir fry vegetables', 'Stir Fry Vegetables', 'frozen', { amount: '1 bag' }),
      g('chicken thigh', { amount: '1 lb' }),
      p('jasmine rice', 'Organic Jasmine Rice', 'frozen', { amount: '1 box', optional: true }),
    ],
    steps: [
      'Cut the chicken into bite-size pieces and brown it in a little oil over medium-high heat, 5-6 min.',
      'Add the frozen vegetables straight from the bag and cook until hot, about 4 min.',
      'Pour in the curry sauce and simmer 3-4 min until the chicken is cooked through. Serve over rice.',
    ],
    addOns: [{ name: 'shrimp', product: 'Argentinian Red Shrimp', note: 'Swap in for the chicken, or add for more protein' }],
  },
  {
    id: 'tj-pesto-pasta',
    title: 'Pesto pasta',
    kind: 'recipe',
    minutes: 15,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'quick', 'vegetarian'],
    servings: 3,
    ingredients: [
      p('pesto', 'Genova Pesto', 'refrigerated', { amount: '1 tub', contains: ['pine nut', 'cashew', 'parmesan'] }),
      g('pasta', { amount: '12 oz' }),
      g('parmesan', { amount: 'a handful', use: 'some', optional: true }),
    ],
    steps: [
      'Boil the pasta in salted water. Save half a cup of the water before you drain it.',
      'Toss the hot pasta with the pesto and a splash of the pasta water until glossy. Top with parmesan.',
    ],
    addOns: [{ name: 'shrimp', product: 'Argentinian Red Shrimp', note: 'Sauté 2-3 min and toss in for a high-protein version' }],
  },
  {
    id: 'tj-orange-chicken-fried-rice',
    title: 'Orange chicken with fried rice',
    kind: 'assembly',
    minutes: 20,
    cuisine: 'chinese',
    tags: ['dinner', 'frozen', 'comfort'],
    servings: 3,
    ingredients: [
      p('orange chicken', 'Mandarin Orange Chicken', 'frozen', { amount: '1 bag', contains: [WHEAT, 'soy', 'egg'] }),
      p('fried rice', 'Vegetable Fried Rice', 'frozen', { amount: '1 bag', contains: ['soy', 'egg', WHEAT] }),
      g('broccoli', { amount: '1 head', optional: true }),
    ],
    steps: [
      'Bake or air-fry the chicken as the bag says (about 15 min). Warm the sauce packet in hot water meanwhile.',
      'Stir-fry the frozen rice in a hot pan for 5-6 min, adding broccoli florets if you have them.',
      'Toss the chicken in the sauce and serve on the rice.',
    ],
  },
  {
    id: 'tj-soyaki-salmon-bowls',
    title: 'Soyaki salmon rice bowls',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'japanese',
    tags: ['dinner', 'bowl', 'seafood', 'high-protein'],
    servings: 2,
    ingredients: [
      p('soyaki', 'Soyaki', 'pantry', { amount: '1/3 cup', use: 'some', contains: ['soy', WHEAT, 'sesame'] }),
      g('salmon', { amount: '2 fillets' }),
      p('jasmine rice', 'Organic Jasmine Rice', 'frozen', { amount: '1 box' }),
      g('broccoli', { amount: '1 head', optional: true }),
    ],
    steps: [
      'Brush the salmon with half the Soyaki and roast at 425°F for 10-12 min (broccoli can roast on the same pan).',
      'Microwave the rice pouches as the box says.',
      'Flake the salmon over the rice and drizzle with the rest of the Soyaki.',
    ],
  },
  {
    id: 'tj-potsticker-stir-fry',
    title: 'Potsticker vegetable stir-fry',
    kind: 'assembly',
    minutes: 15,
    cuisine: 'asian',
    tags: ['dinner', 'stir-fry', 'frozen', 'quick'],
    servings: 2,
    ingredients: [
      p('potstickers', 'Chicken Gyoza Potstickers', 'frozen', { amount: '1 bag', contains: [WHEAT, 'soy', 'sesame'] }),
      p('stir fry vegetables', 'Stir Fry Vegetables', 'frozen', { amount: '1 bag' }),
      p('gyoza dipping sauce', 'Gyoza Dipping Sauce', 'pantry', { amount: '3 tbsp', use: 'some', contains: ['soy', WHEAT, 'sesame'] }),
    ],
    steps: [
      'Pan-fry the potstickers in a little oil until the bottoms brown, then add 1/4 cup water, cover, and steam 5 min.',
      'Push them aside, add the frozen vegetables, and cook 4 min. Toss everything with the dipping sauce.',
    ],
  },
  {
    id: 'tj-shawarma-wraps',
    title: 'Chicken shawarma wraps',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'mediterranean',
    tags: ['dinner', 'wrap', 'high-protein'],
    servings: 3,
    ingredients: [
      p('shawarma chicken thighs', 'Shawarma Chicken Thighs', 'meat', { amount: '1 package', contains: ['sesame', 'milk'] }),
      p('garlic spread dip', 'Garlic Spread Dip', 'refrigerated', { amount: '1/4 cup', use: 'some', contains: ['egg'] }),
      g('pita bread', { amount: '4' }),
      g('cucumber', { amount: '1', optional: true }),
      g('tomato', { amount: '1', optional: true }),
    ],
    steps: [
      'Cook the chicken in a hot pan or on a grill, 5-6 min per side, then slice.',
      'Warm the pitas, spread with garlic spread, and fill with the chicken, cucumber, and tomato.',
    ],
  },
  {
    id: 'tj-carne-asada-tacos',
    title: 'Carne asada tacos',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'mexican',
    tags: ['dinner', 'tacos', 'high-protein'],
    servings: 3,
    ingredients: [
      p('carne asada autentica', 'Carne Asada Autentica', 'meat', { amount: '1 package', contains: ['soy'] }),
      p('flour tortillas', 'Handmade Flour Tortillas', 'bakery', { amount: '6', contains: [WHEAT] }),
      p('salsa', 'Salsa Autentica', 'pantry', { amount: '1/2 cup', use: 'some' }),
      g('onion', { amount: '1/2', use: 'half', optional: true }),
      g('cilantro', { amount: 'a handful', use: 'some', optional: true }),
    ],
    steps: [
      'Sear the steak in a very hot pan, 3-4 min per side. Rest 5 min, then slice thin across the grain.',
      'Warm the tortillas in a dry pan and fill with steak, salsa, chopped onion, and cilantro.',
    ],
  },
  {
    id: 'tj-cauliflower-gnocchi-marinara',
    title: 'Crispy cauliflower gnocchi marinara',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'vegetarian', 'frozen'],
    servings: 2,
    ingredients: [
      p('cauliflower gnocchi', 'Cauliflower Gnocchi', 'frozen', { amount: '1 bag' }),
      p('marinara', 'Tomato Basil Marinara', 'pantry', { amount: '1 cup', use: 'half' }),
      g('mozzarella', { amount: '1 cup', use: 'some' }),
    ],
    steps: [
      'Pan-fry the frozen gnocchi in oil, covered for 5 min, then uncovered until crisp, about 8 min more.',
      'Pour in the marinara, top with mozzarella, cover for 2 min to melt.',
    ],
    addOns: [{ name: 'chicken sausage', product: 'Sweet Apple Chicken Sausage', note: 'Slice and brown with the gnocchi for more protein' }],
  },
  {
    id: 'tj-pizza-night',
    title: 'Homemade pizza night',
    kind: 'recipe',
    minutes: 30,
    cuisine: 'italian',
    tags: ['dinner', 'pizza', 'comfort'],
    servings: 3,
    ingredients: [
      p('pizza dough', 'Plain Pizza Dough', 'refrigerated', { amount: '1 bag', contains: [WHEAT] }),
      p('pizza sauce', 'Pizza Sauce', 'pantry', { amount: '1/2 cup', use: 'half' }),
      g('mozzarella', { amount: '2 cups' }),
      p('pepperoni', 'Uncured Pepperoni', 'deli', { amount: 'a handful', use: 'some', optional: true }),
    ],
    steps: [
      'Let the dough sit out 20 min, then stretch it on an oiled sheet pan. Heat the oven to 475°F.',
      'Spread the sauce, add cheese and pepperoni, and bake 12-15 min until browned.',
    ],
  },
  {
    id: 'tj-masala-chicken',
    title: 'Masala chicken with naan',
    kind: 'recipe',
    minutes: 25,
    cuisine: 'indian',
    tags: ['dinner', 'curry', 'high-protein'],
    servings: 3,
    ingredients: [
      p('masala simmer sauce', 'Masala Simmer Sauce', 'pantry', { amount: '1 jar', contains: ['cream', 'cashew'] }),
      g('chicken breast', { amount: '1 lb' }),
      p('naan', 'Garlic Naan', 'frozen', { amount: '1 package', contains: [WHEAT, 'milk'] }),
      p('jasmine rice', 'Organic Jasmine Rice', 'frozen', { amount: '1 box', optional: true }),
    ],
    steps: [
      'Brown bite-size chicken in a little oil, 5 min.',
      'Add the simmer sauce, cover, and simmer 10 min until the chicken is cooked through.',
      'Warm the naan in the oven or a dry pan and serve alongside (with rice if you like).',
    ],
  },
  {
    id: 'tj-sausage-sheet-pan',
    title: 'Chicken sausage sheet-pan dinner',
    kind: 'recipe',
    minutes: 30,
    tags: ['dinner', 'sheet-pan', 'high-protein'],
    servings: 3,
    ingredients: [
      p('chicken sausage', 'Sweet Apple Chicken Sausage', 'meat', { amount: '1 package' }),
      g('brussels sprouts', { amount: '1 lb' }),
      g('sweet potato', { amount: '2' }),
    ],
    steps: [
      'Heat the oven to 425°F. Cut the sweet potatoes into cubes and halve the Brussels sprouts.',
      'Toss with oil, salt, and pepper on a sheet pan and roast 15 min.',
      'Add the sliced sausage and roast 10-12 min more until everything is browned.',
    ],
  },
  {
    id: 'tj-peanut-satay-noodles',
    title: 'Peanut satay noodles',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'thai',
    tags: ['dinner', 'noodles', 'stir-fry'],
    servings: 3,
    ingredients: [
      p('peanut satay sauce', 'Peanut Satay Sauce', 'pantry', { amount: '1/2 jar', use: 'half', contains: ['peanut', 'soy', WHEAT] }),
      g('noodles', { amount: '8 oz' }),
      p('stir fry vegetables', 'Stir Fry Vegetables', 'frozen', { amount: '1 bag' }),
      g('chicken', { amount: '1 lb', optional: true }),
    ],
    steps: [
      'Cook the noodles as the package says and drain.',
      'Stir-fry the chicken (if using) until cooked, then add the frozen vegetables for 4 min.',
      'Toss in the noodles and satay sauce with a splash of water until coated.',
    ],
  },
];

const COSTCO: Omit<Recipe, 'store' | 'source'>[] = [
  {
    id: 'costco-rotisserie-tacos',
    title: 'Rotisserie chicken tacos',
    kind: 'assembly',
    minutes: 10,
    cuisine: 'mexican',
    tags: ['dinner', 'tacos', 'quick', 'high-protein'],
    ingredients: [
      p('rotisserie chicken', 'Kirkland Signature Rotisserie Chicken', 'deli', { amount: '1/2 chicken', use: 'half' }),
      p('salsa', 'Kirkland Signature Organic Salsa', 'pantry', { amount: '1/2 cup', use: 'some' }),
      g('flour tortillas', { amount: '8' }),
      g('shredded cheese', { amount: '1 cup', use: 'some', optional: true }),
    ],
    steps: [
      'Pull the chicken off the bone and warm it in a pan with a few spoonfuls of salsa.',
      'Warm the tortillas and fill with chicken, more salsa, and cheese.',
    ],
  },
  {
    id: 'costco-pesto-chicken-pasta',
    title: 'Pesto chicken pasta',
    kind: 'recipe',
    minutes: 15,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'quick', 'high-protein'],
    ingredients: [
      p('pesto', 'Kirkland Signature Basil Pesto', 'refrigerated', { amount: '1/2 cup', use: 'some', contains: ['pine nut', 'cashew', 'parmesan'] }),
      p('rotisserie chicken', 'Kirkland Signature Rotisserie Chicken', 'deli', { amount: '2 cups shredded', use: 'half' }),
      g('pasta', { amount: '1 lb' }),
      g('cherry tomato', { amount: '1 cup', optional: true }),
    ],
    steps: [
      'Boil the pasta in salted water and save a cup of the water.',
      'Toss the pasta with pesto, shredded chicken, halved tomatoes, and enough pasta water to make it glossy.',
    ],
    addOns: [{ name: 'shrimp', product: 'Kirkland Signature Raw Shrimp', note: 'Use instead of chicken: sauté 2-3 min' }],
  },
  {
    id: 'costco-salmon-quinoa',
    title: 'Salmon, quinoa & Normandy vegetables',
    kind: 'recipe',
    minutes: 25,
    tags: ['dinner', 'seafood', 'high-protein', 'meal-prep'],
    ingredients: [
      p('salmon', 'Kirkland Signature Atlantic Salmon', 'frozen', { amount: '4 fillets' }),
      p('quinoa', 'Kirkland Signature Organic Quinoa', 'pantry', { amount: '1 cup', use: 'some' }),
      p('normandy style vegetable blend', 'Kirkland Signature Normandy Style Vegetable Blend', 'frozen', { amount: '4 cups', use: 'some' }),
      g('lemon', { amount: '1', optional: true }),
    ],
    steps: [
      'Simmer 1 cup quinoa in 2 cups water, covered, 15 min.',
      'Roast the thawed salmon and the frozen vegetables on a sheet pan at 425°F for 12-15 min with oil, salt, and pepper.',
      'Serve with lemon squeezed over everything.',
    ],
  },
  {
    id: 'costco-teriyaki-stir-fry',
    title: 'Teriyaki chicken stir-fry',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'japanese',
    tags: ['dinner', 'stir-fry', 'high-protein', 'meal-prep'],
    ingredients: [
      p('stir fry vegetable blend', 'Kirkland Signature Stir Fry Vegetable Blend', 'frozen', { amount: '4 cups', use: 'some' }),
      p('teriyaki', 'Soy Vay Veri Veri Teriyaki', 'pantry', { amount: '1/2 cup', use: 'some', contains: ['soy', WHEAT, 'sesame'] }),
      g('chicken breast', { amount: '1.5 lb' }),
      g('rice', { amount: '2 cups', optional: true }),
    ],
    steps: [
      'Brown bite-size chicken in a hot pan, 6 min.',
      'Add the frozen vegetables and cook 5 min, then pour in the teriyaki and toss until glossy.',
      'Serve over rice.',
    ],
    addOns: [{ name: 'shrimp', product: 'Kirkland Signature Raw Shrimp', note: 'Swap in for the chicken; it cooks in 3 min' }],
  },
  {
    id: 'costco-chicken-noodle-soup',
    title: 'Rotisserie chicken noodle soup',
    kind: 'recipe',
    minutes: 25,
    tags: ['dinner', 'soup', 'comfort', 'meal-prep'],
    servings: 6,
    ingredients: [
      p('rotisserie chicken', 'Kirkland Signature Rotisserie Chicken', 'deli', { amount: '1 chicken' }),
      p('chicken stock', 'Kirkland Signature Organic Chicken Stock', 'pantry', { amount: '2 cartons' }),
      g('egg noodles', { amount: '8 oz' }),
      g('carrot', { amount: '3' }),
      g('celery', { amount: '2 stalks', optional: true }),
    ],
    steps: [
      'Soften sliced carrots and celery in a little oil in a big pot, 5 min.',
      'Add the stock, bring to a boil, and cook the noodles in it until tender.',
      'Stir in the shredded chicken and season with salt and pepper.',
    ],
  },
  {
    id: 'costco-sausage-marinara',
    title: 'Italian sausage penne',
    kind: 'recipe',
    minutes: 25,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'comfort', 'meal-prep'],
    ingredients: [
      p('italian sausage', 'Kirkland Signature Mild Italian Sausage', 'meat', { amount: '1 lb', use: 'some' }),
      p('marinara', 'Kirkland Signature Organic Marinara', 'pantry', { amount: '1 jar' }),
      g('penne', { amount: '1 lb' }),
      g('parmesan', { amount: 'a handful', use: 'some', optional: true }),
    ],
    steps: [
      'Brown the sausage (out of its casings) in a large pan, breaking it up, 8 min.',
      'Add the marinara and simmer while the penne cooks.',
      'Toss the drained penne into the sauce and top with parmesan.',
    ],
  },
  {
    id: 'costco-beef-tacos',
    title: 'Ground beef tacos',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'mexican',
    tags: ['dinner', 'tacos', 'high-protein'],
    ingredients: [
      p('ground beef', 'Kirkland Signature Lean Ground Beef', 'meat', { amount: '1 lb', use: 'some' }),
      p('taco seasoning', 'Kirkland Signature Organic Taco Seasoning', 'pantry', { amount: '2 tbsp', use: 'some' }),
      g('flour tortillas', { amount: '8' }),
      p('salsa', 'Kirkland Signature Organic Salsa', 'pantry', { amount: '1/2 cup', use: 'some', optional: true }),
      g('shredded cheese', { amount: '1 cup', use: 'some', optional: true }),
    ],
    steps: [
      'Brown the beef in a pan, 7 min. Drain the fat.',
      'Stir in the taco seasoning and 1/3 cup water and simmer 3 min.',
      'Fill warm tortillas with the beef, salsa, and cheese.',
    ],
  },
  {
    id: 'costco-breakfast-burritos',
    title: 'Bacon & egg breakfast burritos',
    kind: 'recipe',
    minutes: 15,
    tags: ['breakfast', 'high-protein', 'meal-prep'],
    ingredients: [
      g('egg', { amount: '8' }),
      p('bacon', 'Kirkland Signature Fully Cooked Bacon', 'refrigerated', { amount: '8 slices', use: 'some' }),
      g('flour tortillas', { amount: '4' }),
      g('shredded cheese', { amount: '1 cup', use: 'some' }),
      p('salsa', 'Kirkland Signature Organic Salsa', 'pantry', { amount: '1/4 cup', use: 'some', optional: true }),
    ],
    steps: [
      'Scramble the eggs gently in butter. Crisp the bacon in the microwave for 30-60 s and chop it.',
      'Fill tortillas with eggs, bacon, cheese, and salsa, then roll them up.',
      'Wrap extras in foil and freeze. Reheat 2 min in the microwave.',
    ],
  },
  {
    id: 'costco-mandu-stir-fry',
    title: 'Mandu & vegetable stir-fry',
    kind: 'assembly',
    minutes: 15,
    cuisine: 'korean',
    tags: ['dinner', 'stir-fry', 'frozen', 'quick'],
    ingredients: [
      p('mandu', 'Bibigo Chicken & Vegetable Mandu', 'frozen', { amount: '16', use: 'some', contains: [WHEAT, 'soy', 'sesame'] }),
      p('stir fry vegetable blend', 'Kirkland Signature Stir Fry Vegetable Blend', 'frozen', { amount: '4 cups', use: 'some' }),
      g('soy sauce', { amount: '2 tbsp', use: 'some' }),
    ],
    steps: [
      'Pan-fry the mandu in oil until browned on both sides, then add 1/4 cup water, cover, and steam 4 min.',
      'Add the frozen vegetables and cook 4-5 min. Toss with soy sauce.',
    ],
  },
  {
    id: 'costco-chicken-caesar-wraps',
    title: 'Chicken Caesar wraps',
    kind: 'assembly',
    minutes: 10,
    tags: ['lunch', 'wrap', 'quick', 'high-protein'],
    ingredients: [
      p('rotisserie chicken', 'Kirkland Signature Rotisserie Chicken', 'deli', { amount: '2 cups shredded', use: 'half' }),
      p('caesar salad kit', 'Caesar salad kit', 'produce', { amount: '1 bag', contains: ['parmesan', 'anchovy', 'egg', WHEAT] }),
      g('flour tortillas', { amount: '4' }),
    ],
    steps: ['Toss the salad kit with its dressing and the shredded chicken. Roll it up in tortillas and cut in half.'],
  },
  {
    id: 'costco-chicken-fried-rice',
    title: 'Rotisserie chicken fried rice',
    kind: 'recipe',
    minutes: 15,
    cuisine: 'chinese',
    tags: ['dinner', 'stir-fry', 'quick'],
    ingredients: [
      p('rotisserie chicken', 'Kirkland Signature Rotisserie Chicken', 'deli', { amount: '2 cups shredded', use: 'half' }),
      p('stir fry vegetable blend', 'Kirkland Signature Stir Fry Vegetable Blend', 'frozen', { amount: '2 cups', use: 'some' }),
      g('rice', { amount: '3 cups cooked' }),
      g('egg', { amount: '3' }),
    ],
    steps: [
      'Scramble the eggs in a hot oiled pan and set aside.',
      'Stir-fry the vegetables 4 min, then add the rice (day-old is best) and fry until hot.',
      'Add the chicken, eggs, and 3 tbsp soy sauce and toss together.',
    ],
  },
  {
    id: 'costco-pesto-salmon',
    title: 'Pesto salmon with vegetables',
    kind: 'recipe',
    minutes: 20,
    tags: ['dinner', 'seafood', 'sheet-pan', 'high-protein'],
    ingredients: [
      p('salmon', 'Kirkland Signature Atlantic Salmon', 'frozen', { amount: '4 fillets' }),
      p('pesto', 'Kirkland Signature Basil Pesto', 'refrigerated', { amount: '1/4 cup', use: 'some', contains: ['pine nut', 'cashew', 'parmesan'] }),
      p('normandy style vegetable blend', 'Kirkland Signature Normandy Style Vegetable Blend', 'frozen', { amount: '4 cups', use: 'some' }),
    ],
    steps: [
      'Heat the oven to 425°F. Spread the frozen vegetables on a sheet pan with oil and salt and roast 10 min.',
      'Add the thawed salmon, spread pesto on top, and roast 12 min more.',
    ],
  },
];

/** Every store meal, tagged with its store. */
export const STORE_MEALS: Recipe[] = [
  ...TRADER_JOES.map((r) => ({ ...r, store: 'trader-joes' as const })),
  ...COSTCO.map((r) => ({ ...r, store: 'costco' as const })),
].map((r) => ({
  ...r,
  source: 'builtin' as const,
  tags: Array.from(new Set([...r.tags, 'store-meal'])),
  servings: r.servings ?? storeInfo(r.store).defaultServings,
}));

/** Store meals from the stores you shop at. */
export function storeMealsFor(stores: StoreId[]): Recipe[] {
  return STORE_MEALS.filter((r) => r.store && stores.includes(r.store));
}

/** The products a meal needs from its store. */
export function storeProducts(recipe: Recipe): RecipeIngredient[] {
  return recipe.ingredients.filter((i) => i.product);
}
