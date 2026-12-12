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
  /** The store's name and its own brands, lowercase, for recognizing its products and posts about it. */
  brands: string[];
}

export const STORES: StoreInfo[] = [
  {
    id: 'trader-joes',
    name: "Trader Joe's",
    blurb: 'Sauces and frozen sides that turn into dinner with one protein',
    defaultServings: 2,
    brands: ["trader joe's", 'trader joes'],
  },
  {
    id: 'costco',
    name: 'Costco',
    blurb: 'Big packs that cover several dinners, starting with the rotisserie chicken',
    defaultServings: 4,
    brands: ['costco', 'kirkland'],
  },
  {
    id: 'aldi',
    name: 'Aldi',
    blurb: 'Mostly its own brands, so a full dinner costs very little',
    defaultServings: 4,
    brands: [
      'aldi', 'simply nature', 'specially selected', 'never any', "season's choice", 'priano', 'reggano', 'casa mamita',
      'fremont fish market', 'appleton farms', 'fusia', 'happy farms', "burman's", 'kirkwood',
    ],
  },
  {
    id: 'target',
    name: 'Target',
    blurb: 'Good & Gather sauces, frozen sides, and salad kits',
    defaultServings: 3,
    brands: ['target', 'good & gather', 'good and gather', 'market pantry', 'favorite day'],
  },
  {
    id: 'walmart',
    name: 'Walmart',
    blurb: 'Great Value basics plus the deli rotisserie chicken',
    defaultServings: 4,
    brands: ['walmart', 'great value', 'marketside', 'freshness guaranteed'],
  },
  {
    id: 'sprouts',
    name: 'Sprouts',
    blurb: 'Fresh produce, the butcher counter, and Sprouts-brand basics',
    defaultServings: 2,
    brands: ['sprouts'],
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
const g = (name: string, opts: { use?: UseAmount; amount?: string; optional?: boolean; contains?: string[] } = {}): RecipeIngredient => ({
  name,
  use: opts.use ?? 'all',
  amount: opts.amount,
  optional: opts.optional,
  contains: opts.contains,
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

// Products whose names carry the wheat, egg, and dairy they're made with.
const MEATBALL_ALLERGENS = [WHEAT, 'milk', 'egg'];
const CAESAR_ALLERGENS = ['parmesan', 'anchovy', 'egg', WHEAT];
const PESTO_ALLERGENS = ['pine nut', 'cashew', 'parmesan'];
const TERIYAKI = () => g('teriyaki sauce', { amount: '1/2 cup', use: 'some', contains: ['soy', WHEAT] });
const ROLLS = () => g('hoagie rolls', { amount: '4', contains: [WHEAT] });

const ALDI: Omit<Recipe, 'store' | 'source'>[] = [
  {
    id: 'aldi-orange-chicken-stir-fry',
    title: 'Orange chicken stir-fry',
    kind: 'assembly',
    minutes: 20,
    cuisine: 'chinese',
    tags: ['dinner', 'stir-fry', 'frozen'],
    ingredients: [
      p('orange chicken', 'Fusia Orange Chicken', 'frozen', { amount: '1 bag', contains: [WHEAT, 'soy', 'egg'] }),
      p('stir fry vegetables', "Season's Choice Stir Fry Vegetables", 'frozen', { amount: '1 bag' }),
      g('rice', { amount: '2 cups', optional: true }),
    ],
    steps: [
      'Bake or air-fry the chicken as the bag says. Warm the sauce packet in hot water meanwhile.',
      'Stir-fry the frozen vegetables in a hot pan for 5 min.',
      'Toss the chicken and vegetables with the sauce and serve over rice.',
    ],
  },
  {
    id: 'aldi-pesto-tortellini',
    title: 'Pesto tortellini',
    kind: 'recipe',
    minutes: 10,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'quick', 'vegetarian'],
    ingredients: [
      p('cheese tortellini', 'Priano Cheese Tortellini', 'refrigerated', { amount: '1 package', contains: [WHEAT, 'egg'] }),
      p('pesto', 'Priano Basil Pesto', 'refrigerated', { amount: '1/2 jar', use: 'half', contains: PESTO_ALLERGENS }),
      g('cherry tomato', { amount: '1 cup', optional: true }),
    ],
    steps: ['Boil the tortellini 3-4 min and drain, saving a splash of the water.', 'Toss with pesto, the water, and halved tomatoes.'],
    addOns: [{ name: 'shrimp', product: 'Fremont Fish Market Raw Shrimp', note: 'Sauté 2-3 min and toss in for more protein' }],
  },
  {
    id: 'aldi-beef-tacos',
    title: 'Ground beef tacos',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'mexican',
    tags: ['dinner', 'tacos', 'high-protein'],
    ingredients: [
      p('taco seasoning', 'Casa Mamita Taco Seasoning', 'pantry', { amount: '1 packet' }),
      p('flour tortillas', 'Casa Mamita Flour Tortillas', 'bakery', { amount: '8', contains: [WHEAT] }),
      p('salsa', 'Casa Mamita Salsa', 'pantry', { amount: '1/2 cup', use: 'some' }),
      g('ground beef', { amount: '1 lb' }),
      g('shredded cheese', { amount: '1 cup', use: 'some', optional: true }),
    ],
    steps: [
      'Brown the beef in a pan, 7 min, and drain the fat.',
      'Stir in the seasoning and 1/3 cup water and simmer 3 min.',
      'Fill warm tortillas with the beef, salsa, and cheese.',
    ],
  },
  {
    id: 'aldi-sausage-sheet-pan',
    title: 'Chicken sausage & potato sheet pan',
    kind: 'recipe',
    minutes: 35,
    tags: ['dinner', 'sheet-pan', 'high-protein'],
    ingredients: [
      p('chicken sausage', 'Never Any! Apple Chicken Sausage', 'meat', { amount: '1 package' }),
      p('broccoli', "Season's Choice Broccoli Florets", 'frozen', { amount: '1 bag' }),
      g('potato', { amount: '1.5 lb' }),
    ],
    steps: [
      'Heat the oven to 425°F. Cube the potatoes, toss with oil, salt, and pepper, and roast 15 min.',
      'Add the sliced sausage and frozen broccoli and roast 15 min more.',
    ],
  },
  {
    id: 'aldi-salmon-quinoa',
    title: 'Salmon with quinoa & broccoli',
    kind: 'recipe',
    minutes: 25,
    tags: ['dinner', 'seafood', 'high-protein'],
    ingredients: [
      p('salmon', 'Fremont Fish Market Atlantic Salmon', 'frozen', { amount: '4 fillets' }),
      p('quinoa', 'Simply Nature Organic Quinoa', 'pantry', { amount: '1 cup', use: 'some' }),
      p('broccoli', "Season's Choice Broccoli Florets", 'frozen', { amount: '1 bag' }),
      g('lemon', { amount: '1', optional: true }),
    ],
    steps: [
      'Simmer 1 cup quinoa in 2 cups water, covered, 15 min.',
      'Roast the thawed salmon and frozen broccoli at 425°F for 12-15 min with oil and salt.',
      'Serve with lemon.',
    ],
  },
  {
    id: 'aldi-spaghetti-meat-sauce',
    title: 'Spaghetti with meat sauce',
    kind: 'recipe',
    minutes: 25,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'comfort', 'meal-prep'],
    ingredients: [
      p('spaghetti', 'Reggano Spaghetti', 'pantry', { amount: '1 lb', contains: [WHEAT] }),
      p('pasta sauce', 'Reggano Pasta Sauce', 'pantry', { amount: '1 jar' }),
      g('ground beef', { amount: '1 lb' }),
      g('parmesan', { amount: 'a handful', use: 'some', optional: true }),
    ],
    steps: [
      'Brown the beef in a large pan, 7 min. Drain, add the sauce, and simmer.',
      'Cook the spaghetti, drain, and toss with the sauce. Top with parmesan.',
    ],
  },
  {
    id: 'aldi-breakfast-burritos',
    title: 'Bacon & egg breakfast burritos',
    kind: 'recipe',
    minutes: 15,
    tags: ['breakfast', 'high-protein', 'meal-prep'],
    ingredients: [
      g('egg', { amount: '8' }),
      p('bacon', 'Appleton Farms Bacon', 'meat', { amount: '8 slices', use: 'some' }),
      p('flour tortillas', 'Casa Mamita Flour Tortillas', 'bakery', { amount: '4', contains: [WHEAT] }),
      g('shredded cheese', { amount: '1 cup', use: 'some' }),
    ],
    steps: [
      'Cook the bacon until crisp and chop it. Scramble the eggs gently in a little of the fat.',
      'Fill tortillas with eggs, bacon, and cheese and roll up. Wrap extras in foil and freeze.',
    ],
  },
  {
    id: 'aldi-bbq-chicken-sliders',
    title: 'BBQ chicken sliders',
    kind: 'recipe',
    minutes: 30,
    tags: ['dinner', 'sandwich', 'comfort', 'high-protein'],
    ingredients: [
      p('barbecue sauce', "Burman's Barbecue Sauce", 'pantry', { amount: '1/2 cup', use: 'some' }),
      p('brioche buns', 'Specially Selected Brioche Buns', 'bakery', { amount: '6', contains: [WHEAT, 'egg', 'milk'] }),
      g('chicken breast', { amount: '1.5 lb' }),
    ],
    steps: [
      'Simmer the chicken in salted water until cooked through, about 15 min. Shred it with two forks.',
      'Stir in the barbecue sauce and warm through. Pile onto toasted buns.',
    ],
  },
];

const TARGET: Omit<Recipe, 'store' | 'source'>[] = [
  {
    id: 'target-meatball-subs',
    title: 'Meatball subs',
    kind: 'recipe',
    minutes: 25,
    cuisine: 'italian',
    tags: ['dinner', 'sandwich', 'comfort'],
    ingredients: [
      p('meatballs', 'Good & Gather Italian Style Meatballs', 'frozen', { amount: '16', use: 'some', contains: MEATBALL_ALLERGENS }),
      p('marinara', 'Good & Gather Marinara Pasta Sauce', 'pantry', { amount: '1 jar' }),
      ROLLS(),
      g('mozzarella', { amount: '1 cup', use: 'some' }),
    ],
    steps: [
      'Simmer the frozen meatballs in the sauce, covered, 15 min.',
      'Split the rolls, fill with meatballs and sauce, top with mozzarella, and broil 2 min to melt.',
    ],
  },
  {
    id: 'target-pesto-tortellini',
    title: 'Pesto tortellini with tomatoes',
    kind: 'recipe',
    minutes: 10,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'quick', 'vegetarian'],
    ingredients: [
      p('cheese tortellini', 'Good & Gather Three Cheese Tortellini', 'refrigerated', { amount: '1 package', contains: [WHEAT, 'egg'] }),
      p('pesto', 'Good & Gather Basil Pesto', 'refrigerated', { amount: '1/2 jar', use: 'half', contains: PESTO_ALLERGENS }),
      g('cherry tomato', { amount: '1 cup', optional: true }),
    ],
    steps: ['Boil the tortellini as the package says and drain, saving a splash of water.', 'Toss with the pesto, water, and halved tomatoes.'],
  },
  {
    id: 'target-salmon-rice',
    title: 'Salmon, rice & broccoli',
    kind: 'recipe',
    minutes: 25,
    tags: ['dinner', 'seafood', 'high-protein'],
    ingredients: [
      p('salmon', 'Good & Gather Atlantic Salmon Fillets', 'frozen', { amount: '2 fillets' }),
      p('broccoli', 'Good & Gather Steamable Broccoli Florets', 'frozen', { amount: '1 bag' }),
      g('rice', { amount: '1 cup' }),
      g('lemon', { amount: '1', optional: true }),
    ],
    steps: [
      'Cook the rice. Roast the thawed salmon at 425°F for 12 min with oil, salt, and pepper.',
      'Microwave the broccoli in its bag and serve everything with lemon.',
    ],
  },
  {
    id: 'target-chicken-sausage-penne',
    title: 'Chicken sausage penne',
    kind: 'recipe',
    minutes: 25,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'high-protein'],
    ingredients: [
      p('chicken sausage', 'Good & Gather Italian Style Chicken Sausage', 'meat', { amount: '1 package' }),
      p('marinara', 'Good & Gather Marinara Pasta Sauce', 'pantry', { amount: '1 jar' }),
      g('penne', { amount: '12 oz' }),
    ],
    steps: ['Brown the sliced sausage, 5 min, then add the sauce and simmer.', 'Cook the penne, drain, and toss into the sauce.'],
  },
  {
    id: 'target-caesar-wraps',
    title: 'Chicken Caesar wraps',
    kind: 'recipe',
    minutes: 20,
    tags: ['lunch', 'wrap', 'high-protein'],
    ingredients: [
      p('caesar salad kit', 'Good & Gather Chopped Caesar Salad Kit', 'produce', { amount: '1 bag', contains: CAESAR_ALLERGENS }),
      g('chicken breast', { amount: '1 lb' }),
      g('flour tortillas', { amount: '4' }),
    ],
    steps: ['Season and pan-cook the chicken, 6 min per side, then slice.', 'Toss the salad kit with the chicken and roll up in tortillas.'],
  },
  {
    id: 'target-beef-tacos',
    title: 'Ground beef tacos',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'mexican',
    tags: ['dinner', 'tacos', 'high-protein'],
    ingredients: [
      p('taco seasoning', 'Good & Gather Taco Seasoning', 'pantry', { amount: '1 packet' }),
      p('salsa', 'Good & Gather Medium Salsa', 'pantry', { amount: '1/2 cup', use: 'some' }),
      g('ground beef', { amount: '1 lb' }),
      g('flour tortillas', { amount: '8' }),
    ],
    steps: ['Brown the beef, 7 min, and drain.', 'Add the seasoning and 1/3 cup water and simmer 3 min. Serve in warm tortillas with salsa.'],
  },
  {
    id: 'target-teriyaki-stir-fry',
    title: 'Teriyaki chicken stir-fry',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'japanese',
    tags: ['dinner', 'stir-fry', 'high-protein'],
    ingredients: [
      p('stir fry vegetables', 'Good & Gather Stir Fry Vegetables', 'frozen', { amount: '1 bag' }),
      TERIYAKI(),
      g('chicken breast', { amount: '1 lb' }),
      g('rice', { amount: '1 cup', optional: true }),
    ],
    steps: ['Brown bite-size chicken, 6 min.', 'Add the frozen vegetables for 5 min, then the teriyaki. Serve over rice.'],
  },
  {
    id: 'target-breakfast-tacos',
    title: 'Bacon & egg breakfast tacos',
    kind: 'recipe',
    minutes: 15,
    cuisine: 'mexican',
    tags: ['breakfast', 'tacos', 'high-protein'],
    ingredients: [
      g('egg', { amount: '6' }),
      p('bacon', 'Good & Gather Uncured Bacon', 'meat', { amount: '6 slices', use: 'some' }),
      g('flour tortillas', { amount: '6' }),
      p('salsa', 'Good & Gather Medium Salsa', 'pantry', { amount: '1/4 cup', use: 'some', optional: true }),
    ],
    steps: ['Cook the bacon until crisp and crumble it.', 'Scramble the eggs and spoon into warm tortillas with bacon and salsa.'],
  },
];

