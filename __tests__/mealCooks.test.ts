import {
  applyRemote,
  COOK_REMINDER_PREFIX,
  cookOptions,
  cookReminderOf,
  desiredCookReminders,
  diffCookReminders,
  fromWire,
  isMine,
  isMissingTable,
  markClean,
  optionFor,
  pickForRotation,
  pruneOld,
  remindsHere,
  rotateCooks,
  rotationCandidates,
  sameCook,
  setCook,
  tonightLine,
  toWire,
  type CookMap,
  type CookWireRow,
} from '../src/domain/mealCooks';
import { cookSyncRunner, CookTableMissing, syncCooks, type CookRemote, type CookStore, type CookStoreState } from '../src/sync/cookSync';
import type { Member, Person } from '../src/domain/household';
import { EPOCH } from '../src/sync/engine';

const ME = 'user-me';
const members: Member[] = [
  { userId: ME, displayName: 'Jo', allergies: [] },
  { userId: 'user-sam', displayName: 'Sam', allergies: [] },
];
const people: Person[] = [
  { id: 'p-kid', name: 'Mia', allergies: [], dislikes: [], portion: 'child', mild: false },
  { id: 'p-teen', name: 'Leo', allergies: [], dislikes: [], portion: 'teen', mild: false },
];
const NOW = new Date('2026-12-13T10:00:00');
const sam = { kind: 'member' as const, id: 'user-sam' };

describe('who can cook', () => {
  test('picker lists Me, the other members, then people', () => {
    const opts = cookOptions(members, people, ME);
    expect(opts.map((o) => o.name)).toEqual(['Me', 'Sam', 'Mia', 'Leo']);
    expect(opts.map((o) => o.key)).toEqual(['me', 'member:user-sam', 'person:p-kid', 'person:p-teen']);
    expect(opts[1].initial).toBe('S');
  });

  test('not signed in: Me plus people', () => {
    expect(cookOptions([], people, undefined).map((o) => o.name)).toEqual(['Me', 'Mia', 'Leo']);
  });

  test('me and my member row are the same cook', () => {
    expect(sameCook({ kind: 'me' }, { kind: 'member', id: ME }, ME)).toBe(true);
    expect(sameCook({ kind: 'me' }, sam, ME)).toBe(false);
    expect(isMine({ kind: 'member', id: ME }, ME)).toBe(true);
    expect(isMine({ kind: 'member', id: ME }, undefined)).toBe(false);
    expect(isMine({ kind: 'me' }, undefined)).toBe(true);
    expect(isMine(null, ME)).toBe(false);
  });

  test('a cook who left the household keeps their saved name', () => {
    const o = optionFor({ kind: 'member', id: 'gone' }, cookOptions(members, [], ME), ME, 'Alex');
    expect(o?.name).toBe('Alex');
    expect(optionFor({ kind: 'member', id: ME }, cookOptions(members, [], ME), ME)?.name).toBe('Me');
  });

  test('rotation skips young children', () => {
    expect(rotationCandidates(cookOptions(members, people, ME)).map((o) => o.name)).toEqual(['Me', 'Sam', 'Leo']);
  });

  test('your choice of who takes turns wins over portion size, both ways', () => {
    const opts = cookOptions(members, people, ME);
    const mia = opts.find((o) => o.name === 'Mia')!;
    const sam = opts.find((o) => o.name === 'Sam')!;
    let picks = pickForRotation(undefined, mia, true);
    picks = pickForRotation(picks, sam, false);
    expect(picks).toEqual({ 'person:p-kid': true, 'member:user-sam': false });
    expect(rotationCandidates(opts, picks).map((o) => o.name)).toEqual(['Me', 'Mia', 'Leo']);
  });

  test('a choice that matches the default is dropped, so it follows portion size again', () => {
    const opts = cookOptions(members, people, ME);
    const mia = opts.find((o) => o.name === 'Mia')!;
    expect(pickForRotation(pickForRotation(undefined, mia, true), mia, false)).toEqual({});
    // Someone who left the household: their choice is simply unused.
    expect(rotationCandidates(opts, { 'person:gone': true }).map((o) => o.name)).toEqual(['Me', 'Sam', 'Leo']);
  });
});

