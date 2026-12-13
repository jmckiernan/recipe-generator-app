// App-wide settings (src/sync/appSettings.ts): parsing, the local copy, and saving.

import { migrate } from '../src/db/schema';
import {
  appSettingsCheckDue,
  DEFAULT_APP_SETTINGS,
  loadAppSettings,
  parseAppSettings,
  pullAppSettings,
  saveAiOfferMin,
  type SettingRow,
  type SettingsRemote,
} from '../src/sync/appSettings';
import { nodeDb } from './support/nodeDb';

const KEY = 'ai_offer_min_good_matches';

function fakeRemote(rows: SettingRow[], admin = true) {
  const saved: { key: string; value: number }[] = [];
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
    expect(parseAppSettings([])).toEqual({ aiOfferMinGoodMatches: 3 });
    expect(parseAppSettings([{ key: KEY, value: 5 }])).toEqual({ aiOfferMinGoodMatches: 5 });
    expect(parseAppSettings([{ key: KEY, value: 0 }])).toEqual({ aiOfferMinGoodMatches: 0 });
    for (const bad of [21, -1, 2.5, '4', null]) expect(parseAppSettings([{ key: KEY, value: bad }]).aiOfferMinGoodMatches).toBe(3);
  });

  it('keeps a local copy, and reports whether a refresh changed anything', async () => {
    const d = await db();
    expect(await loadAppSettings(d)).toEqual({ aiOfferMinGoodMatches: 3 });
    const remote = fakeRemote([{ key: KEY, value: 3 }]);
    expect(await pullAppSettings(d, remote)).toBe(false);
    remote.rows[0].value = 6;
    expect(await pullAppSettings(d, remote)).toBe(true);
    expect(await loadAppSettings(d)).toEqual({ aiOfferMinGoodMatches: 6 });
    // Table not set up yet (fetch gives []): back to the default.
    expect(await pullAppSettings(d, fakeRemote([]))).toBe(true);
    expect(await loadAppSettings(d)).toEqual({ aiOfferMinGoodMatches: 3 });
  });

  it('checks at most every 30 minutes', async () => {
    const d = await db();
    const t0 = new Date('2026-12-12T10:00:00Z');
    expect(await appSettingsCheckDue(d, t0)).toBe(true);
    await pullAppSettings(d, fakeRemote([]), t0);
    expect(await appSettingsCheckDue(d, new Date('2026-12-12T10:29:00Z'))).toBe(false);
    expect(await appSettingsCheckDue(d, new Date('2026-12-12T10:30:00Z'))).toBe(true);
    // Phone clock set backwards: check again.
    expect(await appSettingsCheckDue(d, new Date('2026-12-12T09:00:00Z'))).toBe(true);
  });

  it('an admin saves for everyone; anyone else is refused and nothing changes locally', async () => {
    const d = await db();
    const remote = fakeRemote([{ key: KEY, value: 3 }]);
    await saveAiOfferMin(d, remote, 5);
    expect(remote.saved).toEqual([{ key: KEY, value: 5 }]);
    expect(await loadAppSettings(d)).toEqual({ aiOfferMinGoodMatches: 5 });

    await expect(saveAiOfferMin(d, remote, 21)).rejects.toThrow(/0 to 20/);
    await expect(saveAiOfferMin(d, fakeRemote([{ key: KEY, value: 3 }], false), 1)).rejects.toThrow(/admin/);
    expect(await loadAppSettings(d)).toEqual({ aiOfferMinGoodMatches: 5 });
  });
});