const WALMART_CHICKEN = (amount: string, use: UseAmount = 'half') =>
  p('rotisserie chicken', 'Freshness Guaranteed Rotisserie Chicken', 'deli', { amount, use });

const WALMART: Omit<Recipe, 'store' | 'source'>[] = [
  {
    id: 'walmart-rotisserie-tacos',
    title: 'Rotisserie chicken tacos',
    kind: 'assembly',
    minutes: 10,
    cuisine: 'mexican',
    tags: ['dinner', 'tacos', 'quick', 'high-protein'],
    ingredients: [
      WALMART_CHICKEN('1/2 chicken'),
      p('salsa', 'Great Value Salsa', 'pantry', { amount: '1/2 cup', use: 'some' }),
      p('flour tortillas', 'Great Value Flour Tortillas', 'bakery', { amount: '8', contains: [WHEAT] }),
      g('shredded cheese', { amount: '1 cup', use: 'some', optional: true }),
    ],
    steps: ['Shred the chicken and warm it in a pan with a few spoonfuls of salsa.', 'Fill warm tortillas with chicken, salsa, and cheese.'],
  },
  {
    id: 'walmart-chicken-noodle-soup',
    title: 'Rotisserie chicken noodle soup',
    kind: 'recipe',
    minutes: 25,
    tags: ['dinner', 'soup', 'comfort', 'meal-prep'],
    servings: 6,
    ingredients: [
      WALMART_CHICKEN('1 chicken', 'all'),
      p('chicken broth', 'Great Value Chicken Broth', 'pantry', { amount: '2 cartons' }),
      p('egg noodles', 'Great Value Egg Noodles', 'pantry', { amount: '8 oz', contains: [WHEAT] }),
      g('carrot', { amount: '3' }),
    ],
    steps: [
      'Soften sliced carrots in a little oil in a big pot, 5 min.',
      'Add the broth, bring to a boil, and cook the noodles in it.',
      'Stir in the shredded chicken and season.',
    ],
  },
  {
    id: 'walmart-meatball-subs',
    title: 'Meatball subs',
    kind: 'recipe',
    minutes: 25,
    cuisine: 'italian',
    tags: ['dinner', 'sandwich', 'comfort'],
    ingredients: [
      p('meatballs', 'Great Value Italian Style Meatballs', 'frozen', { amount: '16', use: 'some', contains: MEATBALL_ALLERGENS }),
      p('pasta sauce', 'Great Value Traditional Pasta Sauce', 'pantry', { amount: '1 jar' }),
      ROLLS(),
      g('mozzarella', { amount: '1 cup', use: 'some' }),
    ],
    steps: [
      'Simmer the frozen meatballs in the sauce, covered, 15 min.',
      'Fill the rolls, top with mozzarella, and broil 2 min to melt.',
    ],
  },
  {
    id: 'walmart-caesar-wraps',
    title: 'Chicken Caesar wraps',
    kind: 'assembly',
    minutes: 10,
    tags: ['lunch', 'wrap', 'quick', 'high-protein'],
    ingredients: [
      WALMART_CHICKEN('2 cups shredded'),
      p('caesar salad kit', 'Marketside Caesar Salad Kit', 'produce', { amount: '1 bag', contains: CAESAR_ALLERGENS }),
      p('flour tortillas', 'Great Value Flour Tortillas', 'bakery', { amount: '4', contains: [WHEAT] }),
    ],
    steps: ['Toss the salad kit with its dressing and the shredded chicken, then roll up in tortillas.'],
  },
  {
    id: 'walmart-teriyaki-stir-fry',
    title: 'Teriyaki chicken stir-fry',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'japanese',
    tags: ['dinner', 'stir-fry', 'high-protein'],
    ingredients: [
      p('stir fry vegetables', 'Great Value Stir Fry Vegetables', 'frozen', { amount: '1 bag' }),
      TERIYAKI(),
      g('chicken breast', { amount: '1 lb' }),
      g('rice', { amount: '1 cup', optional: true }),
    ],
    steps: ['Brown bite-size chicken, 6 min.', 'Add the frozen vegetables for 5 min, then the teriyaki. Serve over rice.'],
  },
  {
    id: 'walmart-beef-tacos',
    title: 'Ground beef tacos',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'mexican',
    tags: ['dinner', 'tacos', 'high-protein'],
    ingredients: [
      p('taco seasoning', 'Great Value Taco Seasoning', 'pantry', { amount: '1 packet' }),
      p('flour tortillas', 'Great Value Flour Tortillas', 'bakery', { amount: '8', contains: [WHEAT] }),
      g('ground beef', { amount: '1 lb' }),
      p('salsa', 'Great Value Salsa', 'pantry', { amount: '1/2 cup', use: 'some', optional: true }),
    ],
    steps: ['Brown the beef, 7 min, and drain.', 'Add the seasoning and 1/3 cup water, simmer 3 min, and serve in warm tortillas.'],
  },
  {
    id: 'walmart-chicken-fried-rice',
    title: 'Rotisserie chicken fried rice',
    kind: 'recipe',
    minutes: 15,
    cuisine: 'chinese',
    tags: ['dinner', 'stir-fry', 'quick'],
    ingredients: [
      WALMART_CHICKEN('2 cups shredded'),
      p('stir fry vegetables', 'Great Value Stir Fry Vegetables', 'frozen', { amount: '2 cups', use: 'some' }),
      g('rice', { amount: '3 cups cooked' }),
      g('egg', { amount: '3' }),
    ],
    steps: [
      'Scramble the eggs in a hot oiled pan and set aside.',
      'Stir-fry the vegetables 4 min, add the rice, and fry until hot.',
      'Add the chicken, eggs, and 3 tbsp soy sauce and toss.',
    ],
  },
  {
    id: 'walmart-bbq-chicken-sandwiches',
    title: 'BBQ chicken sandwiches',
    kind: 'assembly',
    minutes: 10,
    tags: ['dinner', 'sandwich', 'quick'],
    ingredients: [
      WALMART_CHICKEN('2 cups shredded'),
      p('barbecue sauce', 'Great Value Original Barbecue Sauce', 'pantry', { amount: '1/2 cup', use: 'some' }),
      g('bun', { amount: '4' }),
      g('coleslaw', { amount: '1 cup', optional: true }),
    ],
    steps: ['Warm the shredded chicken with the barbecue sauce.', 'Pile onto toasted buns and top with coleslaw.'],
  },
];

