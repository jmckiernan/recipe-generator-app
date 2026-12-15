// Spanish output of the plan area's domain text: units, times, waits, reminders,
// cooks, versions and swaps. English stays as it was (the other tests check it).

import { setLanguage } from '../src/i18n';
import { displayAmount, localizeAmount } from '../src/domain/units';
import { formatDuration, parseStepTimes } from '../src/domain/cookTimes';
import { waitAhead, waitPhrase } from '../src/domain/waitTime';
import { GENERIC_REMINDER, reminderText, summaryLine, timeLabel, weekdayName, weekdayShort, type PlanSummary } from '../src/domain/planReminder';
import { cookOptions, cookReminderText, mealLine, mealsReminderText, tonightLine, type CookMap } from '../src/domain/mealCooks';
import { haveLabel, SWAPS } from '../src/domain/swaps';
import { makeVariant } from '../src/domain/variants';
import { costLabel, savingsExplainer } from '../src/domain/cost';
import { cookSteps } from '../src/domain/cookMode';
import type { Recipe } from '../src/domain/types';

afterEach(() => setLanguage('en'));

const summary: PlanSummary = { start: '2026-12-13', readyDinners: 5, plannedDinners: 6, toBuy: 4, goingOff: ['spinach', 'milk', 'eggs'] };

const recipe: Recipe = {
  id: 'r1',
  title: 'Chicken and rice',
  kind: 'recipe',
  minutes: 30,
  servings: 2,
  tags: [],
  ingredients: [
    { name: 'chicken', use: 'all' },
    { name: 'rice', use: 'some' },
    { name: 'cheese', use: 'all' },
    { name: 'olive oil', use: 'some' },
  ],
  steps: ['Cook it.'],
} as Recipe;

describe('units in Spanish', () => {
  test('measure words after a number', () => {
    setLanguage('es');
    expect(displayAmount('2 cups', 'milk', 1, 'us')).toBe('2 tazas');
    expect(displayAmount('1 tbsp', 'butter', 1, 'us')).toBe('1 cda');
    expect(displayAmount('½ cup shredded', 'cheese', 1, 'us')).toBe('½ taza shredded');
    expect(displayAmount('4 cloves', 'garlic', 1, 'us')).toBe('4 dientes');
    expect(displayAmount('1 can (15 oz)', 'black bean', 1, 'us')).toBe('1 lata (15 oz)');
    expect(displayAmount('1½ cups', 'milk', 2, 'us')).toBe('3 tazas');
    expect(displayAmount('2 tsp', 'salt', 1, 'us')).toBe('2 cditas');
    expect(displayAmount('a handful', 'basil', 1, 'us')).toBe('un puñado');
    expect(localizeAmount('2 to 3 cups')).toBe('2 a 3 tazas');
  });
  test('metric amounts keep their symbols', () => {
    setLanguage('es');
    expect(displayAmount('2 cups', 'milk', 1, 'metric')).toBe('470 ml');
  });
  test('English is unchanged', () => {
    expect(displayAmount('2 cups', 'milk', 1, 'us')).toBe('2 cups');
    expect(displayAmount('a handful', 'basil', 1, 'us')).toBe('a handful');
    expect(localizeAmount('1 tbsp')).toBe('1 tbsp');
  });
});

describe('times and waits', () => {
  test('timer labels', () => {
    setLanguage('es');
    expect(formatDuration(30)).toBe('30 seg');
    expect(formatDuration(4500)).toBe('1 h 15 min');
    expect(formatDuration(5400)).toBe('1½ h');
    expect(parseStepTimes('Bake 25-30 minutes')[0].label).toBe('25–30 min');
    expect(parseStepTimes('Simmer 1 to 2 hours')[0].label).toBe('1–2 h');
    setLanguage('en');
    expect(parseStepTimes('Simmer 1 to 2 hours')[0].label).toBe('1–2 hr');
  });
  test('wait phrases', () => {
    setLanguage('es');
    const w = waitAhead({ minutes: 10, steps: ['Freeze 24 hours.'] })!;
    expect(waitPhrase(w)).toBe('congelar 24 h');
    expect(waitPhrase(waitAhead({ minutes: 10, steps: ['Chill overnight.'] })!)).toBe('refrigerar toda la noche');
  });
});

describe('plan reminder', () => {
  test('summary and notification', () => {
    setLanguage('es');
    expect(summaryLine(summary)).toBe('5 cenas listas con lo que tienes; 4 cosas por comprar; usa spinach, milk y 1 más antes de que se echen a perder');
    expect(reminderText({ ...summary, readyDinners: 1, toBuy: 0, goingOff: [] })).toEqual({
      title: 'Planea la próxima semana',
      body: '1 cena lista con lo que tienes. Toca para planear tus cenas.',
    });
    expect(GENERIC_REMINDER.title).toBe('Planea la próxima semana');
    expect({ ...GENERIC_REMINDER }.body).toContain('Toca para planear tu semana');
  });
  test('days and times', () => {
    setLanguage('es');
    expect(timeLabel(17)).toBe('5 p. m.');
    expect(timeLabel(9, 30)).toBe('9:30 a. m.');
    expect(weekdayName(0)).toBe('domingo');
    expect(weekdayShort(1)).toBe('lun');
    setLanguage('en');
    expect(timeLabel(17)).toBe('5 pm');
    expect(weekdayName(0)).toBe('Sunday');
  });
});

