// Color palettes (light and dark) and the pure theme logic, shared by every component.
// Kept free of React so it has no import cycles and can be unit tested.
// Components read the active palette with useColors() (components/useTheme).

import type { Scheme } from '../domain/theme';

export { THEME_PREFS, resolveScheme, toThemePref, type Scheme, type ThemePref } from '../domain/theme';

export type Palette = {
  /** Page background. */
  bg: string;
  /** Cards, chips, sheets. */
  card: string;
  text: string;
  /** Secondary text, hints, placeholders. */
  muted: string;
  /** Slightly softer than text (sidebar extras). */
  textSoft: string;
  border: string;
  primary: string;
  primarySoft: string;
  /** Text and icons on a solid primary fill (buttons, active chips, checkboxes). */
  onPrimary: string;
  danger: string;
  dangerSoft: string;
  warn: string;
  warnSoft: string;
  /** Border around a warnSoft card. */
  warnBorder: string;
  /** Text on a solid warn fill (badges). */
  onWarn: string;
  /** Text inputs. */
  inputBg: string;
  /** Dimmed backdrop behind modals and sheets. */
  overlay: string;
  /** Desktop sidebar background and its hover state. */
  sidebar: string;
  hover: string;
  /** Rating stars. */
  star: string;
  /** Fridge icon outline and fill. */
  fridge: string;
  fridgeFill: string;
  /** Switch thumbs. */
  thumb: string;
  /** Text on the fixed-color avatar circles (the same in both themes). */
  onAvatar: string;
  /** Behind a camera preview. */
  media: string;
  shadow: string;
};

export const LIGHT: Palette = {
  bg: '#F7F5F0',
  card: '#FFFFFF',
  text: '#1F2421',
  muted: '#6B716D',
  textSoft: '#3D433F',
  border: '#E4E1D8',
  primary: '#2F7D5B',
  primarySoft: '#DDEFE6',
  onPrimary: '#FFFFFF',
  danger: '#C2410C',
  dangerSoft: '#FDE6D8',
  warn: '#B45309',
  warnSoft: '#FEF3C7',
  warnBorder: '#F5D88A',
  onWarn: '#FFFFFF',
  inputBg: '#FFFFFF',
  overlay: 'rgba(20,24,22,0.45)',
  sidebar: '#FBFAF6',
  hover: '#F0EEE7',
  star: '#E0A100',
  fridge: '#4F6170',
  fridgeFill: '#EAF2F7',
  thumb: '#FFFFFF',
  onAvatar: '#FFFFFF',
  media: '#000000',
  shadow: '#000000',
};

export const DARK: Palette = {
  bg: '#121513',
  card: '#1C201E',
  text: '#E9ECEA',
  muted: '#A2AAA5',
  textSoft: '#C8CEC9',
  border: '#343B37',
  primary: '#62C295',
  primarySoft: '#1E3A2D',
  onPrimary: '#0B1A12',
  danger: '#F4956B',
  dangerSoft: '#3E241A',
  warn: '#EDB54F',
  warnSoft: '#3A2F15',
  warnBorder: '#6E5519',
  onWarn: '#1F1606',
  inputBg: '#171B19',
  overlay: 'rgba(0,0,0,0.62)',
  sidebar: '#161917',
  hover: '#242926',
  star: '#F2BC3F',
  fridge: '#A9BCCB',
  fridgeFill: '#22303A',
  thumb: '#EEF1EF',
  onAvatar: '#FFFFFF',
  media: '#000000',
  shadow: '#000000',
};

export function paletteFor(scheme: Scheme): Palette {
  return scheme === 'dark' ? DARK : LIGHT;
}

/**
 * Builds a style object from a palette at most once per scheme, so style sheets
 * stay stable between renders and switching themes is instant.
 */
export function memoPerScheme<T>(build: (c: Palette, scheme: Scheme) => T): (scheme: Scheme) => T {
  const cache: Partial<Record<Scheme, T>> = {};
  return (scheme) => (cache[scheme] ??= build(paletteFor(scheme), scheme));
}

// ---------- Contrast (WCAG 2.x), used by the tests to keep the palettes readable ----------

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Relative luminance of a #RRGGBB color. */
export function luminance(hex: string): number {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`Not a #RRGGBB color: ${hex}`);
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => channel(parseInt(x, 16)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