const SPROUTS: Omit<Recipe, 'store' | 'source'>[] = [
  {
    id: 'sprouts-chicken-grain-bowls',
    title: 'Rotisserie chicken quinoa bowls',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'mediterranean',
    tags: ['dinner', 'bowl', 'high-protein', 'meal-prep'],
    ingredients: [
      p('rotisserie chicken', 'Sprouts Rotisserie Chicken', 'deli', { amount: '1/2 chicken', use: 'half' }),
      p('quinoa', 'Sprouts Organic Quinoa', 'pantry', { amount: '1 cup', use: 'some' }),
      p('hummus', 'Sprouts Hummus', 'refrigerated', { amount: '1/2 cup', use: 'some', contains: ['sesame'] }),
      g('cucumber', { amount: '1' }),
      g('cherry tomato', { amount: '1 cup', optional: true }),
    ],
    steps: [
      'Simmer the quinoa in twice its volume of water, covered, 15 min.',
      'Top bowls of quinoa with shredded chicken, chopped cucumber and tomato, and a big spoon of hummus.',
    ],
  },
  {
    id: 'sprouts-pesto-zucchini',
    title: 'Pesto zucchini spirals',
    kind: 'recipe',
    minutes: 10,
    cuisine: 'italian',
    tags: ['dinner', 'quick', 'vegetarian'],
    ingredients: [
      p('zucchini spirals', 'Sprouts Zucchini Spirals', 'produce', { amount: '2 packages' }),
      p('pesto', 'Sprouts Basil Pesto', 'refrigerated', { amount: '1/3 cup', use: 'some', contains: PESTO_ALLERGENS }),
      g('parmesan', { amount: 'a handful', use: 'some', optional: true }),
    ],
    steps: ['Sauté the zucchini spirals in a little oil for 2-3 min, just until warm.', 'Toss with pesto and top with parmesan.'],
    addOns: [{ name: 'shrimp', note: 'From the seafood counter: sauté 2-3 min and toss in for more protein' }],
  },
  {
    id: 'sprouts-sausage-sheet-pan',
    title: 'Chicken sausage sheet-pan dinner',
    kind: 'recipe',
    minutes: 30,
    tags: ['dinner', 'sheet-pan', 'high-protein'],
    ingredients: [
      p('chicken sausage', 'Sprouts Chicken Sausage', 'meat', { amount: '1 lb' }),
      g('sweet potato', { amount: '2' }),
      g('broccoli', { amount: '1 head' }),
    ],
    steps: [
      'Heat the oven to 425°F. Cube the sweet potatoes, toss with oil and salt, and roast 15 min.',
      'Add the sliced sausage and broccoli florets and roast 12 min more.',
    ],
  },
  {
    id: 'sprouts-cauliflower-rice-stir-fry',
    title: 'Chicken & cauliflower rice stir-fry',
    kind: 'recipe',
    minutes: 20,
    cuisine: 'asian',
    tags: ['dinner', 'stir-fry', 'high-protein'],
    ingredients: [
      p('stir fry vegetables', 'Sprouts Organic Stir Fry Vegetables', 'frozen', { amount: '1 bag' }),
      p('cauliflower rice', 'Sprouts Organic Cauliflower Rice', 'frozen', { amount: '1 bag' }),
      g('chicken breast', { amount: '1 lb' }),
    ],
    steps: [
      'Brown bite-size chicken in a hot pan, 6 min.',
      'Add the frozen vegetables and cauliflower rice and cook 6 min.',
      'Season with 3 tbsp soy sauce.',
    ],
  },
  {
    id: 'sprouts-black-bean-tacos',
    title: 'Black bean tacos',
    kind: 'assembly',
    minutes: 10,
    cuisine: 'mexican',
    tags: ['dinner', 'tacos', 'quick', 'vegetarian'],
    ingredients: [
      p('black beans', 'Sprouts Organic Black Beans', 'pantry', { amount: '1 can' }),
      p('salsa', 'Sprouts Fresh Salsa', 'produce', { amount: '1/2 cup', use: 'some' }),
      g('corn tortillas', { amount: '8' }),
      g('avocado', { amount: '1', optional: true }),
    ],
    steps: ['Warm the drained beans with a pinch of salt and a spoon of salsa, mashing a few.', 'Fill warm tortillas with beans, salsa, and avocado.'],
  },
  {
    id: 'sprouts-pesto-salmon',
    title: 'Pesto salmon with asparagus',
    kind: 'recipe',
    minutes: 20,
    tags: ['dinner', 'seafood', 'sheet-pan', 'high-protein'],
    ingredients: [
      p('pesto', 'Sprouts Basil Pesto', 'refrigerated', { amount: '1/4 cup', use: 'some', contains: PESTO_ALLERGENS }),
      g('salmon', { amount: '2 fillets' }),
      g('asparagus', { amount: '1 bunch' }),
    ],
    steps: [
      'Heat the oven to 425°F. Spread the asparagus on a sheet pan with oil and salt.',
      'Set the salmon on top, spread with pesto, and roast 12-14 min.',
    ],
  },
  {
    id: 'sprouts-turkey-marinara',
    title: 'Turkey marinara pasta',
    kind: 'recipe',
    minutes: 25,
    cuisine: 'italian',
    tags: ['dinner', 'pasta', 'high-protein'],
    ingredients: [
      p('marinara', 'Sprouts Organic Marinara', 'pantry', { amount: '1 jar' }),
      g('ground turkey', { amount: '1 lb' }),
      g('pasta', { amount: '8 oz' }),
    ],
    steps: ['Brown the turkey, 7 min, then add the marinara and simmer.', 'Cook the pasta, drain, and toss with the sauce.'],
  },
  {
    id: 'sprouts-chicken-rice-soup',
    title: 'Chicken & rice soup',
    kind: 'recipe',
    minutes: 30,
    tags: ['dinner', 'soup', 'comfort', 'meal-prep'],
    servings: 4,
    ingredients: [
      p('rotisserie chicken', 'Sprouts Rotisserie Chicken', 'deli', { amount: '1 chicken' }),
      p('chicken broth', 'Sprouts Organic Chicken Broth', 'pantry', { amount: '2 cartons' }),
      g('rice', { amount: '3/4 cup' }),
      g('carrot', { amount: '3' }),
    ],
    steps: [
      'Soften sliced carrots in a little oil in a big pot, 5 min.',
      'Add the broth and rice and simmer 18 min.',
      'Stir in the shredded chicken and season.',
    ],
  },
];

