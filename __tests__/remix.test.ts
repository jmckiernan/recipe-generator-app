import { categorize } from '../src/domain/shelfLife';
import { changesForCooking } from '../src/domain/inventory';
import { cookingChanges, covers, leftoverDish, remixIdeas, sourceRecipeFor, standInsFor } from '../src/domain/remix';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import { REMIX_RECIPES } from '../src/data/remixRecipes';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';

const TODAY = new Date('2026-11-07T12:00:00');

let nextId = 1;
function item(name: string, daysLeft: number, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-11-01',
    expiresAt: addDays(daysLeft),
    expiryEstimated: true,
    ...extra,
  };
}
function addDays(n: number): string {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

const profile: Profile = {
  likes: [],
  dislikes: [],
  allergies: [],
  staples: DEFAULT_STAPLES,
  favoriteRestaurants: [],
  favoriteSites: [],
  favoriteCreators: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
};

const chili: Recipe = {
  id: 'bank-beef-chili',
  title: 'Classic beef chili with beans',
  kind: 'recipe',
  minutes: 60,
  tags: ['comfort'],
  source: 'bank',
  mainProtein: 'ground beef',
  ingredients: [
    { name: 'ground beef', use: 'all' },
    { name: 'kidney beans', use: 'all' },
    { name: 'onion', use: 'some' },
    { name: 'crushed tomatoes', use: 'all' },
    { name: 'chili powder', use: 'some' },
  ],
  steps: [],
};
const roastChicken: Recipe = {
  id: 'bank-roast-chicken',
  title: 'Lemon roast chicken',
  kind: 'recipe',
  minutes: 75,
  tags: [],
  source: 'bank',
  mainProtein: 'whole chicken',
  ingredients: [
    { name: 'whole chicken', use: 'all' },
    { name: 'lemon', use: 'some' },
    { name: 'chicken broth', use: 'some' },
  ],
  steps: [],
};
const RECIPES = [...BUILTIN_RECIPES, chili, roastChicken];

describe('leftover remix: linking and stand-ins', () => {
  it('finds the recipe a leftover came from by its title, ignoring the version', () => {
    expect(leftoverDish({ name: 'leftover classic beef chili with beans' })).toBe('classic beef chili with beans');
    expect(sourceRecipeFor({ name: 'leftover classic beef chili with beans' }, RECIPES)?.id).toBe('bank-beef-chili');
    expect(sourceRecipeFor({ name: 'leftover lemon roast chicken (hearty)' }, RECIPES)?.id).toBe('bank-roast-chicken');
    expect(sourceRecipeFor({ name: 'leftover mystery stew' }, RECIPES)).toBeUndefined();
  });

  it('chili stands in for cooked chili, beans and cooked ground beef', () => {
    const s = standInsFor('classic beef chili with beans', chili);
    expect(s).toEqual(expect.arrayContaining(['cooked chili', 'bean', 'cooked ground beef']));
    // Not the broth, spices or plain vegetables.
    expect(covers(s, 'chili powder')).toBe(false);
    expect(covers(s, 'onion')).toBe(false);
    expect(covers(s, 'green bean')).toBe(false);
    expect(covers(s, 'black beans')).toBe(true);
  });

  it('turkey or vegetarian chili does not count as ground beef', () => {
    expect(standInsFor('turkey chili')).not.toContain('cooked ground beef');
    expect(standInsFor('three-bean vegetarian chili')).not.toContain('cooked ground beef');
    expect(standInsFor('turkey chili')).toContain('cooked turkey');
  });

  it('uses the source recipe: roast chicken → cooked chicken, not broth', () => {
    const s = standInsFor('lemon roast chicken', roastChicken);
    expect(covers(s, 'cooked chicken')).toBe(true);
    expect(covers(s, 'chicken broth')).toBe(false);
    expect(covers(s, 'lemon')).toBe(false);
  });

  it('works from the dish name alone for leftovers typed in by hand', () => {
    expect(standInsFor('rotisserie chicken')).toContain('cooked chicken');
    expect(standInsFor('mushroom risotto')).toContain('cooked rice');
    expect(standInsFor('pulled pork')).toContain('cooked pork');
    expect(standInsFor('roasted vegetables')).toContain('roasted vegetable');
  });

  it('soups, salads and sandwiches are not taken apart', () => {
    expect(standInsFor('chicken noodle soup')).toEqual([]);
    expect(standInsFor('chicken caesar salad')).toEqual([]);
  });

  it('the source recipe adds its rice and protein (stir-fry leftovers)', () => {
    const stirFry = BUILTIN_RECIPES.find((r) => r.id === 'chicken-stir-fry')!;
    const s = standInsFor('chicken stir-fry', stirFry);
    expect(s).toEqual(expect.arrayContaining(['cooked chicken', 'cooked rice']));
  });
});

describe('leftover remix: ideas', () => {
  it('leftover chili → chili mac and loaded potatoes, ranked by how little else you need', () => {
    const left = item('leftover classic beef chili with beans', 3, { category: 'leftovers', count: 2 });
    const fridge = [left, item('cheddar', 10), item('potato', 20), item('pasta', 200)];
    const ideas = remixIdeas(left, RECIPES, fridge, profile, [], { today: TODAY });
    const ids = ideas.map((x) => x.recipe.id);
    expect(ids.slice(0, 2).sort()).toEqual(['remix-chili-mac', 'remix-chili-potatoes']);
    expect(ideas[0].missing).toEqual([]);
    expect(ideas[0].covers).toContain('cooked chili');
    // Never suggests the same dish again.
    expect(ids).not.toContain('bank-beef-chili');
    // Sorted by score.
    for (let k = 1; k < ideas.length; k++) expect(ideas[k - 1].score).toBeGreaterThanOrEqual(ideas[k].score);
  });

  it('leftover roast chicken → chicken fried rice and quesadillas', () => {
    const left = item('leftover lemon roast chicken', 3, { category: 'leftovers', count: 2 });
    const fridge = [left, item('rice', 200), item('egg', 20), item('green onion', 5), item('tortilla', 10), item('cheese', 20)];
    const ideas = remixIdeas(left, RECIPES, fridge, profile, [], { today: TODAY, limit: 3 });
    const ids = ideas.map((x) => x.recipe.id);
    expect(ids).toContain('remix-chicken-fried-rice');
    expect(ids).toContain('remix-chicken-quesadillas');
    expect(ideas.length).toBeLessThanOrEqual(3);
  });

  it('respects allergies of whoever you cook for, and drops disliked ingredients', () => {
    const left = item('leftover lemon roast chicken', 3, { category: 'leftovers' });
    const fridge = [left, item('rice', 200), item('egg', 20), item('green onion', 5), item('tortilla', 10), item('cheese', 20)];
    const noEgg = remixIdeas(left, RECIPES, fridge, { ...profile, allergies: ['eggs'] }, [], { today: TODAY });
    expect(noEgg.map((x) => x.recipe.id)).not.toContain('remix-chicken-fried-rice');
    for (const x of noEgg) expect(x.recipe.ingredients.some((ing) => /egg|mayo/.test(ing.name))).toBe(false);
    const noDairy = remixIdeas(left, RECIPES, fridge, { ...profile, allergies: ['dairy'] }, [], { today: TODAY });
    expect(noDairy.map((x) => x.recipe.id)).not.toContain('remix-chicken-quesadillas');
    const dislikes = remixIdeas(left, RECIPES, fridge, { ...profile, dislikes: ['tortilla'] }, [], { today: TODAY });
    expect(dislikes.some((x) => x.recipe.ingredients.some((ing) => !ing.optional && ing.name === 'tortilla'))).toBe(false);
  });

  it('no ideas when the leftover itself has an allergen for the people eating', () => {
    const shrimp = item('leftover garlic butter shrimp', 2, { category: 'leftovers' });
    expect(remixIdeas(shrimp, RECIPES, [shrimp], { ...profile, allergies: ['shellfish'] }, [], { today: TODAY })).toEqual([]);
    const left = item('leftover classic beef chili with beans', 3, { category: 'leftovers' });
    // The bank chili has no allergens; a soy allergy is fine.
    expect(remixIdeas(left, RECIPES, [left], { ...profile, allergies: ['soy'] }, [], { today: TODAY }).length).toBeGreaterThan(0);
  });

  it('skips store meals and caps how much you would buy', () => {
    const left = item('leftover lemon roast chicken', 3, { category: 'leftovers' });
    const ideas = remixIdeas(left, RECIPES, [left], profile, [], { today: TODAY, maxMissing: 1 });
    for (const x of ideas) expect(x.missing.length).toBeLessThanOrEqual(1);
  });
});

describe('leftover remix: cooking uses up the leftover', () => {
  const chickenFriedRice = REMIX_RECIPES.find((r) => r.id === 'remix-chicken-fried-rice')!;

  it('uses servings of the leftover instead of fridge chicken', () => {
    const left = item('leftover lemon roast chicken', 3, { category: 'leftovers', count: 3 });
    const rice = item('rice', 200);
    const egg = item('egg', 20, { count: 12 });
    const changes = cookingChanges([left, rice, egg], chickenFriedRice, DEFAULT_STAPLES, RECIPES, TODAY);
    // Serves 2 → 2 of the 3 servings used.
    expect(changes).toContainEqual({ id: left.id, kind: 'update', name: left.name, count: 1, qtyLevel: 'full' });
    expect(changes.find((c) => c.id === rice.id)?.kind).toBe('remove');
  });

  it('removes the leftover when the remix uses it all', () => {
    const left = item('leftover lemon roast chicken', 3, { category: 'leftovers', count: 1 });
    const changes = cookingChanges([left], chickenFriedRice, DEFAULT_STAPLES, RECIPES, TODAY);
    expect(changes).toContainEqual({ id: left.id, kind: 'remove', name: left.name });
  });

  it('a picked leftover wins over fridge food; otherwise fridge food goes first', () => {
    const left = item('leftover lemon roast chicken', 3, { category: 'leftovers', count: 2 });
    const plain = item('chicken', 2);
    const stirFry = BUILTIN_RECIPES.find((r) => r.id === 'chicken-stir-fry')!;
    const auto = cookingChanges([left, plain], stirFry, DEFAULT_STAPLES, RECIPES, TODAY);
    expect(auto.map((c) => c.id)).toContain(plain.id);
    expect(auto.map((c) => c.id)).not.toContain(left.id);
    const picked = cookingChanges([left, plain], stirFry, DEFAULT_STAPLES, RECIPES, TODAY, 1, String(left.id));
    expect(picked.map((c) => c.id)).toContain(left.id);
    expect(picked.map((c) => c.id)).not.toContain(plain.id);
  });

  it('same as changesForCooking when no leftover fits', () => {
    const left = item('leftover chicken noodle soup', 3, { category: 'leftovers' });
    const egg = item('egg', 20, { count: 6 });
    const frittata = BUILTIN_RECIPES.find((r) => r.id === 'frittata')!;
    expect(cookingChanges([left, egg], frittata, DEFAULT_STAPLES, RECIPES, TODAY)).toEqual(
      changesForCooking([left, egg], frittata, DEFAULT_STAPLES, TODAY),
    );
  });

  it('expired leftovers are never cooked with', () => {
    const left = item('leftover lemon roast chicken', -1, { category: 'leftovers' });
    const changes = cookingChanges([left], chickenFriedRice, DEFAULT_STAPLES, RECIPES, TODAY);
    expect(changes.map((c) => c.id)).not.toContain(left.id);
  });
});

describe('remix recipes', () => {
  it('are built-ins in the standard format, tagged remix', () => {
    for (const r of REMIX_RECIPES) {
      const b = BUILTIN_RECIPES.find((x) => x.id === r.id)!;
      expect(b).toBeDefined();
      expect(b.source).toBe('builtin');
      expect(b.tags).toContain('remix');
      expect(b.steps.length).toBeGreaterThan(0);
      expect(b.servings).toBeGreaterThan(0);
    }
    expect(REMIX_RECIPES.length).toBeGreaterThanOrEqual(10);
    // Gap fillers only (13 savory, 3 sweet): the bank should carry the rest.
    expect(REMIX_RECIPES.length).toBeLessThanOrEqual(18);
  });
});