describe('who cooks', () => {
  const map: CookMap = {
    '2026-12-14': { date: '2026-12-14', cook: { kind: 'me' }, recipeTitle: 'Tacos', updatedAt: '', dirty: false },
    '2026-12-15': { date: '2026-12-15', cook: { kind: 'person', id: 'p1' }, recipeTitle: 'Soup', updatedAt: '', dirty: false },
  };
  test('names, tonight and reminders', () => {
    setLanguage('es');
    expect(cookOptions([], [], undefined)[0].name).toBe('Yo');
    expect(tonightLine(map, '2026-12-14', undefined, [], undefined)).toBe('Esta noche cocinas Tacos');
    expect(tonightLine(map, '2026-12-15', undefined, [], undefined)).toBe('Esta noche: Alguien cocina Soup');
    expect(cookReminderText('Tacos', 2)).toEqual({ title: 'Mañana te toca cocinar', body: 'Mañana cocinas Tacos. Ingredientes que faltan: 2' });
    expect(cookReminderText('Tacos', 0).body).toBe('Mañana cocinas Tacos. Tienes todo lo que necesitas.');
  });

  test('breakfast and lunch', () => {
    setLanguage('es');
    const day: CookMap = {
      '2026-12-14:breakfast': { date: '2026-12-14', meal: 'breakfast', cook: { kind: 'me' }, recipeTitle: 'Panqueques', updatedAt: '', dirty: false },
      '2026-12-14:lunch': { date: '2026-12-14', meal: 'lunch', cook: { kind: 'person', id: 'p1' }, recipeTitle: 'Sopa', updatedAt: '', dirty: false },
    };
    expect(mealLine(day, '2026-12-14', 'breakfast', undefined, [], undefined)).toBe('Hoy cocinas Panqueques para el desayuno');
    expect(mealLine(day, '2026-12-14', 'lunch', undefined, [], undefined)).toBe('Comida: Alguien cocina Sopa');
    expect(mealsReminderText([{ title: 'Chili' }, { meal: 'breakfast', title: 'Panqueques' }], 1).body).toBe(
      'Mañana cocinas Panqueques para el desayuno y Chili para la cena. Ingredientes que faltan: 1',
    );
    expect(summaryLine({ ...summary, meals: true, goingOff: [] })).toBe('5 platos listos con lo que tienes; 4 cosas por comprar');
    expect(reminderText({ ...summary, meals: true, readyDinners: 1, toBuy: 0, goingOff: [] }).body).toBe(
      '1 plato listo con lo que tienes. Toca para planear tus platos.',
    );
  });
});

describe('versions, swaps and cost', () => {
  test('version changes', () => {
    setLanguage('es');
    const lighter = makeVariant(recipe, 'lighter');
    expect(lighter.changes).toContain('Arroz de coliflor (o mitad arroz, mitad coliflor)');
    expect(lighter.changes).toContain('Usa más o menos la mitad de cheese');
    const hearty = makeVariant(recipe, 'hearty');
    expect(hearty.changes).toContain('Usa el doble de chicken para más proteína');
    // The stored title stays English (remix strips these suffixes).
    expect(lighter.recipe.title).toBe('Chicken and rice (lighter)');
  });
  test('swaps', () => {
    setLanguage('es');
    const sw = SWAPS.find((s) => s.id === 'buttermilk-milk-lemon')!;
    expect(sw.ratio).toBe('1 taza de leche + 1 cda de jugo de limón (como ½ limón) por taza');
    expect(sw.note).toBe('Revuelve y deja reposar 5 minutos para que espese.');
    expect(haveLabel(sw)).toBe('tienes ambos');
    expect(SWAPS.find((s) => s.id === 'basil-dried')!.note).toBe('Agrega las hierbas secas al principio para que se suavicen.');
    setLanguage('en');
    expect(sw.note).toBe('Stir and let it sit 5 minutes to thicken.');
  });
  test('cost', () => {
    setLanguage('es');
    expect(costLabel(recipe)).toMatch(/^≈\$\d+\.\d\d por porción$/);
    expect(savingsExplainer()).toContain('Lo cociné');
  });
  test('cook mode for a quick idea', () => {
    setLanguage('es');
    expect(cookSteps({ ...recipe, kind: 'assembly', steps: [] })).toEqual([
      { title: 'Ármalo', text: 'Junta los ingredientes a tu manera y disfruta.' },
    ]);
  });
});