describe('assigning', () => {
  test('set and clear a cook', () => {
    let m: CookMap = {};
    m = setCook(m, '2026-12-14', sam, { cookName: 'Sam', recipeId: 'r1', recipeTitle: 'Chicken tikka' }, NOW);
    expect(m['2026-12-14']).toMatchObject({ cook: sam, cookName: 'Sam', recipeTitle: 'Chicken tikka', dirty: true });
    m = setCook(m, '2026-12-14', null, {}, NOW);
    // Kept as an "Anyone" row so the change syncs; the dinner stays.
    expect(m['2026-12-14']).toMatchObject({ cook: null, recipeTitle: 'Chicken tikka', dirty: true });
    // Anyone on a night with no row: nothing to do.
    const same = setCook({}, '2026-12-15', null);
    expect(same).toEqual({});
  });

  test('rotate shares unassigned dinners fairly and leaves assigned ones', () => {
    const nights = ['14', '15', '16', '17', '18', '19'].map((d) => ({ date: `2026-12-${d}`, recipeId: `r${d}`, title: `Dinner ${d}` }));
    nights.push({ date: '2026-12-20', recipeId: 'r20', title: 'Off', off: true } as never);
    let m = setCook({}, '2026-12-14', sam, { cookName: 'Sam' }, NOW);
    const cands = rotationCandidates(cookOptions(members, people, ME));
    m = rotateCooks(nights, m, cands, ME, NOW);
    const who = (d: string) => m[d]?.cook && (m[d].cook!.kind === 'me' ? 'me' : (m[d].cook as { id: string }).id);
    expect(who('2026-12-14')).toBe('user-sam');
    const counts: Record<string, number> = {};
    for (const n of nights.slice(0, 6)) counts[who(n.date)!] = (counts[who(n.date)!] ?? 0) + 1;
    expect(counts).toEqual({ me: 2, 'user-sam': 2, 'p-teen': 2 });
    // Nobody cooks two nights running.
    for (let i = 1; i < 6; i++) expect(who(nights[i].date)).not.toBe(who(nights[i - 1].date));
    expect(m['2026-12-20']).toBeUndefined();
    expect(m['2026-12-15'].recipeTitle).toBe('Dinner 15');
  });

  test('a child put in the rotation gets dinners too', () => {
    const nights = ['14', '15', '16', '17', '18', '19'].map((d) => ({ date: `2026-12-${d}`, recipeId: `r${d}`, title: `Dinner ${d}` }));
    const opts = cookOptions([], people, undefined); // one device, no household: Me, Mia, Leo
    const mia = opts.find((o) => o.name === 'Mia')!;
    const m = rotateCooks(nights, {}, rotationCandidates(opts, pickForRotation(undefined, mia, true)), undefined, NOW);
    const counts: Record<string, number> = {};
    for (const n of nights) {
      const c = m[n.date].cook!;
      const k = c.kind === 'me' ? 'me' : c.id;
      counts[k] = (counts[k] ?? 0) + 1;
    }
    expect(counts).toEqual({ me: 2, 'p-kid': 2, 'p-teen': 2 });
    expect(m['2026-12-15']).toMatchObject({ cookName: 'Mia' });
  });

  test('rotate with nobody to rotate between changes nothing', () => {
    const m = {};
    expect(rotateCooks([{ date: '2026-12-14', recipeId: 'r' }], m, [])).toBe(m);
  });

  test('old assignments are pruned unless still waiting to upload', () => {
    const m: CookMap = {
      '2026-11-01': { date: '2026-11-01', cook: sam, updatedAt: 'x', dirty: false },
      '2026-11-02': { date: '2026-11-02', cook: sam, updatedAt: 'x', dirty: true },
      '2026-12-10': { date: '2026-12-10', cook: sam, updatedAt: 'x', dirty: false },
    };
    expect(Object.keys(pruneOld(m, '2026-12-13'))).toEqual(['2026-11-02', '2026-12-10']);
  });
});

