// Spanish output of the food area's domain labels (My Food, list, restock, budget, delivery).

import { setLanguage } from '../src/i18n';
import { estimateInterval, restockSuggestions, confidenceLabel, DEFAULT_RESTOCK_PREFS } from '../src/domain/restock';
import { describeAmount, placeLabel, placeWord } from '../src/domain/inventory';
import { about, budgetMeter, perServingLabel } from '../src/domain/budget';
import { deliveryText } from '../src/domain/delivery';
import { cleanPhotoItems, entryRows, qtyFromAmount, rowsToNewFoods } from '../src/domain/foodReview';

afterEach(() => setLanguage('en'));

const day = (d: string) => `2026-03-${d}`;

describe('food labels in Spanish', () => {
  it('storage places', () => {
    setLanguage('es');
    expect(placeLabel('fridge')).toBe('Refri');
    expect(placeWord('freezer')).toBe('congelador');
    expect(placeLabel('pantry')).toBe('Despensa');
    setLanguage('en');
    expect(placeLabel('fridge')).toBe('Fridge');
  });

  it('amounts', () => {
    setLanguage('es');
    expect(describeAmount({ count: 1, qtyLevel: 'little' })).toBe('un poco');
    expect(describeAmount({ count: 3, qtyLevel: 'half' })).toBe('2 + ½');
  });

  it('restock reasons and confidence', () => {
    const history = [{ key: 'milk', name: 'milk', bought: [day('01'), day('07'), day('13'), day('19')], usedUp: [] }];
    expect(estimateInterval(history[0].bought)?.days).toBe(6);
    const args = {
      history,
      inventory: [],
      list: [],
      profile: { allergies: [], staples: [] },
      prefs: DEFAULT_RESTOCK_PREFS,
      today: new Date('2026-03-24T12:00:00'),
    };
    expect(restockSuggestions(args)[0].reason).toBe('You usually buy it every 6 days; last bought 5 days ago');
    setLanguage('es');
    expect(restockSuggestions(args)[0].reason).toBe('Sueles comprarlo cada 6 días; lo compraste hace 5 días');
    expect(confidenceLabel('high')).toBe('Confianza alta');
  });

  it('budget wording', () => {
    setLanguage('es');
    expect(about(38)).toMatch(/^aprox\. \$38/);
    expect(budgetMeter(32, 75).label).toMatch(/^Aprox\. \$32 de \$75 esta semana \(est\.\)$/);
    expect(budgetMeter(32).label).toMatch(/^Aprox\. \$32 por comprar \(est\.\)$/);
    expect(perServingLabel({ ingredients: [{ name: 'egg', use: 'all' }], servings: 2 } as never)).toMatch(/\/porción$/);
  });

  it('delivery list text', () => {
    setLanguage('es');
    expect(deliveryText([{ name: 'milk', label: 'milk' }])).toBe('Lista de compras:\n☐ milk');
  });

  it('food review: Spanish level words and errors', () => {
    setLanguage('es');
    const rows = entryRows([{ name: 'milk', count: 1, qtyLevel: 'half' } as never]);
    expect(rows[0].amount).toBe('la mitad');
    expect(rowsToNewFoods(rows)[0].qtyLevel).toBe('half');
    expect(qtyFromAmount('un poco')).toBe('little');
    expect(() => cleanPhotoItems({ nope: true })).toThrow('La IA respondió algo inesperado. Intenta de nuevo.');
  });
});
