// Drinks: zero-proof drinks everywhere, cocktails on the web only, kept apart from
// food. Also the Bar section of My Food, allergens in drinks, bar gear, and that the
// app never nudges anyone to buy alcohol.

import { BUILTIN_DRINKS } from '../src/data/drinks';
import * as phone from '../src/data/cocktails';
// Jest loads plain .ts files; the web build swaps in cocktails.web.ts (Metro), so load it by name.
import * as web from '../src/data/cocktails.web';
import { BUILTIN_RECIPES } from '../src/data/recipes';
import { STORE_MEALS } from '../src/data/storeMeals';
import {
  amountMl,
  barAmount,
  claimsZeroProof,
  cocktailsFor,
  drinkHave,
  drinkShelf,
  drinkStrength,
  drinkVisible,
  effectiveDrinks,
  glassLabel,
  hiddenAlcohol,
  isDrink,
  isZeroProof,
  methodLabel,
  oneDecimal,
  regionOf,
  splitAmount,
  splitDrinks,
} from '../src/domain/drinks';
import { alcoholIn } from '../src/domain/bar';
import { classify, GROUPS, savedGroup, SECTIONS } from '../src/domain/taxonomy';
import { isAllergen, violatesAllergies } from '../src/domain/taste';
import { EQUIPMENT, gearNeeds } from '../src/domain/equipment';
import { parseQuery } from '../src/domain/search';
import { DEFAULT_RESTOCK_PREFS, restockSuggestions, type FoodHistory } from '../src/domain/restock';
import { addDays } from '../src/domain/shelfLife';
import type { InventoryItem, Recipe, RecipeIngredient } from '../src/domain/types';
import { setLanguage } from '../src/i18n';
import { nodeDb } from './support/nodeDb';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';

const { COCKTAILS } = web;
const TODAY = new Date('2026-03-20T12:00:00');

const ing = (name: string, amount?: string, optional?: boolean): RecipeIngredient => ({ name, use: 'some', amount, optional });
const recipe = (r: Partial<Recipe> & Pick<Recipe, 'title' | 'ingredients'>): Recipe => ({
  id: r.title.toLowerCase().replace(/\W+/g, '-'),
  kind: 'recipe',
  minutes: 5,
  servings: 1,
  tags: [],
  steps: [],
  source: 'user',
  ...r,
});
/** An item in My Food, filed the way the app files it. */
const item = (name: string, id = 1): InventoryItem => {
  const group = classify(name);
  return {
    id,
    name: name.toLowerCase(),
    group,
    category: GROUPS[group].category,
    location: GROUPS[group].home,
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-03-01',
    expiresAt: '2027-03-01',
    expiryEstimated: true,
  };
};
const stock = (...names: string[]) => names.map((n, i) => item(n, i + 1));

