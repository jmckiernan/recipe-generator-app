// Admin → Content (src/domain/content.ts): the announcement banner, the Upgrade card's
// note and the shop links, read defensively (a bad value can't break a screen), kept
// on the phone, saved for everyone, and described in the activity log.

import { migrate } from '../src/db/schema';
import {
  affiliateIds,
  announcementId,
  announcementLive,
  announcementText,
  DEFAULT_ANNOUNCEMENT,
  DEFAULT_SHOP_LINKS,
  parseAnnouncement,
  parseShopLinks,
  parseUpgradeNote,
  safeLink,
  shopIdProblem,
  upgradeNoteText,
} from '../src/domain/content';
import { loadAppSettings, parseAppSettings, pullAppSettings, saveContentSetting, type SettingRow, type SettingsRemote } from '../src/sync/appSettings';
import { describeActivity } from '../src/domain/adminUsers';
import { nodeDb } from './support/nodeDb';

const odd: unknown[] = [undefined, null, 'x', 3, [], {}, { on: 'yes' }, { gear: 'no', amazonTag: 5 }];
const NOW = Date.parse('2026-12-15T12:00:00Z');

describe('the announcement', () => {
  it('reads anything without breaking, and reading twice changes nothing', () => {
    for (const v of odd) {
      const a = parseAnnouncement(v);
      expect(parseAnnouncement(a)).toEqual(a);
      expect(announcementLive(a, NOW)).toBe(false);
    }
    expect(parseAnnouncement(undefined)).toEqual(DEFAULT_ANNOUNCEMENT);
  });

  it('keeps safe links only: https pages or a screen in the app', () => {
    expect(safeLink('https://fridgechef.app/news')).toBe('https://fridgechef.app/news');
    expect(safeLink('/my-plan')).toBe('/my-plan');
    expect(safeLink('/recipe/abc?x=1')).toBe('/recipe/abc?x=1');
    for (const bad of ['http://example.com', 'javascript:alert(1)', '//evil.example', 'my-plan', 'https://', '/a b', 7]) expect(safeLink(bad)).toBe('');
  });

  it('shows while on, with words, before its end', () => {
    const a = parseAnnouncement({ on: true, id: 'n1', message: '  New recipes!  ', until: '2026-12-20T00:00:00Z', tone: 'warning', dismissable: false });
    expect(a).toMatchObject({ message: 'New recipes!', tone: 'warning', dismissable: false, until: '2026-12-20T00:00:00.000Z' });
    expect(announcementLive(a, NOW)).toBe(true);
    expect(announcementLive(a, Date.parse('2026-12-20T00:00:01Z'))).toBe(false);
    expect(announcementLive({ ...a, until: null }, NOW + 1e12)).toBe(true);
    expect(announcementLive({ ...a, message: '' }, NOW)).toBe(false);
    expect(announcementLive({ ...a, on: false }, NOW)).toBe(false);
    expect(parseAnnouncement({ on: true, until: 'soon' }).until).toBeNull();
  });

  it('speaks Spanish when it can, English otherwise', () => {
    const a = parseAnnouncement({ on: true, message: 'Hello', messageEs: 'Hola', linkLabel: 'Read', linkLabelEs: '' });
    expect(announcementText(a, 'es')).toEqual({ message: 'Hola', linkLabel: 'Read' });
    expect(announcementText(a, 'en')).toEqual({ message: 'Hello', linkLabel: 'Read' });
    expect(announcementText({ ...a, messageEs: '' }, 'es').message).toBe('Hello');
  });

  it('gets a new id for new words, so people who closed it see the news', () => {
    const saved = parseAnnouncement({ on: true, id: 'old', message: 'Hi', messageEs: '', linkUrl: '' });
    expect(announcementId(saved, { message: 'Hi', messageEs: '', linkUrl: '' }, NOW)).toBe('old');
    expect(announcementId(saved, { message: 'Hi there', messageEs: '', linkUrl: '' }, NOW)).toBe(NOW.toString(36));
    expect(announcementId(saved, { message: 'Hi', messageEs: '', linkUrl: '/my-plan' }, NOW)).not.toBe('old');
    expect(announcementId(DEFAULT_ANNOUNCEMENT, { message: 'Hi', messageEs: '', linkUrl: '' }, NOW)).toBe(NOW.toString(36));
  });
});

describe('the Upgrade card note', () => {
  it('reads defensively and picks the language', () => {
    for (const v of odd) expect(parseUpgradeNote(v).message).toBe('');
    const n = parseUpgradeNote({ message: ' Sale! ', messageEs: 'x'.repeat(300) });
    expect(n).toEqual({ message: 'Sale!', messageEs: 'x'.repeat(200) });
    expect(upgradeNoteText(n, 'es')).toBe('x'.repeat(200));
    expect(upgradeNoteText({ ...n, messageEs: '' }, 'es')).toBe('Sale!');
  });
});