describe('Tonight line', () => {
  const opts = cookOptions(members, people, ME);
  test('someone else is cooking', () => {
    const m = setCook({}, '2026-12-13', sam, { cookName: 'Sam' }, NOW);
    expect(tonightLine(m, '2026-12-13', 'Chicken tikka', opts, ME)).toBe('Tonight: Sam is cooking Chicken tikka');
  });
  test('you are cooking (signed in or not)', () => {
    const m = setCook({}, '2026-12-13', { kind: 'member', id: ME }, {}, NOW);
    expect(tonightLine(m, '2026-12-13', 'Chicken tikka', opts, ME)).toBe("You're cooking Chicken tikka tonight");
    const local = setCook({}, '2026-12-13', { kind: 'me' }, {}, NOW);
    expect(tonightLine(local, '2026-12-13', 'Soup', cookOptions([], [], undefined), undefined)).toBe("You're cooking Soup tonight");
  });
  test('hidden without a cook or a dinner', () => {
    expect(tonightLine({}, '2026-12-13', 'Soup', opts, ME)).toBeNull();
    const cleared = setCook(setCook({}, '2026-12-13', sam, {}, NOW), '2026-12-13', null, {}, NOW);
    expect(tonightLine(cleared, '2026-12-13', 'Soup', opts, ME)).toBeNull();
    expect(tonightLine(setCook({}, '2026-12-13', sam, {}, NOW), '2026-12-13', undefined, opts, ME)).toBeNull();
  });
  test("uses the dinner another member planned when this device hasn't planned it", () => {
    const m = setCook({}, '2026-12-13', sam, { cookName: 'Sam', recipeTitle: 'Tacos' }, NOW);
    expect(tonightLine(m, '2026-12-13', undefined, opts, ME)).toBe('Tonight: Sam is cooking Tacos');
  });
});

