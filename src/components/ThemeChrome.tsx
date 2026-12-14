// Connects the color theme to the parts of the app outside our own components:
// navigator headers and tab bar, the status bar, and the saved choice in your profile.

import React, { useEffect, useMemo } from 'react';
import { DarkTheme, DefaultTheme, ThemeProvider as NavigationThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useAppData } from '../state';
import { toThemePref } from './theme';
import { useTheme } from './useTheme';

/** Gives Expo Router's navigators (headers, tab bar, screen backgrounds) the active palette. */
export function NavigationTheme({ children }: { children: React.ReactNode }) {
  const { scheme, colors: C } = useTheme();
  const theme = useMemo(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, primary: C.primary, background: C.bg, card: C.card, text: C.text, border: C.border, notification: C.danger },
    };
  }, [scheme, C]);
  return <NavigationThemeProvider value={theme}>{children}</NavigationThemeProvider>;
}

/** Dark status bar text on the light theme, light text on the dark one. */
export function ThemedStatusBar() {
  const { scheme } = useTheme();
  return <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />;
}

/** Applies the choice saved in your profile once it has loaded (and whenever it changes). */
export function ThemePrefSync() {
  const { ready, profile } = useAppData();
  const { setPref } = useTheme();
  const saved = toThemePref(profile.theme);
  useEffect(() => {
    if (ready) setPref(saved);
  }, [ready, saved, setPref]);
  return null;
}
