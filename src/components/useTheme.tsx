// The active color theme: follows the device (or browser) unless the person picked
// Light or Dark in Taste & settings. Switching re-renders every screen at once.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, Platform, StyleSheet, useColorScheme } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { memoPerScheme, paletteFor, resolveScheme, toThemePref, type Palette, type Scheme, type ThemePref } from './theme';

type ThemeValue = {
  /** What is showing now. */
  scheme: Scheme;
  colors: Palette;
  /** What the person picked (system = follow the device). */
  pref: ThemePref;
  setPref: (pref: ThemePref) => void;
};

/** Web only: remembers the choice so the first paint (before the database opens) already matches. */
export const THEME_CACHE_KEY = 'fridgechef-theme';

function cachedPref(): ThemePref {
  if (Platform.OS !== 'web') return 'system';
  try {
    return toThemePref(globalThis.localStorage?.getItem(THEME_CACHE_KEY));
  } catch {
    return 'system';
  }
}

const fallback: ThemeValue = { scheme: 'light', colors: paletteFor('light'), pref: 'system', setPref: () => {} };
const ThemeContext = createContext<ThemeValue>(fallback);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [pref, setPrefState] = useState<ThemePref>(cachedPref);
  const system = useColorScheme();
  const scheme = resolveScheme(pref, system);

  const setPref = useCallback((next: ThemePref) => {
    setPrefState(next);
    if (Platform.OS === 'web') {
      try {
        globalThis.localStorage?.setItem(THEME_CACHE_KEY, next);
      } catch {
        // Storage can be blocked; the choice still applies for this visit.
      }
    }
  }, []);

  // Phones: native pieces (alerts, keyboards, pickers) follow the choice too.
  // 'unspecified' hands control back to the device setting.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    Appearance.setColorScheme?.(pref === 'system' ? 'unspecified' : pref);
  }, [pref]);

  // The window behind the app (seen during screen transitions and keyboard animations).
  useEffect(() => {
    const colors = paletteFor(scheme);
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const root = document.documentElement;
      root.setAttribute('data-theme', scheme);
      root.style.colorScheme = scheme;
      root.style.backgroundColor = colors.bg;
      document.body.style.backgroundColor = colors.bg;
    }
  }, [scheme]);

  const value = useMemo<ThemeValue>(() => ({ scheme, colors: paletteFor(scheme), pref, setPref }), [scheme, pref, setPref]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}

/** The active palette. Call it at the top of a component: `const C = useColors();`. */
export function useColors(): Palette {
  return useContext(ThemeContext).colors;
}

/**
 * A style sheet built from the palette, made once per scheme:
 *   const useStyles = makeStyles((C) => ({ box: { backgroundColor: C.card } }));
 *   function Thing() { const s = useStyles(); ... }
 */
type NamedStyles = Parameters<typeof StyleSheet.create>[0];

export function makeStyles<S extends NamedStyles>(build: (c: Palette) => S & NamedStyles): () => Readonly<S> {
  const forScheme = memoPerScheme((c) => StyleSheet.create(build(c)));
  return function useStyles() {
    return forScheme(useContext(ThemeContext).scheme);
  };
}