describe('reminders the day before', () => {
  const settings = cookReminderOf({});
  const nights = [
    { date: '2026-12-13', title: 'Tonight dinner', missing: 0 },
    { date: '2026-12-14', title: 'Chicken tikka', missing: 2 },
    { date: '2026-12-15', title: 'Soup', missing: 0 },
    { date: '2026-12-16', title: 'Tacos', missing: 1 },
    { date: '2026-12-17', title: 'Off night', missing: 0, off: true },
  ];
  let m: CookMap = {};
  m = setCook(m, '2026-12-13', { kind: 'me' }, {}, NOW);
  m = setCook(m, '2026-12-14', { kind: 'member', id: ME }, {}, NOW);
  m = setCook(m, '2026-12-15', { kind: 'me' }, {}, NOW);
  m = setCook(m, '2026-12-16', sam, {}, NOW);
  m = setCook(m, '2026-12-17', { kind: 'me' }, {}, NOW);

  test('defaults to on at 6 pm, people without an account included', () => {
    expect(settings).toEqual({ on: true, hour: 18, minute: 0, people: true });
    expect(cookReminderOf({ cookReminder: { on: false, hour: 9, minute: 0, people: true } }).on).toBe(false);
    // Saved before "people" existed: it's on.
    expect(cookReminderOf({ cookReminder: { on: true, hour: 9, minute: 0 } as never }).people).toBe(true);
  });

  test("only my dinners, from tomorrow on, at 6 pm the day before", () => {
    const r = desiredCookReminders({ nights, map: m, myUserId: ME, settings, now: NOW });
    expect(r.map((x) => x.id)).toEqual(['cook-reminder-2026-12-14', 'cook-reminder-2026-12-15']);
    expect(r[0].at).toEqual(new Date('2026-12-13T18:00:00'));
    expect(r[0].body).toBe("You're cooking Chicken tikka tomorrow. Ingredients missing: 2");
    expect(r[1].body).toBe("You're cooking Soup tomorrow. You have everything you need.");
  });

  test('a device nobody is signed in on reminds for "Me" only', () => {
    const r = desiredCookReminders({ nights, map: m, myUserId: undefined, settings, now: NOW });
    expect(r.map((x) => x.date)).toEqual(['2026-12-15']);
  });

  test("Sam's device reminds Sam", () => {
    const r = desiredCookReminders({ nights, map: m, myUserId: 'user-sam', settings, now: NOW });
    expect(r.map((x) => x.date)).toEqual(['2026-12-15', '2026-12-16']); // "me" on this map is whoever uses the device
  });

  test('past times and turned-off settings schedule nothing', () => {
    const late = new Date('2026-12-13T19:00:00');
    expect(desiredCookReminders({ nights, map: m, myUserId: ME, settings, now: late }).map((x) => x.date)).toEqual(['2026-12-15']);
    expect(desiredCookReminders({ nights, map: m, myUserId: ME, settings: { ...settings, on: false }, now: NOW })).toEqual([]);
  });

  test('missing count unknown (dinner planned on another phone)', () => {
    const r = desiredCookReminders({ nights: [{ date: '2026-12-14', title: 'Tacos' }], map: m, myUserId: ME, settings, now: NOW });
    expect(r[0].body).toBe("You're cooking Tacos tomorrow.");
  });

  describe('nights cooked by someone without an account', () => {
    const opts = cookOptions(members, people, ME);
    const kid = { kind: 'person' as const, id: 'p-kid' };
    let km: CookMap = {};
    km = setCook(km, '2026-12-14', kid, { cookName: 'Old name' }, NOW);
    km = setCook(km, '2026-12-15', sam, { cookName: 'Sam' }, NOW);
    km = setCook(km, '2026-12-16', { kind: 'me' }, {}, NOW);

    test('remind this phone, by their current name', () => {
      const r = desiredCookReminders({ nights, map: km, myUserId: ME, settings, now: NOW, options: opts });
      expect(r.map((x) => x.date)).toEqual(['2026-12-14', '2026-12-16']);
      expect(r[0].title).toBe('Mia is cooking tomorrow');
      expect(r[0].body).toBe('Mia is cooking Chicken tikka tomorrow. Ingredients missing: 2');
      expect(r[1].body).toBe("You're cooking Tacos tomorrow. Ingredients missing: 1");
    });

    test('without the list of people, the name saved with the night', () => {
      const r = desiredCookReminders({ nights, map: km, myUserId: ME, settings, now: NOW });
      expect(r[0].body).toBe('Old name is cooking Chicken tikka tomorrow. Ingredients missing: 2');
    });

    test('turned off: only your own nights', () => {
      const r = desiredCookReminders({ nights, map: km, myUserId: ME, settings: { ...settings, people: false }, now: NOW, options: opts });
      expect(r.map((x) => x.date)).toEqual(['2026-12-16']);
      expect(remindsHere(kid, ME, { people: false })).toBe(false);
      expect(remindsHere(kid, ME, { people: true })).toBe(true);
      expect(remindsHere(sam, ME, { people: true })).toBe(false);
    });

    test('works on a phone nobody is signed in on', () => {
      const r = desiredCookReminders({ nights, map: km, myUserId: undefined, settings, now: NOW, options: cookOptions([], people, undefined) });
      expect(r.map((x) => x.date)).toEqual(['2026-12-14', '2026-12-16']);
      expect(r[0].title).toBe('Mia is cooking tomorrow');
    });
  });

  test('diff cancels only changed or unwanted cook reminders, never others', () => {
    const want = desiredCookReminders({ nights, map: m, myUserId: ME, settings, now: NOW });
    const scheduled = [
      { id: 'plan-reminder-0', title: 'Plan next week', body: 'x', at: null },
      { id: 'a1b2-nudge-uuid', title: 'Cook this soon', body: 'y', at: null },
      // Unchanged: stays.
      { id: want[0].id, title: want[0].title, body: want[0].body, at: want[0].at.toISOString() },
      // Text changed (ingredients bought): rescheduled.
      { id: want[1].id, title: want[1].title, body: 'old text', at: want[1].at.toISOString() },
      // No longer mine: cancelled.
      { id: `${COOK_REMINDER_PREFIX}2026-12-16`, title: 't', body: 'b', at: '2026-12-15T18:00:00.000Z' },
    ];
    const d = diffCookReminders(scheduled, want);
    expect(d.cancel.sort()).toEqual([`${COOK_REMINDER_PREFIX}2026-12-15`, `${COOK_REMINDER_PREFIX}2026-12-16`]);
    expect(d.schedule.map((x) => x.id)).toEqual([`${COOK_REMINDER_PREFIX}2026-12-15`]);
    // Nothing wanted: every cook reminder goes, others stay.
    expect(diffCookReminders(scheduled, []).cancel.every((id) => id.startsWith(COOK_REMINDER_PREFIX))).toBe(true);
    expect(diffCookReminders(scheduled, []).cancel).toHaveLength(3);
  });
});

