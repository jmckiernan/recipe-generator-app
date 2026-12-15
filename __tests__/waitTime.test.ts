import { readyMinutes, startDayBefore, waitAhead, waitPhrase } from '../src/domain/waitTime';
import { minutesLabel } from '../src/domain/userRecipe';
import { suggest } from '../src/domain/matcher';
import { pickVersion, versionLinks } from '../src/domain/bankVersions';
import { RULES, sortEntries } from '../src/domain/collections';
import type { Profile, Recipe } from '../src/domain/types';

const r = (steps: string[], minutes = 10, extra: Partial<Recipe> = {}): Recipe => ({
  id: extra.id ?? steps[0].slice(0, 20),
  title: 'Test',
  minutes,
  kind: 'recipe',
  tags: [],
  ingredients: [{ name: 'banana', use: 'all' }],
  steps,
  ...extra,
});

const w = (step: string, minutes = 10) => waitAhead(r([step], minutes));

describe('waitAhead finds long waits', () => {
  test.each([
    ['Pour the base into the pint and freeze on a level surface for 24 hours.', 'freeze', 24],
    ['Set the pint on a level surface in the freezer for 24 hours.', 'freeze', 24],
    ['Freeze first: this recipe needs 24 hours.', 'freeze', 24],
    ['Cover and refrigerate at least 4 hours, until set.', 'chill', 4],
    ['Chill at least 4 hours.', 'chill', 4],
    ['Soak the dried chickpeas in cold water for 8-12 hours.', 'soak', 8],
    ['Ahead of time: soak the chickpeas 8 hours, then drain.', 'soak', 8],
    ['Cover and let rise in a warm spot 1½-2 hours.', 'rise', 1.5],
    ['Let rise 1 hour.', 'rise', 1],
    ['Marinate in the fridge for 4 hours.', 'marinate', 4],
    ['Pour into molds and freeze until solid, at least 6 hours.', 'freeze', 6],
  ])('%s', (step, kind, hours) => {
    expect(w(step)).toMatchObject({ kind, hours });
  });

  test('overnight with no number counts as 8 hours', () => {
    expect(w('Cover and refrigerate overnight.')).toEqual({ kind: 'chill', hours: 8, overnight: true });
    expect(w('Soak the beans overnight.')).toMatchObject({ kind: 'soak', overnight: true });
    expect(w('Leave overnight.')).toMatchObject({ kind: 'overnight', hours: 8 });
  });

  test('"at least 6 hours or overnight" takes the shorter time and says overnight', () => {
    expect(w('Seal and refrigerate at least 6 hours or overnight (up to 4 days).')).toEqual({ kind: 'chill', hours: 6, overnight: true });
  });

  test('the longest wait in the recipe wins', () => {
    expect(waitAhead(r(['Chill 1 hour.', 'Freeze 24 hours.']))?.hours).toBe(24);
  });
});

describe('waitAhead ignores what is not a required wait', () => {
  test.each([
    'Chill 10 minutes.',
    'Let rest 5 minutes before slicing.',
    'Freeze for 15 minutes, until firm.',
    'Store in the fridge up to 3 days.',
    'Keeps frozen 1 month.',
    'Refrigerate leftovers within 2 hours.',
    'Serve right away, or chill up to 4 hours.',
    'Serve right away or chill 1 hour for a colder soup.',
    'Chill in the fridge for 5 minutes, or up to 24 hours covered.',
    'Marinate 15 minutes at room temperature, or up to 8 hours in the fridge.',
    'Freeze 10 minutes (or chill in the fridge 1 hour) until set.',
    'Let them soak 10 minutes (or soak in cold water overnight and skip this wait).',
    'Make sure the edamame is thawed (leave in the fridge overnight or in cool water for 10 minutes, then drain).',
    'Set the dehydrator to 135°F and dry for 6 to 8 hours.',
    'Bake for 2 hours, until tender.',
    'Simmer 3 hours.',
    'Store-bought crust works; refrigerate 30 minutes.',
    'Mix and serve.',
  ])('%s', (step) => {
    expect(w(step)).toBeNull();
  });

  test('an optional longer wait is not the wait', () => {
    expect(w('Cover and refrigerate at least 2 hours (overnight is even better).')).toEqual({ kind: 'chill', hours: 2, overnight: false });
    expect(w('Cover with warm tap water and soak 30 minutes (longer, even overnight, if you have time).')).toBeNull();
    expect(w('Soak the beans 8 hours if you have time, then drain.')).toBeNull();
    expect(w('Refrigerate overnight if you can, then serve.')).toBeNull();
    expect(w('Refrigerate at least 1 hour, up to overnight.')).toEqual({ kind: 'chill', hours: 1, overnight: false });
    expect(w('Refrigerate at least 3 hours, up to overnight, flipping the bag once if you can.')).toEqual({ kind: 'chill', hours: 3, overnight: false });
    // "If you can" about something else leaves the wait alone.
    expect(w('Refrigerate overnight, flipping the bag once if you can.')).toEqual({ kind: 'chill', hours: 8, overnight: true });
  });

  test('a time limit is not a wait', () => {
    const eggs =
      'Refrigerate at least 6 hours, up to 24 hours; much longer and the whites turn rubbery. Remove the eggs from the marinade after 24 hours and keep chilled up to 3 days.';
    expect(w(eggs)).toEqual({ kind: 'chill', hours: 6, overnight: false });
    expect(w('Take the pork out of the brine after 12 hours.')).toBeNull();
  });

  test('a wait already counted in minutes is not extra', () => {
    expect(w('Refrigerate at least 4 hours, until set.', 250)).toBeNull();
    expect(w('Refrigerate at least 4 hours, until set.', 30)).not.toBeNull();
  });
});

