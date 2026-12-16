// App-wide settings (src/sync/appSettings.ts): parsing, the local copy, and saving.

import type { SupabaseClient } from '@supabase/supabase-js';
import { migrate } from '../src/db/schema';
import {
  appSettingsCheckDue,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  parseAppSettings,
  pullAppSettings,
  saveAiOfferMin,
  saveFeatureAccess,
  type SettingRow,
  type SettingsRemote,
  supabaseSettingsRemote,
} from '../src/sync/appSettings';
import { DEFAULT_FEATURE_ACCESS } from '../src/domain/features';
import { nodeDb } from './support/nodeDb';

const KEY = 'ai_offer_min_good_matches';
const FEATURES = 'paid_features';
/** The settings with this AI offer number and the default free / paid features. */
const withAi = (n: number) => ({ ...DEFAULT_APP_SETTINGS, aiOfferMinGoodMatches: n, featureAccess: DEFAULT_FEATURE_ACCESS });

function fakeRemote(rows: SettingRow[], admin = true) {
  const saved: { key: string; value: unknown }[] = [];
  const remote: SettingsRemote & { rows: SettingRow[]; saved: typeof saved } = {
    rows,
    saved,
    async fetch() {
      return rows;
    },
    async isAdmin() {
      return admin;
    },
    async save(key, value) {
      if (!admin) throw new Error("Not saved: this account isn't an admin");
      saved.push({ key, value });
      const r = rows.find((x) => x.key === key);
      if (r) r.value = value;
    },
  };
  return remote;
}

async function db() {
  const d = nodeDb();
  await migrate(d);
  return d;
}

describe('app settings', () => {
  it('defaults to 3 and ignores missing, out-of-range or odd values', () => {
    expect(DEFAULT_APP_SETTINGS.aiOfferMinGoodMatches).toBe(3);
    expect(parseAppSettings([])).toEqual(withAi(3));
    expect(parseAppSettings([{ key: KEY, value: 5 }])).toEqual(withAi(5));
    expect(parseAppSettings([{ key: KEY, value: 0 }])).toEqual(withAi(0));
    for (const bad of [21, -1, 2.5, '4', null]) expect(parseAppSettings([{ key: KEY, value: bad }]).aiOfferMinGoodMatches).toBe(3);
  });

  it('keeps a local copy, and reports whether a refresh changed anything', async () => {
    const d = await db();
    expect(await loadAppSettings(d)).toEqual(withAi(3));
    const remote = fakeRemote([{ key: KEY, value: 3 }]);
    expect(await pullAppSettings(d, remote)).toBe(false);
    remote.rows[0].value = 6;
    expect(await pullAppSettings(d, remote)).toBe(true);
    expect(await loadAppSettings(d)).toEqual(withAi(6));
    // Table not set up yet (fetch gives []): back to the default.
    expect(await pullAppSettings(d, fakeRemote([]))).toBe(true);
    expect(await loadAppSettings(d)).toEqual(withAi(3));
  });

  it('checks at most every 5 minutes (open apps also hear about changes straight away)', async () => {
    const d = await db();
    const t0 = new Date('2026-12-12T10:00:00Z');
    expect(await appSettingsCheckDue(d, t0)).toBe(true);
    await pullAppSettings(d, fakeRemote([]), t0);
    expect(await appSettingsCheckDue(d, new Date('2026-12-12T10:04:59Z'))).toBe(false);
    expect(await appSettingsCheckDue(d, new Date('2026-12-12T10:05:00Z'))).toBe(true);
    // Phone clock set backwards: check again.
    expect(await appSettingsCheckDue(d, new Date('2026-12-12T09:00:00Z'))).toBe(true);
  });

  it('a refresh cut off before the copy is saved is not counted as a check', async () => {
    // The app closing or reloading between the two writes: the save never happens.
    const d = await db();
    const cutOff: typeof d = {
      ...d,
      runAsync: ((sql: string, ...args: unknown[]) =>
        args[0] === 'app_settings' ? Promise.reject(new Error('closed')) : d.runAsync(sql, ...(args as never[]))) as typeof d.runAsync,
    };
    const t0 = new Date('2026-12-12T10:00:00Z');
    const remote = fakeRemote([{ key: KEY, value: 6 }]);
    await expect(pullAppSettings(cutOff, remote, t0)).rejects.toThrow('closed');
    expect(await loadAppSettings(d)).toEqual(withAi(3));
    // The next start reads again at once and gets the new value.
    expect(await appSettingsCheckDue(d, new Date('2026-12-12T10:00:01Z'))).toBe(true);
    expect(await pullAppSettings(d, remote)).toBe(true);
    expect(await loadAppSettings(d)).toEqual(withAi(6));
  });

  it('an admin saves for everyone; anyone else is refused and nothing changes locally', async () => {
    const d = await db();
    const remote = fakeRemote([{ key: KEY, value: 3 }]);
    await saveAiOfferMin(d, remote, 5);
    expect(remote.saved).toEqual([{ key: KEY, value: 5 }]);
    expect(await loadAppSettings(d)).toEqual(withAi(5));

    await expect(saveAiOfferMin(d, remote, 21)).rejects.toThrow(/0 to 20/);
    await expect(saveAiOfferMin(d, fakeRemote([{ key: KEY, value: 3 }], false), 1)).rejects.toThrow(/admin/);
    expect(await loadAppSettings(d)).toEqual(withAi(5));
  });
});

