// Cooks for breakfast and lunch: one assignment per day and meal, fair rotation per
// meal, Tonight's lines, one reminder a day naming every meal, and the second sync
// table (meal_plan_daytime_cooks) next to the dinners' meal_plan_cooks.

import {
  applyRemote,
  cookOn,
  cookOptions,
  cookReminderOf,
  desiredCookReminders,
  fromWire,
  markClean,
  mealLine,
  mealsReminderText,
  rotateCooks,
  rotationCandidates,
  setCook,
  slotKey,
  tonightLine,
  toWire,
  type CookMap,
  type CookWireRow,
  type PlanNight,
  type ReminderNight,
} from '../src/domain/mealCooks';
import { cookSyncRunner, cookTable, CookTableMissing, sessionMemo, syncCooks, type CookRemote, type CookStore, type CookStoreState } from '../src/sync/cookSync';
import type { Member } from '../src/domain/household';
import { EPOCH } from '../src/sync/engine';

const ME = 'user-me';
const members: Member[] = [
  { userId: ME, displayName: 'Jo', allergies: [] },
  { userId: 'user-sam', displayName: 'Sam', allergies: [] },
];
const NOW = new Date('2026-12-13T10:00:00');
const sam = { kind: 'member' as const, id: 'user-sam' };
const me = { kind: 'me' as const };

describe('one cook per day and meal', () => {
  test('dinner keeps the bare date; breakfast and lunch add the meal', () => {
    expect(slotKey('2026-12-14')).toBe('2026-12-14');
    expect(slotKey('2026-12-14', 'dinner')).toBe('2026-12-14');
    expect(slotKey('2026-12-14', 'breakfast')).toBe('2026-12-14:breakfast');
    expect(slotKey('2026-12-14', 'lunch')).toBe('2026-12-14:lunch');
  });

  test('breakfast, lunch and dinner on one day are separate', () => {
    let m: CookMap = {};
    m = setCook(m, '2026-12-14', sam, { cookName: 'Sam', recipeTitle: 'Chili' }, NOW);
    m = setCook(m, { date: '2026-12-14', meal: 'breakfast' }, me, { recipeTitle: 'Pancakes' }, NOW);
    m = setCook(m, { date: '2026-12-14', meal: 'lunch' }, sam, { cookName: 'Sam', recipeTitle: 'Soup' }, NOW);
    expect(Object.keys(m).sort()).toEqual(['2026-12-14', '2026-12-14:breakfast', '2026-12-14:lunch']);
    expect(m['2026-12-14']).not.toHaveProperty('meal');
    expect(m['2026-12-14:breakfast']).toMatchObject({ date: '2026-12-14', meal: 'breakfast', cook: me, recipeTitle: 'Pancakes', dirty: true });
    expect(cookOn(m, { date: '2026-12-14', meal: 'lunch' })).toEqual(sam);
    expect(cookOn(m, { date: '2026-12-14', meal: 'dinner' })).toEqual(sam);
    expect(cookOn(m, '2026-12-14')).toEqual(sam);
    // Back to Anyone for lunch only.
    m = setCook(m, { date: '2026-12-14', meal: 'lunch' }, null, {}, NOW);
    expect(cookOn(m, { date: '2026-12-14', meal: 'lunch' })).toBeNull();
    expect(cookOn(m, { date: '2026-12-14', meal: 'breakfast' })).toEqual(me);
    expect(cookOn(m, '2026-12-14')).toEqual(sam);
  });

  test('rotation shares each meal fairly, and the meals overall', () => {
    const cands = rotationCandidates(cookOptions(members, [], ME));
    const nights: PlanNight[] = [];
    for (const date of ['2026-12-14', '2026-12-15', '2026-12-16']) {
      nights.push({ date, meal: 'dinner', recipeId: `d-${date}`, title: 'Dinner' });
      nights.push({ date, meal: 'breakfast', recipeId: `b-${date}`, title: 'Breakfast' });
    }
    // Leftovers (nothing to cook) and meals off get no cook.
    nights.push({ date: '2026-12-15', meal: 'lunch', title: 'Leftovers' });
    nights.push({ date: '2026-12-16', meal: 'lunch', recipeId: 'soup', title: 'Soup', off: true });
    const m = rotateCooks(nights, {}, cands, ME, NOW);
    expect(Object.keys(m)).toHaveLength(6);
    const who = (meal: 'breakfast' | 'dinner') =>
      ['2026-12-14', '2026-12-15', '2026-12-16'].map((date) => (cookOn(m, { date, meal })?.kind === 'me' ? 'Jo' : 'Sam'));
    expect(who('breakfast')).toEqual(['Jo', 'Sam', 'Sam']);
    expect(who('dinner')).toEqual(['Sam', 'Jo', 'Jo']);
    expect(m['2026-12-14:breakfast'].recipeId).toBe('b-2026-12-14');
  });

  test("rotation counts what's already assigned, per meal", () => {
    const cands = rotationCandidates(cookOptions(members, [], ME));
    let m: CookMap = {};
    m = setCook(m, { date: '2026-12-14', meal: 'breakfast' }, me, {}, NOW);
    m = setCook(m, { date: '2026-12-15', meal: 'breakfast' }, me, {}, NOW);
    const next = rotateCooks(
      [
        { date: '2026-12-14', meal: 'breakfast', recipeId: 'a' },
        { date: '2026-12-15', meal: 'breakfast', recipeId: 'b' },
        { date: '2026-12-16', meal: 'breakfast', recipeId: 'c' },
      ],
      m,
      cands,
      ME,
      NOW,
    );
    expect(cookOn(next, { date: '2026-12-16', meal: 'breakfast' })).toEqual(sam);
  });
});

