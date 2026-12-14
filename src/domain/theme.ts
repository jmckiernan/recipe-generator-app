// Light or dark: what you picked in Taste & settings, and what the app shows.
// Saved in your profile on this device only (never synced to your household).

/** What the person picked. */
export type ThemePref = 'system' | 'light' | 'dark';
/** What the app actually shows. */
export type Scheme = 'light' | 'dark';

export const THEME_PREFS: readonly ThemePref[] = ['system', 'light', 'dark'];

/** A stored value back to a valid choice (missing or unknown follows the device). */
export function toThemePref(value: unknown): ThemePref {
  return value === 'light' || value === 'dark' ? value : 'system';
}

/** The scheme to show: an explicit choice wins; otherwise the device's setting (light if it reports none). */
export function resolveScheme(pref: ThemePref | undefined, system: string | null | undefined): Scheme {
  if (pref === 'light' || pref === 'dark') return pref;
  return system === 'dark' ? 'dark' : 'light';
}