/** Every store meal, tagged with its store. */
export const STORE_MEALS: Recipe[] = [
  ...TRADER_JOES.map((r) => ({ ...r, store: 'trader-joes' as const })),
  ...COSTCO.map((r) => ({ ...r, store: 'costco' as const })),
  ...ALDI.map((r) => ({ ...r, store: 'aldi' as const })),
  ...TARGET.map((r) => ({ ...r, store: 'target' as const })),
  ...WALMART.map((r) => ({ ...r, store: 'walmart' as const })),
  ...SPROUTS.map((r) => ({ ...r, store: 'sprouts' as const })),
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

const plain = (s: string) => s.toLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');

/** The store a product belongs to, from its brand ("Kirkland Signature" → Costco). */
export function storeForBrand(brand: string | undefined): StoreId | undefined {
  if (!brand) return undefined;
  const b = plain(brand);
  return STORES.find((s) => s.brands.some((k) => b.includes(k)))?.id;
}

// Words that name a store in a post title. Sub-brands like "Never Any" or "Great Value"
// are left out here: in a title they're usually just words.
const MENTIONS: Record<StoreId, RegExp> = {
  'trader-joes': /\btrader joe'?s\b/i,
  costco: /\b(costco|kirkland)\b/i,
  aldi: /\baldi\b/i,
  // Capital T, and not a protein or calorie target.
  target: /\bTarget\b|\bTARGET\b/,
  walmart: /\bwalmart\b/i,
  // Capital S, and not Brussels or bean sprouts.
  sprouts: /\bSprouts\b|\bSPROUTS\b/,
};
const NOT_A_STORE = /\b(protein|calorie|macro|carb|fiber|fibre|step|weight|daily|fat) targets?\b|\b(brussels?|bean|alfalfa|broccoli|mung|pea|radish|clover|soy|lentil) sprouts\b/gi;

/** Stores a post title or caption talks about ("5 Trader Joe's dinners under $20"). */
export function storesMentioned(text: string): StoreId[] {
  const t = text.replace(/[’‘`]/g, "'").replace(NOT_A_STORE, ' ');
  return STORES.filter((s) => MENTIONS[s.id].test(t)).map((s) => s.id);
}

/** "Trader Joe's", "Trader Joe's and Costco", "Aldi, Target, and Sprouts". */
export function listStores(ids: StoreId[]): string {
  const names = ids.map(storeName);
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')}, and ${names[names.length - 1]}`;
}