describe("Tonight's lines", () => {
  const opts = cookOptions(members, [], ME);
  let m: CookMap = {};
  m = setCook(m, { date: '2026-12-13', meal: 'breakfast' }, me, { recipeTitle: 'Pancakes' }, NOW);
  m = setCook(m, { date: '2026-12-13', meal: 'lunch' }, sam, { cookName: 'Sam', recipeTitle: 'Soup' }, NOW);
  m = setCook(m, '2026-12-13', sam, { cookName: 'Sam', recipeTitle: 'Chili' }, NOW);

  test('each meal says whose it is', () => {
    expect(mealLine(m, '2026-12-13', 'breakfast', undefined, opts, ME)).toBe("You're cooking Pancakes for breakfast");
    expect(mealLine(m, '2026-12-13', 'lunch', undefined, opts, ME)).toBe('Lunch: Sam is cooking Soup');
    expect(mealLine(m, '2026-12-13', 'lunch', 'Tomato soup', opts, ME)).toBe('Lunch: Sam is cooking Tomato soup');
    expect(mealLine(m, '2026-12-13', 'dinner', undefined, opts, ME)).toBe('Tonight: Sam is cooking Chili');
    expect(tonightLine(m, '2026-12-13', undefined, opts, ME)).toBe('Tonight: Sam is cooking Chili');
    expect(mealLine(m, '2026-12-13', 'lunch', undefined, opts, 'user-sam')).toBe("You're cooking Soup for lunch");
  });

  test('no cook, no line', () => {
    expect(mealLine(m, '2026-12-14', 'breakfast', 'Oats', opts, ME)).toBeNull();
  });
});

