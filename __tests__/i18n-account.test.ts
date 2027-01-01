// Account area in Spanish: household, sharing, setup, plan/billing, invites and
// share text (src/i18n/locales/account.ts, nav.ts). English stays as it was.

import { setLanguage, t } from '../src/i18n';
import { sharingSummary, SHARE_OPTIONS } from '../src/domain/sharing';
import { cookingForLabel, portionLabel, portionSummary, PORTIONS, type Member } from '../src/domain/household';
import { choiceLabel, setupSteps } from '../src/domain/firstRun';
import { bonusLine, inviteCountsLine, inviteMessage } from '../src/domain/referral';
import { aiRequestsLeft } from '../src/domain/quota';
import { checkoutReturnMessage, formatPrice, paidPerks, DEFAULT_LIMITS, summarizePlan, upgradeLabel, yearlySavings } from '../src/domain/plan';
import { recipeAsText, shareContentFor } from '../src/domain/shareLink';
import type { Recipe } from '../src/domain/types';

afterEach(() => setLanguage('en'));

const members: Member[] = [
  { userId: 'me', displayName: 'Jay', allergies: [], mild: false, hasAccount: true },
  { userId: 'kai', displayName: '', allergies: [], mild: false, hasAccount: true },
];

test('sharing: labels and the summary follow the language', () => {
  expect(sharingSummary(undefined)).toBe('Sharing my food, shopping list, saved recipes and food history');
  setLanguage('es');
  expect(SHARE_OPTIONS[0].label).toBe('Mi comida');
  expect(sharingSummary(undefined)).toBe('Compartes tu comida, la lista de compras, las recetas guardadas y el historial de comida');
  expect(sharingSummary({ food: false, shopping: false, recipes: false, history: false })).toBe('No compartes nada');
  expect(sharingSummary({ bookmarks: true })).toBe('Compartes todo');
});

test('household: portions, the table summary and "cooking for"', () => {
  setLanguage('es');
  expect(PORTIONS.map((p) => p.label)).toEqual([
    'Adulto pequeño',
    'Adulto',
    'Adulto grande',
    'Adulto muy grande',
    'Adolescente',
    'Niño',
    'Niño pequeño',
  ]);
  expect(portionLabel('small')).toBe('Niño pequeño');
  expect(portionSummary(['adult', 'child', 'adult', 'small', 'small'])).toBe('2 adultos, 1 niño, 2 niños pequeños');
  expect(cookingForLabel('me', members)).toBe('Solo yo');
  expect(cookingForLabel('everyone', members)).toBe('Todos');
  // A member without a name is "alguien".
  expect(cookingForLabel(['kai'], members, 'me')).toBe('Yo + alguien');
});

test('setup: step names and choice chips (values stay English)', () => {
  expect(setupSteps()).toEqual(['Staples', 'Allergies & dislikes', 'Add food', 'Done']);
  expect(choiceLabel('olive oil')).toBe('olive oil');
  setLanguage('es');
  expect(setupSteps()[0]).toBe('Básicos');
  expect(choiceLabel('olive oil')).toBe('aceite de oliva');
  expect(choiceLabel('dairy')).toBe('lácteos');
  // Something typed by hand shows as typed.
  expect(choiceLabel('kiwi')).toBe('kiwi');
});

