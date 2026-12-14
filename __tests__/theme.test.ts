// Dark mode: the System / Light / Dark choice (src/domain/theme.ts), the palettes
// (src/components/theme.ts), and the choice saved in your profile on this device.

import { resolveScheme, toThemePref, THEME_PREFS } from '../src/domain/theme';
import { contrastRatio, DARK, LIGHT, memoPerScheme, paletteFor, type Palette } from '../src/components/theme';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { nodeDb } from './support/nodeDb';

describe('choosing light or dark', () => {
  test('System follows the device', () => {
    expect(resolveScheme('system', 'dark')).toBe('dark');
    expect(resolveScheme('system', 'light')).toBe('light');
  });

  test('a device that reports nothing (or something unknown) gets light', () => {
    expect(resolveScheme('system', null)).toBe('light');
    expect(resolveScheme('system', undefined)).toBe('light');
    expect(resolveScheme(undefined, 'unspecified')).toBe('light');
  });

  test('no choice saved means System', () => {
    expect(resolveScheme(undefined, 'dark')).toBe('dark');
  });

  test('Light and Dark win over the device', () => {
    expect(resolveScheme('light', 'dark')).toBe('light');
    expect(resolveScheme('dark', 'light')).toBe('dark');
    expect(resolveScheme('dark', null)).toBe('dark');
  });

  test('stored values are read safely', () => {
    expect(toThemePref('light')).toBe('light');
    expect(toThemePref('dark')).toBe('dark');
    expect(toThemePref('system')).toBe('system');
    expect(toThemePref(undefined)).toBe('system');
    expect(toThemePref(null)).toBe('system');
    expect(toThemePref('Dark')).toBe('system');
    expect(toThemePref(42)).toBe('system');
    expect(THEME_PREFS).toEqual(['system', 'light', 'dark']);
  });

  test('each scheme has its palette', () => {
    expect(paletteFor('light')).toBe(LIGHT);
    expect(paletteFor('dark')).toBe(DARK);
  });

  test('styles are built once per scheme and reused', () => {
    const build = jest.fn((c: Palette) => ({ box: { backgroundColor: c.card } }));
    const styles = memoPerScheme(build);
    const dark = styles('dark');
    expect(dark.box.backgroundColor).toBe(DARK.card);
    expect(styles('dark')).toBe(dark);
    expect(styles('light').box.backgroundColor).toBe(LIGHT.card);
    styles('light');
    expect(build).toHaveBeenCalledTimes(2);
  });
});

describe('the palettes', () => {
  test('light and dark have the same colors', () => {
    expect(Object.keys(DARK).sort()).toEqual(Object.keys(LIGHT).sort());
  });

  test('the light palette is unchanged by dark mode', () => {
    expect(LIGHT).toMatchObject({
      bg: '#F7F5F0',
      card: '#FFFFFF',
      text: '#1F2421',
      muted: '#6B716D',
      border: '#E4E1D8',
      primary: '#2F7D5B',
      primarySoft: '#DDEFE6',
      danger: '#C2410C',
      dangerSoft: '#FDE6D8',
      warn: '#B45309',
      warnSoft: '#FEF3C7',
    });
  });

  // Text color on background, as the screens use them.
  const TEXT_ON: [keyof Palette, keyof Palette][] = [
    ['text', 'bg'],
    ['text', 'card'],
    ['text', 'inputBg'],
    ['text', 'sidebar'],
    ['text', 'hover'],
    ['text', 'primarySoft'],
    ['text', 'warnSoft'],
    ['text', 'dangerSoft'],
    ['textSoft', 'sidebar'],
    ['muted', 'bg'],
    ['muted', 'card'],
    ['muted', 'inputBg'],
    ['muted', 'sidebar'],
    ['muted', 'warnSoft'],
    ['muted', 'primarySoft'],
    ['primary', 'bg'],
    ['primary', 'card'],
    ['primary', 'sidebar'],
    ['primary', 'primarySoft'],
    ['onPrimary', 'primary'],
    ['danger', 'bg'],
    ['danger', 'card'],
    ['danger', 'dangerSoft'],
    ['warn', 'bg'],
    ['warn', 'card'],
    ['warn', 'warnSoft'],
    ['onWarn', 'warn'],
  ];

  test.each(TEXT_ON)('dark: %s on %s meets WCAG AA (4.5:1)', (fg, bg) => {
    expect(contrastRatio(DARK[fg], DARK[bg])).toBeGreaterThanOrEqual(4.5);
  });

  test('light: the main text pairs meet WCAG AA (4.5:1)', () => {
    for (const [fg, bg] of [
      ['text', 'bg'],
      ['text', 'card'],
      ['muted', 'bg'],
      ['muted', 'card'],
      ['primary', 'bg'],
      ['primary', 'card'],
      ['onPrimary', 'primary'],
      ['danger', 'card'],
      ['warn', 'card'],
      ['onWarn', 'warn'],
    ] as [keyof Palette, keyof Palette][]) {
      expect(contrastRatio(LIGHT[fg], LIGHT[bg])).toBeGreaterThanOrEqual(4.5);
    }
  });

  test('contrast math matches known values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBe(1);
  });
});

describe('the saved choice', () => {
  async function freshDb() {
    const db = nodeDb();
    await migrate(db);
    return db;
  }

  test('a new profile has no choice, so it follows the device', async () => {
    const db = await freshDb();
    const p = await repo.getProfile(db);
    expect(p.theme).toBeUndefined();
    expect(toThemePref(p.theme)).toBe('system');
  });

  test('Dark is saved and read back, next to the other settings', async () => {
    const db = await freshDb();
    const before = await repo.getProfile(db);
    await repo.saveProfile(db, { ...before, theme: 'dark', units: 'metric' });
    const after = await repo.getProfile(db);
    expect(after.theme).toBe('dark');
    expect(after.units).toBe('metric');
    expect(resolveScheme(toThemePref(after.theme), 'light')).toBe('dark');
  });

  test('going back to System clears the saved choice', async () => {
    const db = await freshDb();
    await repo.saveProfile(db, { ...(await repo.getProfile(db)), theme: 'light' });
    await repo.saveProfile(db, { ...(await repo.getProfile(db)), theme: undefined });
    const p = await repo.getProfile(db);
    expect(p.theme).toBeUndefined();
    expect(resolveScheme(toThemePref(p.theme), 'dark')).toBe('dark');
  });
});