describe('one reminder a day for every meal you cook', () => {
  const settings = cookReminderOf({});
  let m: CookMap = {};
  m = setCook(m, { date: '2026-12-14', meal: 'breakfast' }, me, {}, NOW);
  m = setCook(m, { date: '2026-12-14', meal: 'lunch' }, sam, {}, NOW);
  m = setCook(m, '2026-12-14', me, {}, NOW);
  m = setCook(m, { date: '2026-12-15', meal: 'lunch' }, me, { recipeTitle: 'Soup' }, NOW);
  m = setCook(m, { date: '2026-12-16', meal: 'lunch' }, me, {}, NOW);
  m = setCook(m, { date: '2026-12-17', meal: 'breakfast' }, me, {}, NOW);

  test('breakfast and dinner the same day: one reminder naming both, missing added up', () => {
    const r = desiredCookReminders({
      nights: [
        { date: '2026-12-14', title: 'Chili', missing: 2 },
        { date: '2026-12-14', meal: 'lunch', title: 'Soup', missing: 4 },
        { date: '2026-12-14', meal: 'breakfast', title: 'Pancakes', missing: 1 },
      ],
      map: m,
      myUserId: ME,
      settings,
      now: NOW,
    });
    expect(r).toHaveLength(1);
    expect(r[0].id).toBe('cook-reminder-2026-12-14');
    expect(r[0].at).toEqual(new Date('2026-12-13T18:00:00'));
    expect(r[0].body).toBe("You're cooking Pancakes for breakfast and Chili for dinner tomorrow. Ingredients missing: 3");
  });

  test('a lunch alone says lunch; one planned elsewhere uses its saved title; leftovers and skipped meals stay quiet', () => {
    const r = desiredCookReminders({
      nights: [
        { date: '2026-12-15', meal: 'lunch' },
        { date: '2026-12-16', meal: 'lunch', title: 'Leftovers', off: true },
        { date: '2026-12-17', meal: 'breakfast', title: 'Oats', missing: 0 },
      ],
      map: m,
      myUserId: ME,
      settings,
      now: NOW,
    });
    expect(r.map((x) => x.date)).toEqual(['2026-12-15', '2026-12-17']);
    expect(r[0].body).toBe("You're cooking Soup for lunch tomorrow.");
    expect(r[1].body).toBe("You're cooking Oats for breakfast tomorrow. You have everything you need.");
  });

  test('dinner alone reads as it always has; meals come in meal order', () => {
    expect(mealsReminderText([{ title: 'Chili' }], 0).body).toBe("You're cooking Chili tomorrow. You have everything you need.");
    expect(mealsReminderText([{ meal: 'lunch', title: 'Soup' }, { meal: 'breakfast', title: 'Oats' }]).body).toBe(
      "You're cooking Oats for breakfast and Soup for lunch tomorrow.",
    );
  });

  test('someone without an account gets their own reminder that day, naming all their meals', () => {
    const mia = { kind: 'person' as const, id: 'p-mia' };
    let k: CookMap = {};
    k = setCook(k, { date: '2026-12-14', meal: 'breakfast' }, me, {}, NOW);
    k = setCook(k, { date: '2026-12-14', meal: 'lunch' }, mia, { cookName: 'Mia' }, NOW);
    k = setCook(k, '2026-12-14', mia, { cookName: 'Mia' }, NOW);
    const nights: ReminderNight[] = [
      { date: '2026-12-14', meal: 'breakfast', title: 'Pancakes', missing: 1 },
      { date: '2026-12-14', meal: 'lunch', title: 'Soup', missing: 0 },
      { date: '2026-12-14', title: 'Chili', missing: 2 },
    ];
    const r = desiredCookReminders({ nights, map: k, myUserId: ME, settings, now: NOW });
    // Yours first, with the plain id; theirs adds the person.
    expect(r.map((x) => x.id)).toEqual(['cook-reminder-2026-12-14', 'cook-reminder-2026-12-14-p-mia']);
    expect(r[0].body).toBe("You're cooking Pancakes for breakfast tomorrow. Ingredients missing: 1");
    expect(r[1].title).toBe('Mia is cooking tomorrow');
    expect(r[1].body).toBe('Mia is cooking Soup for lunch and Chili for dinner tomorrow. Ingredients missing: 2');
    // "Also remind me when someone without an account is cooking" off: only yours.
    const off = desiredCookReminders({ nights, map: k, myUserId: ME, settings: { ...settings, people: false }, now: NOW });
    expect(off.map((x) => x.id)).toEqual(['cook-reminder-2026-12-14']);
  });
});

