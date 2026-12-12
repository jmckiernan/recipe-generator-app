import { formatQty, nameForAmount, scaleAmount } from '../src/domain/scale';
import { BUILTIN_RECIPES } from '../src/data/recipes';

describe('batch scaling', () => {
  test('numbers and fractions', () => {
    expect(scaleAmount('2 cups', 3)).toBe('6 cups');
    expect(scaleAmount('1½ cups uncooked', 2)).toBe('3 cups uncooked');
    expect(scaleAmount('½ cup', 3)).toBe('1½ cups');
    expect(scaleAmount('¼ cup grated', 3)).toBe('¾ cup grated');
    expect(scaleAmount('1/3 cup', 2)).toBe('⅔ cup');
    expect(scaleAmount('1 1/2 tbsp', 2)).toBe('3 tbsp');
    expect(scaleAmount('2 cups', 1)).toBe('2 cups');
  });
  test('units become plural', () => {
    expect(scaleAmount('1 large head (about 4 cups chopped)', 2)).toBe('2 large heads (about 8 cups chopped)');
    expect(scaleAmount('2 cups shredded (8 oz)', 2)).toBe('4 cups shredded (16 oz)');
    expect(scaleAmount('1 can', 3)).toBe('3 cans');
    expect(scaleAmount('2 slices (or ½ cup shredded)', 2)).toBe('4 slices (or 1 cup shredded)');
  });
  test('sizes are not multiplied', () => {
    expect(scaleAmount('2 lb (or a 28-oz can)', 3)).toBe('6 lb (or 3 28-oz cans)');
    expect(scaleAmount('2 (8-inch) tortillas', 2)).toBe('4 (8-inch) tortillas');
  });
  test('formatting', () => {
    expect(formatQty(4.5)).toBe('4½');
    expect(formatQty(0.25)).toBe('¼');
    expect(formatQty(2)).toBe('2');
    expect(formatQty(2.2)).toBe('2.2');
  });
  test('food names follow the count', () => {
    expect(nameForAmount('2', 'egg')).toBe('eggs');
    expect(nameForAmount('1', 'onion')).toBe('onion');
    expect(nameForAmount('3', 'tomato')).toBe('tomatoes');
    expect(nameForAmount('2', 'avocado')).toBe('avocados');
    expect(nameForAmount('2 cups', 'milk')).toBe('milk');
  });
  test('every built-in amount scales without breaking', () => {
    for (const r of BUILTIN_RECIPES)
      for (const i of r.ingredients)
        if (i.amount) {
          const out = scaleAmount(i.amount, 3);
          expect(out).not.toMatch(/NaN|undefined/);
          if (/\d|[½¼¾]/.test(i.amount)) expect(out).not.toBe(i.amount);
        }
  });
});
