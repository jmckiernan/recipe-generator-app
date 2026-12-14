// Counts read right for one and for many, in English and Spanish ("1 idea", not "1 ideas").
import { translate, type TKey } from '../src/i18n';

const CASES: [TKey, Record<string, string | number>, [string, string], [string, string]][] = [
  ['tonight.results.ideas', {}, ['1 idea', '2 ideas'], ['1 idea', '2 ideas']],
  ['tonight.unlocks.listReason', {}, ['unlocks 1 recipe', 'unlocks 2 recipes'], ['completa 1 receta', 'completa 2 recetas']],
  ['tonight.reasons.usesUp', { items: 'x' }, ['Uses up x before it expires', 'Uses up x before they expire'], ['Aprovecha x antes de que venza', 'Aprovecha x antes de que venzan']],
  ['plan.recipe.stars', {}, ['1 star', '2 stars'], ['1 estrella', '2 estrellas']],
  ['plan.mealPrep.servingsHave', {}, ['1 serving · have everything', '2 servings · have everything'], ['1 porción · tienes todo', '2 porciones · tienes todo']],
  ['food.import.foundCount', {}, ['1 food found', '2 foods found'], ['1 alimento encontrado', '2 alimentos encontrados']],
  ['food.import.needLook', {}, ['1 needs a look', '2 need a look'], ['1 por revisar', '2 por revisar']],
];

describe('plural counts', () => {
  it.each(CASES)('%s', (key, params, en, es) => {
    expect([translate('en', key, { ...params, count: 1 }), translate('en', key, { ...params, count: 2 })]).toEqual(en);
    expect([translate('es', key, { ...params, count: 1 }), translate('es', key, { ...params, count: 2 })]).toEqual(es);
  });

  it('"N more need gear" agrees with N', () => {
    expect(translate('en', 'tonight.results.hiddenByGear', { count: 1, filter: 'F' })).toBe("1 more needs gear you haven't marked. Turn off “F” to see it.");
    expect(translate('en', 'tonight.results.hiddenByGear', { count: 3, filter: 'F' })).toMatch(/^3 more need gear .* to see them\.$/);
    expect(translate('es', 'tonight.results.hiddenByGear', { count: 1, filter: 'F' })).toMatch(/^Hay 1 más que necesita .* para verla\.$/);
  });
});
