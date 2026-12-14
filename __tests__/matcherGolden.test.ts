// Golden test for the Tonight ranking and the week planner: a fixed sample of the
// real recipe bank (support/bankPerfSample.json), a fixed fridge, profile and dates.
// Any change to which recipes are suggested, their order, scores or reasons, or to the
// plans, shows up here. Speed work must leave the snapshot untouched.

import { suggest, unlockSuggestions } from '../src/domain/matcher';
import { planWeek, type WeekPlanOptions } from '../src/domain/weekPlan';
import { versionsByMain, withVersions } from '../src/domain/bankVersions';
import { planMealPrep } from '../src/domain/mealPrep';
import { BUILTIN_RECIPES } from '../src/data/recipes';
import { setLanguage } from '../src/i18n';
import type { Filters, Profile, Recipe, Suggestion } from '../src/domain/types';
import sample from './support/bankPerfSample.json';
import { fridge, profile, ratings, START } from './support/perfScenario';

const bank = sample as unknown as Recipe[];
const mains = [...bank.filter((r) => !r.variantOf), ...BUILTIN_RECIPES];
const versions = versionsByMain(bank.filter((r) => r.variantOf));

const brief = (s: Suggestion[]) =>
  s.map((x) => ({ id: x.recipe.id, score: x.score, have: x.have, missing: x.missing, usesExpiring: x.usesExpiring, reasons: x.reasons }));

const plain: Profile = { ...profile, allergies: [], cookingForPrefs: undefined, dislikes: [], likes: [] };
const budget: Profile = { ...profile, budget: { on: true, weekly: 80 } };
const later = new Date('2026-12-13T09:00:00');

const SUGGEST: [string, Filters, Profile?, Date?][] = [
  ['tonight', { canBuy: 1 }],
  ['have everything', { canBuy: 0 }],
  ['30 minutes, buy 2', { canBuy: 2, maxMinutes: 30 }],
  ['3 ingredients', { canBuy: 1, maxIngredients: 3 }],
  ['exactly +1, dinner', { canBuy: 1, exactBuy: true, types: ['dinner'] }],
  ['high protein, 20 minutes', { canBuy: 3, maxMinutes: 20, types: ['high-protein'] }],
  ['vegetarian soup', { canBuy: 3, types: ['vegetarian', 'soup'] }],
  ['budget mode', { canBuy: 2 }, budget],
  ['no allergies or table', { canBuy: 1 }, plain],
  ['three days on', { canBuy: 1 }, profile, later],
];

const PLANS: [string, Omit<WeekPlanOptions, 'versions'>, Profile?][] = [
  ['week', { days: 7, canBuy: 1 }],
  ['week, buy nothing', { days: 7, canBuy: 0 }],
  ['30-minute high protein', { days: 7, canBuy: 1, maxMinutes: 30, types: ['high-protein'] }],
  ['soup runs out', { days: 7, canBuy: 2, types: ['soup'] }],
  ['air fryer', { days: 7, canBuy: 2, gear: ['air-fryer'] }],
  [
    'nights off, fixed and avoided',
    { days: 5, canBuy: 1, skip: ['2026-12-11'], fixed: { '2026-12-12': 'beef-tacos', '2026-12-13': mains[3].id }, avoid: [mains[10].id] },
  ],
  ['budget, two weeks', { days: 14, canBuy: 2 }, budget],
];

describe.each(['en', 'es'] as const)('golden ranking (%s)', (lang) => {
  beforeAll(() => setLanguage(lang));
  afterAll(() => setLanguage('en'));

  it.each(SUGGEST)('suggest: %s', (_name, filters, p = profile, today = START) => {
    const pool = withVersions(mains, versions, filters);
    expect(brief(suggest(pool, fridge(), p, ratings, filters, today))).toMatchSnapshot();
  });

  it.each(PLANS)('planWeek: %s', (_name, opts, p = profile) => {
    expect(planWeek(mains, fridge(), p, ratings, { ...opts, versions }, START)).toMatchSnapshot();
  });

  it('unlock suggestions', () => {
    expect(unlockSuggestions(mains, fridge(), profile, START).slice(0, 25)).toMatchSnapshot();
  });

  it('meal prep', () => {
    const prep = planMealPrep(mains, fridge(), profile, ratings, { dishes: 3, batches: 2, canBuy: 1 }, START);
    expect({ ...prep, picks: brief(prep.picks) }).toMatchSnapshot();
  });
});