describe('breakfast and lunch on the wire', () => {
  test('rows carry the meal; dinner rows look as before', () => {
    let m: CookMap = {};
    m = setCook(m, { date: '2026-12-14', meal: 'lunch' }, me, { recipeTitle: 'Soup' }, NOW);
    m = setCook(m, '2026-12-14', sam, { cookName: 'Sam', recipeTitle: 'Chili' }, NOW);
    const lunch = toWire(m['2026-12-14:lunch'], 'h1', ME)!;
    const dinner = toWire(m['2026-12-14'], 'h1', ME)!;
    expect(lunch).toMatchObject({ household_id: 'h1', plan_date: '2026-12-14', meal: 'lunch', cook_kind: 'member', cook_id: ME, recipe_title: 'Soup' });
    expect(dinner).not.toHaveProperty('meal');
    expect(fromWire({ ...lunch, updated_at: '2026-12-13T10:00:01Z' })).toMatchObject({ date: '2026-12-14', meal: 'lunch' });
  });

  test("another member's breakfast and dinner for the same day both arrive", () => {
    const rows: CookWireRow[] = [
      { household_id: 'h1', plan_date: '2026-12-14', meal: 'breakfast', cook_kind: 'member', cook_id: 'user-sam', cook_name: 'Sam', deleted: false, updated_at: '2026-12-13T10:00:01Z' },
      { household_id: 'h1', plan_date: '2026-12-14', cook_kind: 'member', cook_id: ME, deleted: false, updated_at: '2026-12-13T10:00:02Z' },
    ];
    const { map, changed } = applyRemote({}, rows);
    expect(changed).toBe(2);
    expect(map['2026-12-14:breakfast']).toMatchObject({ meal: 'breakfast', cook: sam, dirty: false });
    expect(map['2026-12-14']).toMatchObject({ cook: { kind: 'member', id: ME } });
    expect(map['2026-12-14']).not.toHaveProperty('meal');
  });

  test('markClean tells meals apart', () => {
    let m: CookMap = {};
    m = setCook(m, { date: '2026-12-14', meal: 'lunch' }, me, {}, NOW);
    m = setCook(m, '2026-12-14', me, {}, NOW);
    const cleaned = markClean(m, [{ date: '2026-12-14', meal: 'lunch', updatedAt: m['2026-12-14:lunch'].updatedAt }]);
    expect(cleaned['2026-12-14:lunch'].dirty).toBe(false);
    expect(cleaned['2026-12-14'].dirty).toBe(true);
  });
});