describe('wire format and merging', () => {
  test('"me" uploads as my member id, and waits without one', () => {
    const a = setCook({}, '2026-12-14', { kind: 'me' }, { recipeTitle: 'Soup' }, NOW)['2026-12-14'];
    expect(toWire(a, 'h1', ME)).toMatchObject({ household_id: 'h1', plan_date: '2026-12-14', cook_kind: 'member', cook_id: ME, deleted: false });
    expect(toWire(a, 'h1', undefined)).toBeNull();
    const cleared = setCook(setCook({}, '2026-12-14', sam, {}, NOW), '2026-12-14', null, {}, NOW)['2026-12-14'];
    expect(toWire(cleared, 'h1', ME)).toMatchObject({ cook_kind: null, cook_id: null, deleted: true });
  });

  const row = (date: string, extra: Partial<CookWireRow> = {}): CookWireRow => ({
    household_id: 'h1', plan_date: date, recipe_id: 'r', recipe_title: 'Tacos', cook_kind: 'member', cook_id: 'user-sam',
    cook_name: 'Sam', deleted: false, updated_at: '2026-12-13T11:30:00.123Z', ...extra,
  });

  test('round trip', () => {
    expect(fromWire(row('2026-12-14'))).toMatchObject({ date: '2026-12-14', cook: sam, cookName: 'Sam', dirty: false });
    expect(fromWire(row('2026-12-14', { deleted: true })).cook).toBeNull();
  });

  test('local unsent changes win; otherwise the server', () => {
    const mine = setCook({}, '2026-12-14', { kind: 'me' }, {}, NOW);
    expect(applyRemote(mine, [row('2026-12-14')]).changed).toBe(0);
    const clean = markClean(mine, [{ date: '2026-12-14', updatedAt: mine['2026-12-14'].updatedAt }]);
    const r = applyRemote(clean, [row('2026-12-14'), row('2026-12-15'), row('2026-12-16', { deleted: true })]);
    expect(r.changed).toBe(2);
    expect(r.map['2026-12-14'].cook).toEqual(sam);
    expect(r.map['2026-12-16']).toBeUndefined();
    // Same version again: no change.
    expect(applyRemote(r.map, [row('2026-12-14')]).changed).toBe(0);
  });

  test('markClean leaves rows edited since they were read', () => {
    const m = setCook({}, '2026-12-14', sam, {}, NOW);
    expect(markClean(m, [{ date: '2026-12-14', updatedAt: 'older' }])['2026-12-14'].dirty).toBe(true);
  });
});