describe('free and paid features (paid_features)', () => {
  it('only the AI high-protein version and the Spending page are paid until the admin chooses', () => {
    expect(DEFAULT_APP_SETTINGS.featureAccess).toEqual(DEFAULT_FEATURE_ACCESS);
    expect(Object.entries(DEFAULT_FEATURE_ACCESS).filter(([, a]) => a === 'paid')).toEqual([
      ['ai_high_protein', 'paid'],
      ['spending', 'paid'],
    ]);
  });

  it('reads the saved choice; unknown features and odd values are ignored', () => {
    const s = parseAppSettings([{ key: FEATURES, value: { ai_ideas: 'paid', ai_high_protein: 'free', receipt_scan: 'maybe', bogus: 'paid' } }]);
    expect(s.featureAccess).toEqual({ ...DEFAULT_FEATURE_ACCESS, ai_ideas: 'paid', ai_high_protein: 'free' });
    expect(s.featureAccess).not.toHaveProperty('bogus');
    for (const bad of ['paid', ['ai_ideas'], null, 3]) expect(parseAppSettings([{ key: FEATURES, value: bad }]).featureAccess).toEqual(DEFAULT_FEATURE_ACCESS);
  });

  it('keeps the choice locally and picks up a change on refresh', async () => {
    const d = await db();
    const remote = fakeRemote([{ key: KEY, value: 3 }]);
    await pullAppSettings(d, remote);
    remote.rows.push({ key: FEATURES, value: { ...DEFAULT_FEATURE_ACCESS, youtube_search: 'paid' } });
    expect(await pullAppSettings(d, remote)).toBe(true);
    expect((await loadAppSettings(d)).featureAccess.youtube_search).toBe('paid');
    expect(await pullAppSettings(d, remote)).toBe(false);
  });

  it('an admin saves the whole list for everyone; anyone else is refused and nothing changes locally', async () => {
    const d = await db();
    const remote = fakeRemote([]);
    const next = { ...DEFAULT_FEATURE_ACCESS, receipt_scan: 'paid' as const };
    await saveFeatureAccess(d, remote, next);
    expect(remote.saved).toEqual([{ key: FEATURES, value: next }]);
    expect((await loadAppSettings(d)).featureAccess).toEqual(next);
    // The AI offer setting is untouched.
    expect((await loadAppSettings(d)).aiOfferMinGoodMatches).toBe(3);

    await expect(saveFeatureAccess(d, fakeRemote([], false), DEFAULT_FEATURE_ACCESS)).rejects.toThrow(/admin/);
    expect((await loadAppSettings(d)).featureAccess).toEqual(next);
  });
});

/**
 * Just enough of supabase-js for supabaseSettingsRemote().save: update().eq().select()
 * and insert().select(), with the row-level security of 0005 (only admins write).
 */
function fakeSupabase(opts: { admin: boolean; rows: Map<string, unknown>; addedByOther?: () => void }) {
  const calls: string[] = [];
  const sb = {
    from: () => ({
      update: (patch: { value: unknown }) => ({
        eq: (_col: string, key: string) => ({
          async select() {
            calls.push(`update ${key}`);
            if (!opts.admin || !opts.rows.has(key)) return { data: [], error: null };
            opts.rows.set(key, patch.value);
            return { data: [{ key }], error: null };
          },
        }),
      }),
      insert: (row: { key: string; value: unknown }) => ({
        async select() {
          calls.push(`insert ${row.key}`);
          opts.addedByOther?.();
          if (!opts.admin) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy for table "app_settings"' } };
          if (opts.rows.has(row.key)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "app_settings_pkey"' } };
          opts.rows.set(row.key, row.value);
          return { data: [{ key: row.key }], error: null };
        },
      }),
    }),
  };
  return { sb: sb as unknown as SupabaseClient, calls };
}

describe('saving to Supabase', () => {
  const value = { ...DEFAULT_FEATURE_ACCESS, ai_ideas: 'paid' };

  it('updates a setting that exists', async () => {
    const rows = new Map<string, unknown>([[FEATURES, DEFAULT_FEATURE_ACCESS]]);
    const { sb, calls } = fakeSupabase({ admin: true, rows });
    await supabaseSettingsRemote(sb).save(FEATURES, value);
    expect(calls).toEqual([`update ${FEATURES}`]);
    expect(rows.get(FEATURES)).toEqual(value);
  });

  it('adds a setting the migrations never created', async () => {
    const rows = new Map<string, unknown>();
    const { sb, calls } = fakeSupabase({ admin: true, rows });
    await supabaseSettingsRemote(sb).save(FEATURES, value);
    expect(calls).toEqual([`update ${FEATURES}`, `insert ${FEATURES}`]);
    expect(rows.get(FEATURES)).toEqual(value);
  });

  it('someone who isn\'t an admin is told so, whether or not the row exists', async () => {
    for (const rows of [new Map<string, unknown>(), new Map<string, unknown>([[FEATURES, DEFAULT_FEATURE_ACCESS]])]) {
      const { sb } = fakeSupabase({ admin: false, rows });
      await expect(supabaseSettingsRemote(sb).save(FEATURES, value)).rejects.toThrow(/isn't an admin/);
      expect(rows.get(FEATURES) ?? DEFAULT_FEATURE_ACCESS).toEqual(DEFAULT_FEATURE_ACCESS);
    }
  });

  it('two admins saving the new setting at once: the second updates the first one\'s row', async () => {
    const rows = new Map<string, unknown>();
    const { sb, calls } = fakeSupabase({ admin: true, rows, addedByOther: () => rows.set(FEATURES, DEFAULT_FEATURE_ACCESS) });
    await supabaseSettingsRemote(sb).save(FEATURES, value);
    expect(calls).toEqual([`update ${FEATURES}`, `insert ${FEATURES}`, `update ${FEATURES}`]);
    expect(rows.get(FEATURES)).toEqual(value);
  });
});