describe('two tables: dinners and breakfasts/lunches', () => {
  function memStore(initial: Partial<CookStoreState> = {}): CookStore & { state: CookStoreState } {
    const s = { state: { map: {}, cursor: EPOCH, ...initial } as CookStoreState } as CookStore & { state: CookStoreState };
    s.load = async () => JSON.parse(JSON.stringify(s.state));
    s.save = async (next) => {
      s.state = JSON.parse(JSON.stringify(next));
    };
    return s;
  }
  /** A table on a fake server, keyed like the real one. */
  function table(key: (r: CookWireRow) => string, start: number) {
    const rows: CookWireRow[] = [];
    let clock = start;
    const remote: CookRemote = {
      async upsert(up) {
        for (const r of up) {
          const i = rows.findIndex((s) => key(s) === key(r));
          const stamped = { ...r, updated_at: new Date(Date.UTC(2026, 11, 13, 10, 0, ++clock)).toISOString() };
          if (i >= 0) rows[i] = stamped;
          else rows.push(stamped);
        }
      },
      async changedSince(hid, since) {
        return rows.filter((s) => s.household_id === hid && (s.updated_at ?? '') > since).sort((a, b) => a.updated_at!.localeCompare(b.updated_at!));
      },
    };
    return { rows, remote };
  }
  const dinners = () => table((r) => `${r.household_id}|${r.plan_date}`, 0);
  const daytime = () => table((r) => `${r.household_id}|${r.plan_date}|${r.meal}`, 30);

  test('each table gets its own meals, and keeps its own place', async () => {
    let m: CookMap = {};
    m = setCook(m, '2026-12-14', me, { recipeTitle: 'Chili' }, NOW);
    m = setCook(m, { date: '2026-12-14', meal: 'breakfast' }, me, { recipeTitle: 'Oats' }, NOW);
    m = setCook(m, { date: '2026-12-14', meal: 'lunch' }, sam, { cookName: 'Sam', recipeTitle: 'Soup' }, NOW);
    const phone = memStore({ map: m, householdId: 'h1' });
    const d = dinners();
    const day = daytime();

    expect(await syncCooks(phone, day.remote, 'h1', ME, 'daytime')).toMatchObject({ pushed: 2, missing: false });
    expect(day.rows.map((r) => r.meal).sort()).toEqual(['breakfast', 'lunch']);
    expect(phone.state.map['2026-12-14'].dirty).toBe(true);
    expect(phone.state.map['2026-12-14:lunch'].dirty).toBe(false);
    expect(phone.state.cursor).toBe(EPOCH);
    expect(phone.state.daytimeCursor).toBe(day.rows[1].updated_at);

    expect(await syncCooks(phone, d.remote, 'h1', ME)).toMatchObject({ pushed: 1 });
    expect(d.rows).toHaveLength(1);
    expect(d.rows[0]).not.toHaveProperty('meal');
    expect(phone.state.cursor).toBe(d.rows[0].updated_at);
    expect(Object.values(phone.state.map).every((a) => !a.dirty)).toBe(true);

    // Sam's phone hears both tables.
    const samsPhone = memStore();
    await syncCooks(samsPhone, d.remote, 'h1', 'user-sam');
    await syncCooks(samsPhone, day.remote, 'h1', 'user-sam', 'daytime');
    expect(Object.keys(samsPhone.state.map).sort()).toEqual(['2026-12-14', '2026-12-14:breakfast', '2026-12-14:lunch']);
    expect(samsPhone.state.map['2026-12-14:breakfast'].cook).toEqual({ kind: 'member', id: ME });
  });

  test('a new household starts both tables over', async () => {
    let m: CookMap = {};
    m = setCook(m, '2026-12-14', me, {}, NOW);
    m = setCook(m, { date: '2026-12-14', meal: 'lunch' }, me, {}, NOW);
    for (const a of Object.values(m)) a.dirty = false;
    const phone = memStore({ map: m, householdId: 'h1', cursor: '2026-12-13T09:00:00Z', daytimeCursor: '2026-12-13T09:00:00Z' });
    const day = daytime();
    expect((await syncCooks(phone, day.remote, 'h2', ME, 'daytime')).pushed).toBe(1);
    // The dinner waits for its own table, marked to upload; its place starts over too.
    expect(phone.state.map['2026-12-14'].dirty).toBe(true);
    expect(phone.state.cursor).toBe(EPOCH);
    const d = dinners();
    expect((await syncCooks(phone, d.remote, 'h2', ME)).pushed).toBe(1);
  });

  test('without 0013 the dinners still sync; breakfasts and lunches wait on the phone', async () => {
    const logs: string[] = [];
    const missing: CookRemote = {
      upsert: async () => {
        throw new CookTableMissing("Could not find the table 'public.meal_plan_daytime_cooks'");
      },
      changedSince: async () => {
        throw new CookTableMissing("Could not find the table 'public.meal_plan_daytime_cooks'");
      },
    };
    let m: CookMap = {};
    m = setCook(m, '2026-12-14', me, {}, NOW);
    m = setCook(m, { date: '2026-12-14', meal: 'lunch' }, me, {}, NOW);
    const phone = memStore({ map: m, householdId: 'h1' });
    const dayRunner = cookSyncRunner((msg) => logs.push(msg), undefined, 'daytime');
    const dinnerRunner = cookSyncRunner((msg) => logs.push(msg));
    expect((await dayRunner.run(phone, missing, 'h1', ME))?.missing).toBe(true);
    expect(dayRunner.disabled).toBe(true);
    expect(logs).toEqual([
      '[cooks] meal_plan_daytime_cooks table not found (run 0013_meal_plan_daytime_cooks.sql); keeping breakfast and lunch cooks on this device.',
    ]);
    const d = dinners();
    expect(await dinnerRunner.run(phone, d.remote, 'h1', ME)).toMatchObject({ pushed: 1, missing: false });
    expect(dinnerRunner.disabled).toBe(false);
    expect(phone.state.map['2026-12-14:lunch'].dirty).toBe(true);
    expect(cookTable('dinner')).toBe('meal_plan_cooks');
    expect(cookTable('daytime')).toBe('meal_plan_daytime_cooks');
  });

  test('the web remembers each missing table on its own', () => {
    const store = new Map<string, string>();
    const g = globalThis as { sessionStorage?: unknown };
    g.sessionStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    try {
      sessionMemo('daytime')!.set();
      expect(sessionMemo('daytime')!.get()).toBe(true);
      expect(sessionMemo()!.get()).toBe(false);
    } finally {
      delete g.sessionStorage;
    }
  });
});