describe('missing table fallback', () => {
  test('recognises PostgREST and Postgres missing-table errors', () => {
    expect(isMissingTable({ code: 'PGRST205', message: "Could not find the table 'public.meal_plan_cooks' in the schema cache" })).toBe(true);
    expect(isMissingTable({ code: '42P01', message: 'relation "public.meal_plan_cooks" does not exist' })).toBe(true);
    expect(isMissingTable({ status: 404, message: '' })).toBe(true);
    expect(isMissingTable({ code: '42501', message: 'permission denied', status: 403 })).toBe(false);
    expect(isMissingTable(null)).toBe(false);
  });

  function memStore(initial: Partial<CookStoreState> = {}): CookStore & { state: CookStoreState; saves: number } {
    const s = { state: { map: {}, cursor: EPOCH, ...initial } as CookStoreState, saves: 0 } as CookStore & { state: CookStoreState; saves: number };
    s.load = async () => JSON.parse(JSON.stringify(s.state));
    s.save = async (next) => {
      s.state = JSON.parse(JSON.stringify(next));
      s.saves += 1;
    };
    return s;
  }

  const missingRemote = (): CookRemote & { calls: number } => {
    const r = {
      calls: 0,
      async upsert() {
        r.calls += 1;
        throw new CookTableMissing("Could not find the table 'public.meal_plan_cooks'");
      },
      async changedSince() {
        r.calls += 1;
        throw new CookTableMissing("Could not find the table 'public.meal_plan_cooks'");
      },
    };
    return r;
  };

  test('table missing: local data kept and still marked to upload', async () => {
    const store = memStore({ map: setCook({}, '2026-12-14', sam, { cookName: 'Sam' }, NOW) });
    const r = await syncCooks(store, missingRemote(), 'h1', ME);
    expect(r.missing).toBe(true);
    expect(store.state.map['2026-12-14']).toMatchObject({ cook: sam, dirty: true });
  });

  test('runner turns sync off for the session after one debug line', async () => {
    const logs: string[] = [];
    const runner = cookSyncRunner((m) => logs.push(m));
    const remote = missingRemote();
    const store = memStore({ map: setCook({}, '2026-12-14', sam, {}, NOW) });
    expect((await runner.run(store, remote, 'h1', ME))?.missing).toBe(true);
    expect(runner.disabled).toBe(true);
    const calls = remote.calls;
    expect(await runner.run(store, remote, 'h1', ME)).toBeNull();
    expect(await runner.run(store, remote, 'h1', ME)).toBeNull();
    expect(remote.calls).toBe(calls);
    expect(logs).toHaveLength(1);
  });

  test('offline errors are swallowed and retried next time', async () => {
    const runner = cookSyncRunner(() => {});
    const remote: CookRemote = {
      upsert: async () => {
        throw new Error('Failed to fetch');
      },
      changedSince: async () => {
        throw new Error('Failed to fetch');
      },
    };
    expect(await runner.run(memStore(), remote, 'h1', ME)).toBeNull();
    expect(runner.disabled).toBe(false);
  });

  test('with the table: pushes, pulls, and starts over for a new household', async () => {
    const server: CookWireRow[] = [];
    let clock = 0;
    const remote: CookRemote = {
      async upsert(rows) {
        for (const r of rows) {
          const i = server.findIndex((s) => s.household_id === r.household_id && s.plan_date === r.plan_date);
          const stamped = { ...r, updated_at: new Date(Date.UTC(2026, 11, 13, 10, 0, ++clock)).toISOString() };
          if (i >= 0) server[i] = stamped;
          else server.push(stamped);
        }
      },
      async changedSince(hid, since) {
        return server.filter((s) => s.household_id === hid && (s.updated_at ?? '') > since).sort((a, b) => a.updated_at!.localeCompare(b.updated_at!));
      },
    };
    const phoneA = memStore({ map: setCook({}, '2026-12-14', { kind: 'me' }, { recipeTitle: 'Soup' }, NOW) });
    const phoneB = memStore();
    expect(await syncCooks(phoneA, remote, 'h1', ME)).toMatchObject({ pushed: 1, missing: false });
    expect(phoneA.state.map['2026-12-14'].dirty).toBe(false);
    expect(await syncCooks(phoneB, remote, 'h1', 'user-sam')).toMatchObject({ changed: 1 });
    // On Sam's phone, Jo's "me" is Jo's member row.
    expect(phoneB.state.map['2026-12-14'].cook).toEqual({ kind: 'member', id: ME });
    expect(isMine(phoneB.state.map['2026-12-14'].cook, 'user-sam')).toBe(false);
    expect(isMine(phoneB.state.map['2026-12-14'].cook, ME)).toBe(true);
    // Sam un-assigns; Jo's phone hears it.
    phoneB.state.map = setCook(phoneB.state.map, '2026-12-14', null, {}, NOW);
    await syncCooks(phoneB, remote, 'h1', 'user-sam');
    await syncCooks(phoneA, remote, 'h1', ME);
    expect(phoneA.state.map['2026-12-14'].cook).toBeNull();
    // Nothing new: no save.
    const saves = phoneA.saves;
    await syncCooks(phoneA, remote, 'h1', ME);
    expect(phoneA.saves).toBe(saves);
    // A different household: everything is re-uploaded there.
    phoneA.state.map = setCook(phoneA.state.map, '2026-12-15', { kind: 'me' }, {}, NOW);
    phoneA.state.map['2026-12-15'].dirty = false;
    const r = await syncCooks(phoneA, remote, 'h2', ME);
    expect(r.pushed).toBe(2);
    expect(server.filter((s) => s.household_id === 'h2')).toHaveLength(2);
  });
});

test('runner remembers a missing table across reloads when given a memo', async () => {
  let stored = false;
  const memo = { get: () => stored, set: () => void (stored = true) };
  const remote: CookRemote = {
    upsert: async () => {
      throw new CookTableMissing('missing');
    },
    changedSince: async () => {
      throw new CookTableMissing('missing');
    },
  };
  const store: CookStore = { load: async () => ({ map: {}, cursor: EPOCH }), save: async () => {} };
  await cookSyncRunner(() => {}, memo).run(store, remote, 'h1', ME);
  expect(stored).toBe(true);
  // "After a reload": a new runner starts off.
  const again = cookSyncRunner(() => {}, memo);
  expect(again.disabled).toBe(true);
  expect(await again.run(store, remote, 'h1', ME)).toBeNull();
});
