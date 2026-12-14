// Picks the app language (your Language setting, else the phone's or browser's
// language) and re-renders the app when it changes. Components get `t` from useT().

import React, { createContext, useContext, useMemo } from 'react';
import { useLocales } from 'expo-localization';
import { resolveLanguage, setLanguage, t, type Lang, type LanguageSetting, type TFunction } from './core';

interface LanguageValue {
  lang: Lang;
  /** The device's own language, for "Automatic". */
  deviceLang: Lang;
  t: TFunction;
}

const Ctx = createContext<LanguageValue | null>(null);

export function LanguageProvider({ setting, children }: { setting: LanguageSetting; children: React.ReactNode }) {
  const locales = useLocales();
  const tags = locales.map((l) => l.languageTag ?? l.languageCode);
  const deviceLang = resolveLanguage(undefined, tags);
  const lang = resolveLanguage(setting, tags);
  // Set before children render, so domain code that calls t() directly sees it too.
  setLanguage(lang);
  // A new `t` per language, so memoized children that depend on it re-render.
  const value = useMemo<LanguageValue>(() => ({ lang, deviceLang, t: (k, p) => t(k, p) }), [lang, deviceLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** `const { t, lang } = useT();` Outside a provider it still works, in the current language. */
export function useT(): LanguageValue {
  const v = useContext(Ctx);
  return v ?? { lang: 'en', deviceLang: 'en', t };
}
