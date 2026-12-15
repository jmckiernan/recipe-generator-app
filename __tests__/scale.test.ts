import { formatQty, nameForAmount, scaleAmount, scaleStepText } from '../src/domain/scale';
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

describe('the unit agrees with the scaled number', () => {
  test.each([
    ['2 cups', 0.5, '1 cup'],
    ['2 (15-oz) cans', 0.5, '1 (15-oz) can'],
    ['1 (15-oz) can', 3, '3 (15-oz) cans'],
    ['3 cloves', 1 / 3, '1 clove'],
    ['2 large heads', 0.5, '1 large head'],
    ['1 cup', 2, '2 cups'],
    ['2 cups', 0.25, '½ cup'],
  ])('%s × %d → %s', (amount, factor, want) => {
    expect(scaleAmount(amount, factor)).toBe(want);
  });
});

describe('scaling step text', () => {
  const foods = ['milk', 'cheddar', 'flour', 'egg', 'orange', 'soy sauce', 'sugar', 'garlic', 'chicken breast'];
  test('food amounts multiply', () => {
    expect(scaleStepText('Stir in 3 tbsp flour, then whisk in 2 cups milk and 2 cups cheddar.', 3, foods)).toBe(
      'Stir in 9 tbsp flour, then whisk in 6 cups milk and 6 cups cheddar.',
    );
    expect(scaleStepText('Pour in 6-8 whisked eggs with cheese', 2, foods)).toBe('Pour in 12-16 whisked eggs with cheese');
    expect(scaleStepText('Add the juice of 2 oranges, the zest, 2 tbsp soy sauce, 2 tbsp sugar.', 2, foods)).toBe(
      'Add the juice of 4 oranges, the zest, 4 tbsp soy sauce, 4 tbsp sugar.',
    );
    expect(scaleStepText('Blend 6 eggs with half a cup of milk', 3, foods)).toBe('Blend 18 eggs with 1½ cups of milk');
    expect(scaleStepText('Add 1 egg and 1 clove garlic', 3, foods)).toBe('Add 3 eggs and 3 cloves garlic');
    expect(scaleStepText('Add ½ cup milk', 3, foods)).toBe('Add 1½ cups milk');
  });
  test('times, temperatures and sizes stay', () => {
    const keep = [
      'Roast at 425°F for 18-20 min until golden.',
      'Cook over medium heat for 3-4 min per side.',
      'Bake at 375 degrees for 25 minutes.',
      'Keeps 5 days in the fridge. Reheat 30 s.',
      'Use a 9x13 pan and a 28-oz can of tomatoes.',
      'Cut each chicken breast into 4 pieces.',
      'Serves 4.',
    ];
    for (const s of keep) expect(scaleStepText(s, 3, foods)).toBe(s);
    expect(scaleStepText('Whisk 2 cups milk', 1, foods)).toBe('Whisk 2 cups milk');
  });
  test('every built-in step scales without breaking', () => {
    for (const r of BUILTIN_RECIPES)
      for (const s of r.steps) expect(scaleStepText(s, 3, r.ingredients.map((i) => i.name))).not.toMatch(/NaN|undefined/);
  });
});
