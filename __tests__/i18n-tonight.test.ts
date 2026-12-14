// Spanish output of the Tonight area's domain text: suggestion reasons, recipe
// types, kitchen gear, seasonal picks, who's at the table and the food report.

import { setLanguage, t } from '../src/i18n';
import { suggest } from '../src/domain/matcher';
import { recipeTypeLabel, describeTypes } from '../src/domain/recipeTypes';
import { equipmentById, gearLabel, needLabel, needsTag } from '../src/domain/equipment';
import { amazonDisclosure, AMAZON_DISCLOSURE } from '../src/domain/affiliate';
import { produceLabel, seasonalPicks, themeLabel } from '../src/domain/seasonal';
import { adjacentSuggestions, buildTaste, tableNotes } from '../src/domain/taste';
import { buildReport } from '../src/domain/insights';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';

afterEach(() => setLanguage('en'));

const TODAY = new Date('2026-12-14T12:00:00');

function recipe(id: string, title: string, ings: string[], tags: string[] = [], minutes = 30): Recipe {
  return {
    id,
    title,
    kind: 'recipe',
    minutes,
    tags,
    ingredients: ings.map((name) => ({ name, use: 'some' })),
    steps: ['Cook.'],
    source: 'builtin',
  };
}

let nextId = 1;
function item(name: string, expiresAt = '2027-01-30'): InventoryItem {
  return { id: nextId++, name, category: 'produce', location: 'fridge', count: 1, qtyLevel: 'full', expiresAt, addedAt: '2026-12-01' } as InventoryItem;
}

const profile = { allergies: [], dislikes: [], likes: [], staples: [], expiryWarnDays: 2, favoriteRestaurants: [] } as unknown as Profile;

describe('suggestion reasons', () => {
  const r = recipe('r', 'Spinach eggs', ['spinach', 'egg', 'feta'], [], 10);
  const fridge = [item('spinach', '2026-12-15'), item('egg')];

  test('English stays the same', () => {
    const [s] = suggest([r], fridge, profile, [], { canBuy: 1 }, TODAY);
    expect(s.reasons).toEqual(['Uses up spinach before it expires', 'Just grab feta', 'Ready in 10 min']);
  });

  test('Spanish', () => {
    setLanguage('es');
    const [s] = suggest([r], fridge, profile, [], { canBuy: 1 }, TODAY);
    expect(s.reasons).toEqual(['Aprovecha spinach antes de que venza', 'Solo te falta: feta', 'Listo en 10 min']);
    const [all] = suggest([recipe('r2', 'Eggs', ['egg'])], fridge, profile, [], { canBuy: 0 }, TODAY);
    expect(all.reasons).toContain('Tienes todo');
  });
});

describe('recipe types', () => {
  test('labels are Spanish, the AI description stays English', () => {
    setLanguage('es');
    expect(recipeTypeLabel('high-protein')).toBe('Alto en proteína');
    expect(recipeTypeLabel('no-cook')).toBe('Sin cocinar');
    expect(recipeTypeLabel('soup')).toBe('Sopa y guisado');
    expect(describeTypes(['soup'])).toBe('a soup & stew');
  });
  test('English labels unchanged', () => {
    expect(recipeTypeLabel('high-protein')).toBe('High protein');
  });
});

describe('kitchen gear', () => {
  test('labels and tags in Spanish; ids and English labels unchanged', () => {
    setLanguage('es');
    expect(gearLabel('air-fryer')).toBe('Freidora de aire');
    expect(gearLabel('baking-dish-9x13')).toBe('Refractario de 9x13');
    expect(equipmentById('air-fryer')!.label).toBe('Air fryer');
    expect(needLabel({ ids: ['hand-mixer', 'stand-mixer'] })).toBe('batidora de mano o batidora de pedestal');
    expect(needLabel({ ids: ['pressure-cooker'] })).toBe('Instant Pot / olla de presión');
    expect(needsTag([{ ids: ['wok'] }, { ids: ['mandoline'] }, { ids: ['skewers'] }])).toBe('necesita: wok, mandolina +1');
    expect(amazonDisclosure()).toBe('Como Afiliado de Amazon, ganamos con las compras que califican.');
    expect(AMAZON_DISCLOSURE).toBe('As an Amazon Associate we earn from qualifying purchases.');
  });
  test('English unchanged', () => {
    expect(needsTag([{ ids: ['air-fryer'] }])).toBe('needs: air fryer');
    expect(gearLabel('air-fryer')).toBe('Air fryer');
  });
});