describe('labels and ready time', () => {
  test('waitPhrase', () => {
    expect(waitPhrase({ kind: 'freeze', hours: 24, overnight: false })).toBe('freeze 24 h');
    expect(waitPhrase({ kind: 'rise', hours: 1.5, overnight: false })).toBe('rise 1½ h');
    expect(waitPhrase({ kind: 'chill', hours: 6, overnight: true })).toBe('chill overnight');
  });

  test('minutesLabel adds the wait', () => {
    expect(minutesLabel(r(['Freeze on a level surface for 24 hours.']))).toBe('10 min + freeze 24 h');
    expect(minutesLabel(r(['Refrigerate overnight.']))).toBe('10 min + chill overnight');
    expect(minutesLabel(r(['Mix.']))).toBe('10 min');
    expect(minutesLabel({ minutes: 10 })).toBe('10 min');
  });

  test('readyMinutes and startDayBefore', () => {
    expect(readyMinutes(r(['Freeze 24 hours.']))).toBe(10 + 24 * 60);
    expect(readyMinutes(r(['Mix.']))).toBe(10);
    expect(startDayBefore(waitAhead(r(['Freeze 24 hours.'])))).toBe(true);
    expect(startDayBefore(waitAhead(r(['Let rise 1 hour.'])))).toBe(false);
    expect(startDayBefore(null)).toBe(false);
  });
});

describe('the app treats long waits as not quick', () => {
  const creami = r(['Blend the base.', 'Freeze on a level surface for 24 hours.', 'Spin on Ice Cream.'], 10, { id: 'creami', title: 'Creami pint' });
  const toast = r(['Toast the bread and top with banana.'], 10, { id: 'toast', title: 'Banana toast' });
  const profile: Profile = {
    allergies: [],
    staples: [],
    expiryWarnDays: 2,
    likes: [],
    dislikes: [],
    cuisines: [],
  } as unknown as Profile;
  const inv = [{ id: '1', name: 'banana', category: 'produce', location: 'fridge', addedAt: '2026-12-01', expiresAt: '2026-12-30', qtyLevel: 'full' }] as never;
  const today = new Date('2026-12-14T12:00:00');

  test('Tonight time filter leaves it out', () => {
    const s = suggest([creami, toast], inv, profile, [], { canBuy: 0, maxMinutes: 15 }, today);
    expect(s.map((x) => x.recipe.id)).toEqual(['toast']);
  });

  test('with no time filter it ranks lower and says to start the day before', () => {
    const s = suggest([creami, toast], inv, profile, [], { canBuy: 0 }, today);
    expect(s.map((x) => x.recipe.id)).toEqual(['toast', 'creami']);
    const c = s.find((x) => x.recipe.id === 'creami')!;
    expect(c.reasons).toContain('Start the day before: freeze 24 h');
    expect(c.reasons.some((x) => x.startsWith('Ready in'))).toBe(false);
  });

  test('"Weeknight in 20" and the quickest sort', () => {
    const rule = RULES.find((x) => x.id === 'weeknight-20')!;
    expect(rule.test(creami)).toBe(false);
    expect(rule.test(toast)).toBe(true);
    const entries = [creami, toast].map((recipe) => ({ recipe, canMake: true, missing: [] }));
    expect(sortEntries(entries as never, 'quickest').map((e) => e.recipe.id)).toEqual(['toast', 'creami']);
  });

  test('a bank quick version that still freezes 24 hours does not fit a 20-minute filter', () => {
    const main = r(['Cook 40 minutes.'], 45, { id: 'dish' });
    const quick = r(['Freeze 24 hours.'], 10, { id: 'dish-quick' });
    expect(pickVersion(main, { quick }, { maxMinutes: 20 }).id).toBe('dish');
    expect(versionLinks(main, { quick })[1].label).toBe('20-minute · 10 min + freeze 24 h');
  });
});