describe('shop links', () => {
  const BUILD = { amazonTag: 'build-20', walmart: { publisherId: 'p', adId: 'a', campaignId: 'c' } };

  it('everything on, the build’s ids, until the admin says otherwise', () => {
    for (const v of [undefined, null, 'x', [], {}]) expect(parseShopLinks(v)).toEqual(DEFAULT_SHOP_LINKS);
    expect(affiliateIds(parseShopLinks(undefined), BUILD)).toEqual(BUILD);
  });

  it('turns kinds off, and uses Admin’s ids over the build’s', () => {
    const s = parseShopLinks({ gear: false, walmartGrocery: false, amazonTag: ' mine-20 ', walmart: { publisherId: '1', adId: '2', campaignId: '3' } });
    expect(s).toMatchObject({ gear: false, proteinPowder: true, walmartGrocery: false, amazonTag: 'mine-20' });
    expect(affiliateIds(s, BUILD)).toEqual({ amazonTag: 'mine-20', walmart: { publisherId: '1', adId: '2', campaignId: '3' } });
    expect(parseShopLinks(s)).toEqual(s);
  });

  it('ignores ids that don’t look like ids, and half-set Walmart ids', () => {
    const s = parseShopLinks({ amazonTag: 'bad tag!', walmart: { publisherId: '1', adId: '', campaignId: '3' } });
    expect(affiliateIds(s, BUILD)).toEqual(BUILD);
    expect(shopIdProblem('amazon', { amazonTag: 'bad tag!' })).toMatch(/letters, digits/);
    expect(shopIdProblem('amazon', { amazonTag: '' })).toBeUndefined();
    expect(shopIdProblem('walmart', { walmart: { publisherId: '1', adId: '', campaignId: '3' } })).toMatch(/all three/);
    expect(shopIdProblem('walmart', { walmart: { publisherId: '', adId: '', campaignId: '' } })).toBeUndefined();
  });
});

describe('on the phone', () => {
  function remote(rows: SettingRow[]): SettingsRemote & { saved: SettingRow[] } {
    const saved: SettingRow[] = [];
    return {
      saved,
      fetch: async () => rows,
      isAdmin: async () => true,
      async save(key, value) {
        saved.push({ key, value });
      },
    };
  }

  it('comes down with the other settings and is kept locally', async () => {
    const db = nodeDb();
    await migrate(db);
    const rows = [
      { key: 'announcement', value: { on: true, id: 'a', message: 'Hi' } },
      { key: 'upgrade_note', value: { message: 'Sale' } },
      { key: 'shop_links', value: { gear: false } },
    ];
    expect(await pullAppSettings(db, remote(rows))).toBe(true);
    const s = await loadAppSettings(db);
    expect(s.announcement.message).toBe('Hi');
    expect(s.upgradeNote.message).toBe('Sale');
    expect(s.shopLinks.gear).toBe(false);
    expect(s).toEqual(parseAppSettings(rows));
  });

  it('an admin saves the clean value for everyone and keeps it here', async () => {
    const db = nodeDb();
    await migrate(db);
    const r = remote([]);
    const clean = await saveContentSetting(db, r, 'shopLinks', { ...DEFAULT_SHOP_LINKS, amazonTag: 'not valid!', proteinPowder: false });
    expect(clean.amazonTag).toBe('');
    expect(r.saved).toEqual([{ key: 'shop_links', value: clean }]);
    expect((await loadAppSettings(db)).shopLinks.proteinPowder).toBe(false);
  });
});

describe('the activity log', () => {
  const say = (key: string, oldV: unknown, newV: unknown) => describeActivity({ action: 'setting', detail: { key, old: oldV, new: newV } });
  it('describes content changes', () => {
    expect(say('announcement', null, { on: true, message: 'Big news', until: '2026-12-20T12:00:00Z' })).toMatch(/^Showed an announcement: “Big news” until /);
    expect(say('announcement', { on: true, message: 'Big news' }, { on: false, message: 'Big news' })).toBe('Turned the announcement off');
    expect(say('upgrade_note', null, { message: 'Sale' })).toBe('Upgrade card note: “Sale”');
    expect(say('upgrade_note', { message: 'Sale' }, { message: '' })).toBe('Removed the Upgrade card note');
    expect(say('shop_links', null, { gear: false, amazonTag: 'me-20' })).toBe('Shop links: gear links off, Amazon id me-20');
  });
});