describe('seasonal', () => {
  test('produce and themes in Spanish', () => {
    setLanguage('es');
    expect(produceLabel('leek')).toBe('poro');
    expect(produceLabel('brussels sprouts')).toBe('coles de Bruselas');
    expect(themeLabel('winter-comfort')).toBe('Clima de sopas y guisados');
    const [pick] = seasonalPicks({
      recipes: [recipe('s', 'Leek and potato soup', ['leeks', 'potato', 'broth'])],
      inventory: [],
      staples: [],
      allergies: [],
      today: TODAY,
    });
    expect(pick.reason).toBe('De temporada: poro, papa · Clima de sopas y guisados');
  });
  test('English reason unchanged', () => {
    const [pick] = seasonalPicks({
      recipes: [recipe('s', 'Leek and potato soup', ['leeks', 'potato', 'broth'])],
      inventory: [],
      staples: [],
      allergies: [],
      today: TODAY,
    });
    expect(pick.reason).toBe('In season: leeks, potato · Soup & stew weather');
    expect(produceLabel('leek')).toBe('leek');
  });
});

describe("who's at the table", () => {
  const tacos = recipe('t', 'Spicy tacos', ['jalapeno', 'mushroom'], ['spicy']);
  test('Spanish notes', () => {
    setLanguage('es');
    expect(tableNotes(tacos, { dislikes: [{ who: 'Sam', food: 'mushroom' }], mild: [] })).toEqual(['A Sam no le gusta: mushroom']);
    expect(tableNotes(tacos, { dislikes: [], mild: ['Sam'] })).toEqual(['Picante: Sam lo prefiere suave']);
    expect(tableNotes(tacos, { dislikes: [], mild: ['you'] })).toEqual(['Picante: tú lo prefieres suave']);
    expect(tableNotes(tacos, { dislikes: [], mild: ['you', 'Sam'] })).toEqual(['Picante: tú y Sam lo prefieren suave']);
  });
  test('adjacent ingredients explain why in Spanish', () => {
    setLanguage('es');
    const taste = buildTaste({ ...profile, likes: ['onion'] } as Profile, []);
    expect(adjacentSuggestions(taste, [])[0]).toEqual({
      name: 'shallot',
      because: 'onion',
      why: 'más suave y dulce que la cebolla, buenísimo crudo en aderezos',
    });
  });
});

describe('food report tips', () => {
  test('Spanish', () => {
    setLanguage('es');
    const ev = (name: string, outcome: 'used' | 'tossed') => ({ name, outcome, loggedAt: '2026-12-01T10:00:00Z' });
    const report = buildReport({
      log: [ev('milk', 'tossed'), ev('milk', 'tossed'), ev('egg', 'used'), ev('egg', 'used'), ev('egg', 'used')],
      cooks: [],
      ratings: [{ recipeId: 'r1', stars: 5 }],
      titles: new Map([['r1', 'Shakshuka']]),
      today: TODAY,
    });
    expect(report.tips.map((x) => [x.title, x.detail])).toEqual([
      [
        'Compra menos milk',
        'Se tiró dos veces y nunca se terminó. Prueba con un tamaño más chico, o no lo compres a menos que una receta lo pida.',
      ],
      ['Vuelve a hacer Shakshuka', 'Le diste 5 estrellas.'],
      ['Ten siempre egg', 'Se usó 3 veces y nunca se tiró. Es una compra segura.'],
    ]);
  });
  test('plurals', () => {
    setLanguage('es');
    expect(t('tonight.results.ideas', { count: 1 })).toBe('1 idea');
    expect(t('tonight.gear.marked', { count: 3 })).toBe('3 utensilios marcados. Se guardan en este dispositivo.');
  });
});
