// How much of each ingredient the built-in recipes use, for the servings each
// recipe states. Kept apart from the recipes so the matching data stays simple.

import { own } from '../domain/normalize';

export const RECIPE_AMOUNTS: Record<string, Record<string, string>> = {
  'turkey-sandwich': { bread: '2 slices', turkey: '3–4 slices', lettuce: '1–2 leaves', cheese: '1 slice', mayo: '1 tbsp', tomato: '2 slices' },
  'grilled-cheese': { bread: '2 slices', cheese: '2 slices (or ½ cup shredded)', butter: '1 tbsp' },
  quesadilla: { tortilla: '1 large', cheese: '½ cup shredded', salsa: '2 tbsp', chicken: '½ cup cooked, shredded' },
  'egg-toast': { egg: '1–2', bread: '1 slice', butter: '1 tsp' },
  'yogurt-bowl': { yogurt: '¾ cup', berry: '½ cup', honey: '1 tsp', granola: '¼ cup' },
  'side-salad': { lettuce: '2 cups', cucumber: '½', tomato: '½', dressing: '2 tbsp' },
  'pb-banana': { bread: '1–2 slices', 'peanut butter': '2 tbsp', banana: '1' },
  'scrambled-eggs-spinach': { egg: '4', spinach: '2 handfuls (about 2 cups)', butter: '1 tbsp' },
  'caramelized-onion-pasta': { pasta: '8 oz (half a box)', onion: '3 large', parmesan: '¼ cup grated' },
  'garlic-butter-shrimp': { shrimp: '1 lb', garlic: '4 cloves', butter: '3 tbsp', lemon: '½' },
  caprese: { tomato: '2 large', mozzarella: '8 oz', basil: '6–8 leaves' },
  'roasted-broccoli-parm': { broccoli: '1 large head (about 4 cups florets)', parmesan: '¼ cup grated' },
  'shallot-vinaigrette-salad': { arugula: '5 oz (1 bag)', shallot: '1 small', lemon: '½' },
  'chicken-stir-fry': {
    chicken: '1½ lb, bite-size',
    'bell pepper': '2',
    onion: '1',
    rice: '1½ cups uncooked',
    broccoli: '2 cups florets',
    ginger: '1 tbsp grated',
    'soy sauce': '3 tbsp',
  },
  'sheet-pan-sausage': { sausage: '1 lb (4–5 links)', potato: '1½ lb', onion: '1', 'bell pepper': '2' },
  'beef-tacos': { 'ground beef': '1 lb', tortilla: '6 small', onion: '½', cheese: '½ cup shredded', lettuce: '1 cup shredded', salsa: '¼ cup' },
  'salmon-rice-bowl': { salmon: '2 fillets (about 12 oz)', rice: '1 cup uncooked', cucumber: '½', 'soy sauce': '1 tbsp', avocado: '1' },
  frittata: { egg: '8', cheese: '½ cup shredded', spinach: '2 cups', onion: '½', 'bell pepper': '½', mushroom: '1 cup sliced' },
  'fried-rice': { rice: '3 cups cooked (day-old is best)', egg: '2', 'soy sauce': '2 tbsp', 'green onion': '2', carrot: '1', pea: '½ cup' },
  'tomato-soup': { tomato: '2 lb (or a 28-oz can)', onion: '1', cream: '¼ cup' },
  'chicken-caesar-wrap': { chicken: '½ lb', tortilla: '2 large', lettuce: '2 cups chopped romaine', parmesan: '2 tbsp', dressing: '3 tbsp' },
  'potato-hash': { potato: '1 lb', egg: '4', onion: '½', 'bell pepper': '½' },
  'pasta-pomodoro': { pasta: '8 oz', tomato: '1½ lb (or a 28-oz can)', garlic: '3 cloves', basil: 'a handful' },
  'stuffed-peppers-light': { 'bell pepper': '4', 'ground beef': '1 lb', rice: '1 cup cooked', cheese: '½ cup shredded', salsa: '½ cup' },
  'copycat-burrito-bowl': {
    chicken: '1½ lb',
    rice: '1½ cups uncooked',
    'black bean': '1 can (15 oz)',
    lime: '1',
    salsa: '½ cup',
    cheese: '½ cup shredded',
    lettuce: '2 cups shredded',
    avocado: '2',
  },
  'copycat-broccoli-cheddar': { broccoli: '1 large head (about 4 cups chopped)', cheddar: '2 cups shredded (8 oz)', milk: '2 cups', onion: '1', butter: '3 tbsp', flour: '3 tbsp', carrot: '1' },
  'copycat-chicken-sandwich': { chicken: '2 breasts (about 1 lb)', bun: '2', pickle: '6 slices + 2 tbsp juice', milk: '½ cup', egg: '1' },
  'copycat-crunchwrap': {
    tortilla: '2 large (burrito size)',
    'ground beef': '½ lb',
    cheese: '½ cup shredded',
    tostada: '2',
    'sour cream': '¼ cup',
    lettuce: '1 cup shredded',
    tomato: '1',
  },
  'copycat-orange-chicken': { chicken: '1½ lb, bite-size', orange: '2', rice: '1 cup uncooked', 'soy sauce': '2 tbsp', ginger: '1 tsp grated', 'green onion': '2' },
  'copycat-egg-bites': { egg: '6', 'cottage cheese': '½ cup', cheese: '½ cup shredded', spinach: '1 cup chopped', bacon: '3 slices, cooked' },
};

/**
 * Per-serving amounts for things the Lighter / Hearty versions add, and a
 * fallback for any ingredient without a recipe-specific amount.
 */
const PER_SERVING: Record<string, [number, string, string]> = {
  egg: [1, 'egg', 'eggs'],
  avocado: [0.5, 'avocado', 'avocados'],
  spinach: [1, 'cup', 'cups'],
  cheese: [0.25, 'cup shredded', 'cups shredded'],
  'greek yogurt': [0.25, 'cup', 'cups'],
  'cottage cheese': [0.25, 'cup', 'cups'],
};

function fraction(n: number): string {
  const whole = Math.floor(n);
  const part = n - whole;
  const frac = part >= 0.7 ? '¾' : part >= 0.45 ? '½' : part >= 0.2 ? '¼' : '';
  if (part >= 0.875) return String(whole + 1);
  return whole ? `${whole}${frac}` : frac || '¼';
}

export function amountFor(recipeId: string, ingredient: string, servings: number): string | undefined {
  // Only the tables' own entries: an ingredient named "toString" isn't one ("¼ undefined").
  const listed = own(own(RECIPE_AMOUNTS, recipeId) ?? {}, ingredient);
  if (listed) return listed;
  const per = own(PER_SERVING, ingredient);
  if (!per) return undefined;
  const n = per[0] * servings;
  // "1 avocado", "2 eggs": the ingredient is its own unit, so the number alone
  // (the ingredient name follows it on screen).
  if (per[1] === ingredient) return fraction(n);
  return `${fraction(n)} ${n > 1 ? per[2] : per[1]}`;
}