describe('the built-in drinks', () => {
  test('every zero-proof drink is a drink with nothing in it that is, or stands in for, alcohol', () => {
    expect(BUILTIN_DRINKS.length).toBeGreaterThanOrEqual(30);
    for (const r of BUILTIN_DRINKS) {
      expect([r.id, isDrink(r)]).toEqual([r.id, true]);
      expect([r.id, hiddenAlcohol(r)]).toEqual([r.id, undefined]);
      expect([r.id, isZeroProof(r)]).toEqual([r.id, true]);
      expect([r.id, drinkStrength(r)]).toEqual([r.id, undefined]);
    }
  });

  test('ids are unique, across zero-proof drinks and cocktails', () => {
    const ids = [...BUILTIN_DRINKS, ...COCKTAILS].map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('cocktails are drinks with alcohol, each with a strength', () => {
    expect(COCKTAILS.length).toBeGreaterThanOrEqual(50);
    for (const r of COCKTAILS) {
      expect([r.id, isDrink(r), isZeroProof(r)]).toEqual([r.id, true, false]);
      expect([r.id, !!drinkStrength(r)]).toEqual([r.id, true]);
    }
  });

  test("a cocktail's zero-proof version is a built-in zero-proof drink", () => {
    const zero = new Set(BUILTIN_DRINKS.map((r) => r.id));
    const versions = COCKTAILS.map((c) => c.drink?.zeroProofVersion).filter((v): v is string => !!v);
    expect(versions.length).toBeGreaterThan(30);
    expect(versions.filter((v) => !zero.has(v))).toEqual([]);
    expect(cocktailsFor('zp-lime-agave-cooler', COCKTAILS).map((c) => c.id)).toEqual(
      expect.arrayContaining(['cocktail-margarita', 'cocktail-tommys-margarita', 'cocktail-ranch-water', 'cocktail-daiquiri']),
    );
  });

  test('the phone build has no cocktails and may not show alcohol; the web build has both', () => {
    expect(phone.ALCOHOL_ALLOWED).toBe(false);
    expect(phone.COCKTAILS).toEqual([]);
    expect(web.ALCOHOL_ALLOWED).toBe(true);
  });

  test('no built-in drink needs special gear: a jar works as a shaker', () => {
    expect(BUILTIN_DRINKS.filter((r) => gearNeeds(r).length > 0).map((r) => r.id)).toEqual([]);
    expect(COCKTAILS.filter((r) => gearNeeds(r).length > 0).map((r) => r.id)).toEqual([]);
  });
});

describe('food and drinks stay apart', () => {
  test('no built-in food recipe or store meal counts as a drink', () => {
    expect(BUILTIN_RECIPES.filter(isDrink).map((r) => r.id)).toEqual([]);
    expect(STORE_MEALS.filter(isDrink).map((r) => r.id)).toEqual([]);
  });

  test('splitDrinks separates them and keeps the order', () => {
    const all = [BUILTIN_RECIPES[0], COCKTAILS[0], BUILTIN_DRINKS[0], BUILTIN_RECIPES[1]];
    const { food, drinks } = splitDrinks(all);
    expect(food).toEqual([BUILTIN_RECIPES[0], BUILTIN_RECIPES[1]]);
    expect(drinks).toEqual([COCKTAILS[0], BUILTIN_DRINKS[0]]);
    expect(splitDrinks([...BUILTIN_RECIPES, ...BUILTIN_DRINKS, ...COCKTAILS]).food).toHaveLength(BUILTIN_RECIPES.length);
  });

  test('an imported cocktail is a drink, even with no tags', () => {
    const paperPlane = recipe({
      title: 'Paper plane',
      ingredients: [ing('bourbon', '¾ oz'), ing('aperol', '¾ oz'), ing('amaro nonino', '¾ oz'), ing('lemon juice', '¾ oz')],
      steps: ['Shake all the ingredients with ice and strain into a chilled coupe.'],
    });
    expect(isDrink(paperPlane)).toBe(true);
    expect(claimsZeroProof(paperPlane)).toBe(false);
  });

  test('food cooked with wine, beer or spirits stays food', () => {
    const marsala = recipe({
      title: 'Chicken marsala',
      ingredients: [ing('chicken breast'), ing('mushrooms'), ing('marsala wine', '½ cup')],
      steps: ['Brown the chicken.', 'Add the marsala and simmer until it thickens.'],
    });
    const vodka = recipe({
      title: 'Penne alla vodka',
      ingredients: [ing('penne'), ing('vodka', '¼ cup'), ing('heavy cream'), ing('tomato paste')],
      steps: ['Cook the tomato paste, add the vodka and cream, and toss with the pasta.'],
    });
    const batter = recipe({
      title: 'Beer-battered fish',
      ingredients: [ing('cod'), ing('flour'), ing('beer', '1 cup')],
      steps: ['Whisk the flour and beer, dip the fish and fry.'],
    });
    expect([marsala, vodka, batter].filter(isDrink)).toEqual([]);
  });

  test('a mocktail tag makes a drink; a "drinks" tag alone does not, and bank recipes never are', () => {
    const tagged = recipe({ title: 'Cucumber cooler', tags: ['mocktail'], ingredients: [ing('cucumber'), ing('lime juice'), ing('soda water')] });
    const smoothie = recipe({ title: 'Berry smoothie', tags: ['drinks'], ingredients: [ing('berries'), ing('yogurt'), ing('milk')] });
    const bank = { ...tagged, source: 'bank' as const };
    expect(isDrink(tagged)).toBe(true);
    expect(isDrink(smoothie)).toBe(false);
    expect(isDrink(bank)).toBe(false);
  });
});

describe('zero-proof means no alcohol at all', () => {
  const mocktail = (over: Partial<Recipe>) =>
    recipe({ title: 'Cooler', tags: ['zero-proof'], ingredients: [ing('lime juice', '1 oz'), ing('ginger beer', '4 oz')], ...over });

  test('ginger beer and lime juice: zero-proof', () => {
    expect(isZeroProof(mocktail({}))).toBe(true);
  });

  test.each([
    ['non-alcoholic beer', { ingredients: [ing('non-alcoholic beer', '12 oz'), ing('lime juice')] }],
    ['bitters (about 45% alcohol)', { ingredients: [ing('angostura bitters', '2 dashes'), ing('soda water')] }],
    ['a cocktail name', { title: 'Virgin mojito' }],
    ['alcohol in the steps', { steps: ['Top with a splash of prosecco.'] }],
    ['a brand', { ingredients: [ing('Cointreau', '½ oz'), ing('orange juice')] }],
    ['Irish cream', { ingredients: [ing('irish cream', '1 oz'), ing('coffee')] }],
  ])('%s: not zero-proof', (_, over) => {
    expect(isZeroProof(mocktail(over))).toBe(false);
  });

  test('a drink with no zero-proof tag or block is not zero-proof', () => {
    expect(isZeroProof(recipe({ title: 'Lemonade', tags: ['cocktail'], ingredients: [ing('lemon juice'), ing('sugar')] }))).toBe(false);
  });
});

describe('the setting', () => {
  test('off unless chosen; "all" only where alcohol may be shown', () => {
    expect(effectiveDrinks(undefined, true)).toBe('off');
    expect(effectiveDrinks('off', true)).toBe('off');
    expect(effectiveDrinks('zero-proof', false)).toBe('zero-proof');
    expect(effectiveDrinks('all', true)).toBe('all');
    expect(effectiveDrinks('all', false)).toBe('zero-proof');
  });

  test('drinkVisible follows the setting', () => {
    const zp = BUILTIN_DRINKS[0];
    const c = COCKTAILS[0];
    expect([drinkVisible(zp, 'off'), drinkVisible(c, 'off')]).toEqual([false, false]);
    expect([drinkVisible(zp, 'zero-proof'), drinkVisible(c, 'zero-proof')]).toEqual([true, false]);
    expect([drinkVisible(zp, 'all'), drinkVisible(c, 'all')]).toEqual([true, true]);
  });

  test('the phone app shows only zero-proof drinks, wherever a drink came from', () => {
    const imported = recipe({
      title: 'Imported margarita',
      tags: ['cocktail'],
      ingredients: [ing('tequila', '2 oz'), ing('lime juice', '1 oz')],
    });
    const fakeMocktail = recipe({ title: 'Easy shandy', tags: ['mocktail'], ingredients: [ing('non-alcoholic beer'), ing('lemonade')] });
    const setting = effectiveDrinks('all', phone.ALCOHOL_ALLOWED);
    const shown = [...BUILTIN_DRINKS, ...phone.COCKTAILS, imported, fakeMocktail].filter((r) => drinkVisible(r, setting));
    expect(shown).toHaveLength(BUILTIN_DRINKS.length);
    expect(shown.every(isZeroProof)).toBe(true);
  });

  test('regionOf reads the region of a locale', () => {
    expect(regionOf('en-US')).toBe('US');
    expect(regionOf('es_MX')).toBe('MX');
    expect(regionOf('zh-Hant-TW')).toBe('TW');
    expect(regionOf('en')).toBeUndefined();
    expect(regionOf(undefined)).toBeUndefined();
  });
});

describe('bar measures', () => {
  test.each([
    ['1½ oz', 'gin', 1, 'us', '1½ oz'],
    ['1½ oz', 'gin', 1, 'metric', '45 ml'],
    ['¾ oz', 'lime juice', 1, 'metric', '22.5 ml'],
    ['¾ oz', 'lime juice', 2, 'us', '1½ oz'],
    ['2 oz', 'vodka', 0.5, 'us', '1 oz'],
    ['30 ml', 'gin', 1, 'us', '1 oz'],
    ['4 oz', 'soda water', 3, 'us', '1½ cups'],
    ['4 oz', 'soda water', 3, 'metric', '360 ml'],
    ['6 oz', 'orange juice', 6, 'metric', '1.1 L'],
    ['2 dashes', 'angostura bitters', 2, 'us', '4 dashes'],
    ['1 dash', 'angostura bitters', 1, 'us', '1 dash'],
    ['1-2 dashes', 'orange bitters', 1, 'us', '1–2 dashes'],
    ['1 barspoon', 'maraschino liqueur', 1, 'us', '1 barspoon'],
    // Everything else goes through the kitchen converter.
    ['½ cup', 'sugar', 1, 'metric', '100 g'],
    ['8 leaves', 'mint', 2, 'us', '16 leaves'],
    ['1 bottle (12 fl oz)', 'mexican lager', 1, 'metric', '1 bottle (350 ml)'],
  ] as const)('%s %s ×%s (%s) → %s', (amount, food, factor, system, want) => {
    expect(barAmount(amount, food, factor, system)).toBe(want);
  });

  test('splitAmount puts the measure before the name and the rest after it', () => {
    expect(splitAmount('1 oz, fresh')).toEqual(['1 oz', ', fresh']);
    expect(splitAmount('½, cut into wedges')).toEqual(['½', ', cut into wedges']);
    expect(splitAmount('for the rim')).toEqual([undefined, ', for the rim']);
    expect(splitAmount('2 oz')).toEqual(['2 oz', '']);
    expect(splitAmount(undefined)).toEqual([undefined, '']);
  });

  test('amountMl: real millilitres; a bottle of wine is 750 ml, of beer 355', () => {
    expect(amountMl('2 oz')).toBeCloseTo(59.15, 1);
    expect(amountMl('1 bottle', 'dry red wine')).toBe(750);
    expect(amountMl('1 bottle', 'mexican lager')).toBe(355);
    expect(amountMl('a pinch')).toBeUndefined();
  });

  test('glass and method labels follow the language', () => {
    expect(glassLabel('copper-mug')).toBe('Copper mug');
    expect(methodLabel('shake')).toBe('Shaken');
    setLanguage('es');
    try {
      expect(glassLabel('copper-mug')).toBe('Taza de cobre');
      expect(methodLabel('shake')).toBe('Agitado');
    } finally {
      setLanguage('en');
    }
  });
});

describe('strength', () => {
  test('a margarita is about 2 US standard drinks and 20% alcohol once shaken', () => {
    const s = drinkStrength(COCKTAILS.find((c) => c.id === 'cocktail-margarita')!)!;
    expect(s.standardDrinks).toBeCloseTo(2, 1);
    expect(s.grams).toBeCloseTo(28, 0);
    expect(s.abv).toBeCloseTo(0.2, 2);
  });

  test('a batch drink is per serving', () => {
    const sangria = COCKTAILS.find((c) => c.id === 'cocktail-sangria')!;
    const one = drinkStrength(sangria)!;
    const whole = drinkStrength({ ...sangria, servings: 1 })!;
    expect(whole.grams / one.grams).toBeCloseTo(sangria.servings!, 5);
  });

  test('oneDecimal', () => {
    expect(oneDecimal(1.43)).toBe('1.4');
    expect(oneDecimal(2.04)).toBe('2');
  });
});

describe('what you have', () => {
  test('brands count as their generic bottle, either way round', () => {
    expect(drinkHave(stock('Cointreau'), [], TODAY)('orange liqueur')).toBe(true);
    expect(drinkHave(stock('Cointreau'), [], TODAY)('triple sec')).toBe(true);
    expect(drinkHave(stock('orange liqueur'), [], TODAY)('Grand Marnier')).toBe(true);
    expect(drinkHave(stock("Tito's"), [], TODAY)('vodka')).toBe(true);
  });

  test('mixers that are the same thing, and what you can make', () => {
    expect(drinkHave(stock('club soda'), [], TODAY)('soda water')).toBe(true);
    expect(drinkHave(stock('lime'), [], TODAY)('lime juice')).toBe(true);
    expect(drinkHave([], ['sugar'], TODAY)('simple syrup')).toBe(true);
    expect(drinkHave([], [], TODAY)('simple syrup')).toBe(false);
  });

  test('ice and water are always had; the water staple is not a mixer', () => {
    const has = drinkHave([], ['water'], TODAY);
    expect([has('ice'), has('crushed ice'), has('cold water'), has('water')]).toEqual([true, true, true, true]);
    expect([has('tonic water'), has('soda water')]).toEqual([false, false]);
  });
});

describe('the Drinks screen', () => {
  const pool = [...BUILTIN_DRINKS, ...COCKTAILS];
  const profile = { staples: ['sugar', 'salt'], allergies: [] as string[] };

  test('make now: limes, mint and soda water make a lime & mint fizz', () => {
    const shelf = drinkShelf(BUILTIN_DRINKS, stock('lime', 'mint', 'soda water'), profile, TODAY);
    expect(shelf.makeNow.map((m) => m.recipe.id)).toContain('zp-lime-mint-fizz');
  });

  test('one thing away, but never a nudge to buy alcohol', () => {
    const shelf = drinkShelf(pool, stock('lime', 'Cointreau', 'agave syrup', 'sparkling mineral water', 'orange juice', 'soda water'), profile, TODAY);
    const margarita = shelf.oneAway.find((m) => m.recipe.id === 'cocktail-margarita');
    expect(margarita?.missing).toEqual(['tequila blanco']);
    expect(shelf.unlocks.length).toBeGreaterThan(0);
    expect(shelf.unlocks.filter((u) => alcoholIn(u.ingredient))).toEqual([]);
  });

  test('drinks with an allergen are left out of everything', () => {
    const coffee = 'zp-cream-topped-coffee';
    expect(drinkShelf(pool, [], profile, TODAY).all.map((r) => r.id)).toContain(coffee);
    const shelf = drinkShelf(pool, stock('coffee', 'heavy cream'), { ...profile, allergies: ['dairy'] }, TODAY);
    expect([...shelf.all, ...shelf.makeNow.map((m) => m.recipe), ...shelf.oneAway.map((m) => m.recipe)].map((r) => r.id)).not.toContain(coffee);
  });

  test('every drink, by title', () => {
    const titles = drinkShelf(pool, [], profile, TODAY).all.map((r) => r.title);
    expect(titles).toHaveLength(pool.length);
    expect(titles).toEqual([...titles].sort((a, b) => a.localeCompare(b)));
  });
});

describe('the Bar section of My Food', () => {
  test('bar groups are in the Bar section', () => {
    expect(SECTIONS.map((s) => s.id)).toContain('bar');
    for (const g of ['spirits', 'liqueurs', 'aperitifs', 'wine', 'beer', 'bitters'] as const) expect(GROUPS[g].section).toBe('bar');
  });

  test.each([
    ['vodka', 'spirits'],
    ["Tito's vodka", 'spirits'],
    ['Wild Turkey bourbon', 'spirits'],
    ['ron blanco', 'spirits'],
    ['Cointreau', 'liqueurs'],
    ['coffee liqueur', 'liqueurs'],
    ['rompope', 'liqueurs'],
    ['RumChata', 'liqueurs'],
    ['chocolate liqueur', 'liqueurs'],
    ['sweet vermouth', 'aperitifs'],
    ['dry sherry', 'aperitifs'],
    ['vermut rojo', 'aperitifs'],
    ['prosecco', 'wine'],
    ['rosé', 'wine'],
    ['sangría', 'wine'],
    ['beer', 'beer'],
    ['cerveza', 'beer'],
    ['Guinness', 'beer'],
    ['hard cider', 'beer'],
    ['sidra', 'beer'],
    ['angostura bitters', 'bitters'],
  ])('%s → %s', (name, group) => {
    expect(classify(name)).toBe(group);
  });

  test.each([
    ['ginger beer', 'drinks'],
    ['root beer', 'drinks'],
    ['cerveza de jengibre', 'drinks'],
    ['cerveza de raíz', 'drinks'],
    ['non-alcoholic beer', 'drinks'],
    ['cerveza sin alcohol', 'drinks'],
    ['Heineken 0.0', 'drinks'],
    ['ginger ale', 'drinks'],
    ['apple cider', 'drinks'],
    ['rose water', 'drinks'],
    ['mirin', 'condiments'],
    ['shaoxing wine', 'condiments'],
    ['vodka sauce', 'sauces'],
    ['grenadine', 'sweeteners'],
    ['champagne mango', 'fruit'],
    ['Wild Turkey', 'poultry'],
    ['root beer candy', 'chocolate'],
    ['non-alcoholic beer bread', 'bread'],
  ])('%s is not in the Bar (%s)', (name, group) => {
    expect(classify(name)).toBe(group);
  });

  test.each(['beer nuts', 'wine gums', 'rice wine vinegar', 'beer bread mix', 'bourbon vanilla beans', 'rum raisin ice cream', 'corona beans', 'scotch bonnet pepper'])(
    '%s is not in the Bar',
    (name) => {
      expect(GROUPS[classify(name)].section).not.toBe('bar');
    },
  );

  test.each(['irish cream', 'RumChata', 'rompope', 'advocaat'])('%s counts as alcohol without saying "liqueur"', (name) => {
    expect(alcoholIn(name)).toBeTruthy();
  });

  test('a bottle saved under Drinks before the Bar existed moves to the Bar', async () => {
    const db = nodeDb();
    await migrate(db);
    await repo.addItem(db, { name: 'vodka' });
    await repo.addItem(db, { name: 'orange juice' });
    await db.runAsync("UPDATE items SET grp = 'drinks'");
    const items = await repo.listItems(db);
    expect(items.find((i) => i.name === 'vodka')?.group).toBe('spirits');
    expect(items.find((i) => i.name === 'orange juice')?.group).toBe('drinks');
  });

  test('only a move to the Bar overrides a saved Drinks or Other', () => {
    expect(savedGroup('drinks', 'white wine')).toBe('wine');
    expect(savedGroup('other', 'vodka')).toBe('spirits');
    expect(savedGroup('other', 'dry sherry')).toBe('aperitifs');
    expect(savedGroup('drinks', 'orange juice')).toBe('drinks');
    // Cooking wine isn't a Bar bottle: it stays where it was saved.
    expect(savedGroup('drinks', 'shaoxing wine')).toBe('drinks');
    // A Bar group someone picked is kept.
    expect(savedGroup('wine', 'vodka')).toBe('wine');
  });

  test('the start-up repair saves the move, once', async () => {
    const db = nodeDb();
    await migrate(db);
    await repo.addItem(db, { name: 'vodka', group: 'other', location: 'pantry', purchasedAt: '2026-11-01' });
    await repo.addItem(db, { name: 'beer', group: 'drinks', location: 'fridge', purchasedAt: '2026-11-01' });
    await repo.addItem(db, { name: 'orange juice', group: 'drinks', location: 'fridge', purchasedAt: '2026-11-01' });
    await db.runAsync('UPDATE items SET dirty = 0');
    type Row = { grp: string; expires_at: string; dirty: number };
    const row = async (name: string) => (await db.getFirstAsync<Row>('SELECT * FROM items WHERE name = ?', name))!;
    expect(await repo.repairRefiledItems(db)).toBe(2);
    // Expiry estimated again for the Bar group, from the day it was bought.
    expect(await row('vodka')).toMatchObject({ grp: 'spirits', expires_at: '2029-10-31', dirty: 1 });
    expect(await row('beer')).toMatchObject({ grp: 'beer', expires_at: '2027-04-30', dirty: 1 });
    expect(await row('orange juice')).toMatchObject({ grp: 'drinks', dirty: 0 });
    expect(await repo.repairRefiledItems(db)).toBe(0);
  });
});

describe('allergens in drinks', () => {
  const r = (...names: string[]) => recipe({ title: 'Drink', ingredients: names.map((n) => ing(n)) });

  test('beer has gluten; ginger beer, root beer and spirits do not', () => {
    expect(violatesAllergies(r('beer'), ['gluten'])).toBe(true);
    expect(violatesAllergies(r('stout'), ['gluten'])).toBe(true);
    expect(violatesAllergies(r('ginger beer'), ['gluten'])).toBe(false);
    expect(violatesAllergies(r('root beer'), ['gluten'])).toBe(false);
    expect(violatesAllergies(r('vodka'), ['gluten'])).toBe(false);
  });

  test('beer in Spanish has gluten too, with or without the alcohol', () => {
    expect(violatesAllergies(r('cerveza'), ['gluten'])).toBe(true);
    expect(violatesAllergies(r('cerveza oscura'), ['gluten'])).toBe(true);
    expect(violatesAllergies(r('cerveza sin alcohol'), ['gluten'])).toBe(true);
    expect(violatesAllergies(r('rompope'), ['egg'])).toBe(true);
  });

  // However it's written: the English name doesn't read every phrasing as beer.
  test.each([
    'cerveza',
    'cerveza oscura',
    'una cerveza oscura',
    '1 lata de cerveza',
    '1 taza de cerveza',
    'cerveza clara',
    'cerveza negra',
    'cerveza artesanal',
    'cerveza mexicana',
    'cerveza sin alcohol',
  ])('%s has gluten', (name) => {
    expect(isAllergen(name, ['gluten'])).toBe(true);
  });

  test('nut liqueurs and syrups count as nuts; cream liqueurs as dairy; egg liqueurs as egg', () => {
    expect(violatesAllergies(r('amaretto'), ['tree nuts'])).toBe(true);
    expect(violatesAllergies(r('orgeat'), ['nuts'])).toBe(true);
    expect(violatesAllergies(r('frangelico'), ['nuts'])).toBe(true);
    expect(violatesAllergies(r('baileys'), ['dairy'])).toBe(true);
    expect(violatesAllergies(r('irish cream'), ['dairy'])).toBe(true);
    expect(violatesAllergies(r('advocaat'), ['egg'])).toBe(true);
  });
});

describe('no nudges to buy alcohol', () => {
  test('restock never suggests bar items', () => {
    const T = '2026-03-20';
    const bought = [29, 23, 17, 11, 5].map((n) => addDays(T, -n));
    const h = (name: string): FoodHistory => ({ key: name, name, bought, usedUp: [] });
    const suggestions = restockSuggestions({
      history: [h('vodka'), h('red wine'), h('beer'), h('milk'), h('alcohol-free vanilla extract')],
      inventory: [],
      list: [],
      profile: { allergies: [], staples: [] },
      prefs: DEFAULT_RESTOCK_PREFS,
      today: TODAY,
    });
    expect(suggestions.map((s) => s.name).sort()).toEqual(['alcohol-free vanilla extract', 'milk']);
  });
});

describe('bar gear', () => {
  const barIds = new Set(EQUIPMENT.filter((e) => e.bar).map((e) => e.id));
  const needs = (steps: string[]) => gearNeeds({ title: 'Drink', steps }).flatMap((n) => n.ids);

  test('a cocktail shaker and a Hawthorne strainer are bar gear', () => {
    expect(needs(['Shake with ice in a cocktail shaker and strain with a Hawthorne strainer.'])).toEqual(
      expect.arrayContaining(['bar-shaker', 'hawthorne-strainer']),
    );
    expect(barIds.has('bar-shaker')).toBe(true);
  });

  test('"a shaker or a jar" needs neither', () => {
    expect(needs(['Shake in a shaker or a jar with a tight lid.'])).toEqual([]);
  });

  test('no built-in food recipe needs bar gear', () => {
    const hits = BUILTIN_RECIPES.flatMap((r) => gearNeeds(r).flatMap((n) => n.ids.filter((id) => barIds.has(id)).map((id) => `${r.id}: ${id}`)));
    expect(hits).toEqual([]);
  });

  test('recipe search treats "shaker" as a word, not a tool', () => {
    expect(parseQuery('shaker').gear).toEqual([]);
    expect(parseQuery('air fryer').gear).toEqual(['air-fryer']);
  });
});