test('plan and billing', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  setLanguage('es');
  expect(paidPerks(DEFAULT_LIMITS)[0]).toBe('15 solicitudes de IA al día (gratis: 3)');
  expect(paidPerks(DEFAULT_LIMITS)[1]).toBe('10 búsquedas en sitios de recetas al mes (gratis: 2)');
  expect(paidPerks(DEFAULT_LIMITS, 'family')[0]).toBe('30 solicitudes de IA al día, compartidas (gratis: 3 por persona)');
  expect(upgradeLabel(0, 'yearly', 'family')).toBe('Obtener el plan Familiar (anual)');
  expect(summarizePlan({ plan: null, limits: DEFAULT_LIMITS, usage: [], billing: null, now }).usage[0].label).toBe('Solicitudes de IA');
  expect(checkoutReturnMessage('cancelled')?.text).toBe('Se canceló el pago. No se te cobró nada.');
  expect(upgradeLabel(7, 'monthly')).toBe('Empezar prueba gratis de 7 días');
  expect(upgradeLabel(0, 'yearly')).toBe('Mejorar (anual)');
  expect(yearlySavings(5, 50)).toBe('2 meses gratis');
  expect(yearlySavings(10, 100)).toBe('2 meses gratis');
  expect(yearlySavings(10, 110)).toBe('1 mes gratis');
  // Currency formatting is unchanged; only the interval words are Spanish.
  expect(formatPrice({ amount: 399, currency: 'usd', interval: 'month', intervalCount: 1 })).toBe('$3.99/mes');
  expect(formatPrice({ amount: 1000, currency: 'usd', interval: 'month', intervalCount: 3 })).toBe('$10 cada 3 meses');
  const s = summarizePlan({
    plan: { plan: 'paid', paid_until: null },
    limits: DEFAULT_LIMITS,
    usage: [],
    billing: { subscription_status: 'active', current_period_end: '2027-01-14T00:00:00Z', cancel_at_period_end: false },
    now,
  } as Parameters<typeof summarizePlan>[0]);
  expect(s.billingNote).toMatch(/^Se renueva el 14 (de )?ene/);
});

test('invites and the AI quota', () => {
  setLanguage('es');
  expect(inviteMessage('https://x.test/i/abc', 7)).toContain('una semana gratis');
  expect(inviteMessage('https://x.test/i/abc', 7)).toMatch(/: https:\/\/x\.test\/i\/abc$/);
  expect(inviteCountsLine(0, 0)).toBe('Todavía no se ha unido ningún amigo.');
  expect(inviteCountsLine(2, 1)).toBe('Se unieron 2 amigos · 1 semana gratis ganada');
  expect(bonusLine('2026-12-20T00:00:00Z', new Date('2026-12-14T00:00:00Z'))).toMatch(/^Semana gratis por invitar a un amigo: hasta el 20/);
  expect(aiRequestsLeft({ used: 4, limit: 20 })).toBe('Te quedan 16 de 20 solicitudes de IA hoy.');
});

test('shared recipe text: the frame is Spanish, the recipe stays as written', () => {
  const r = {
    id: 'user-1',
    title: 'Egg fried rice',
    minutes: 15,
    servings: 1,
    kind: 'cook',
    tags: [],
    source: 'user',
    ingredients: [{ name: 'rice', use: 'some', amount: '2 cups' }, { name: 'scallion', use: 'some', optional: true }],
    steps: ['Fry it.', 'Eat it.'],
  } as unknown as Recipe;
  setLanguage('es');
  const text = recipeAsText(r, { origin: 'https://x.example' });
  expect(text).toContain('Egg fried rice\n15 min · 1 porción');
  expect(text).toContain('Ingredientes\n• 2 cups rice\n• scallion (opcional)');
  expect(text).toContain('Pasos\n1. Fry it.');
  expect(text).toContain('Compartida desde Already Dinner');
  const bank = { ...r, id: 'egg-fried-rice', source: 'bank' } as Recipe;
  expect(shareContentFor(bank, { origin: 'https://x.example' }).message).toBe('Egg fried rice, una receta en Already Dinner: https://x.example/r/egg-fried-rice');
});

test('navigation titles', () => {
  setLanguage('es');
  expect(t('nav.tabs.tonight')).toBe('Esta noche');
  expect(t('nav.tabs.taste')).toBe('Gustos');
  expect(t('nav.sidebar.tasteSettings')).toBe('Gustos y ajustes');
  expect(t('nav.sidebar.members', { count: 3 })).toBe('3 miembros');
});
