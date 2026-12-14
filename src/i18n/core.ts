// Translation core: typed English/Spanish dictionaries, plurals and {placeholders}.
// Pure (no React, no Expo), so domain code, notifications and tests can use it.
//
//   t('common.save')                              → 'Save' / 'Guardar'
//   t('plan.servings', { count: 2 })              → '2 servings' / '2 porciones'
//   t('tonight.readyIn', { time: '20 min' })      → 'Ready in 20 min' / 'Listo en 20 min'
//
// The active language is module state, set by <LanguageProvider> (src/i18n/LanguageProvider.tsx)
// from your setting or the device. Components call useT() so they re-render when it changes;
// domain functions call t() directly and read the language at call time.

import { en, es, type Dictionary } from './dictionary';

export type Lang = 'en' | 'es';
/** The Language setting: a fixed language, or undefined for "Automatic" (the device's). */
export type LanguageSetting = Lang | undefined;

/** A string with a singular and a plural form; {count} is filled in. */
export interface Plural {
  one: string;
  other: string;
}

type Leaf = string | Plural;
type Join<P extends string, K extends string> = P extends '' ? K : `${P}.${K}`;
/** Every key in the dictionary, e.g. 'common.save' | 'plan.servings'. */
type Paths<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends Leaf ? Join<P, K> : Paths<T[K], Join<P, K>>;
}[keyof T & string];
export type TKey = Paths<Dictionary>;
export type TParams = Record<string, string | number | null | undefined>;

const DICTS: Record<Lang, Dictionary> = { en, es };

let current: Lang = 'en';
export const getLanguage = (): Lang => current;
/** Called by LanguageProvider (and tests). */
export function setLanguage(lang: Lang): void {
  current = lang;
}

/** "es-MX" / "es" / "ES_us" → 'es'; anything else (or nothing) → 'en'. */
export function languageForLocale(locale: string | null | undefined): Lang {
  return locale && /^es(\b|[-_]|$)/i.test(locale.trim()) ? 'es' : 'en';
}

/** Your setting wins; Automatic follows the first device/browser language. */
export function resolveLanguage(setting: LanguageSetting | string | null | undefined, deviceLocales: (string | null | undefined)[]): Lang {
  if (setting === 'en' || setting === 'es') return setting;
  return languageForLocale(deviceLocales.find((l) => !!l));
}

/** BCP-47 tag for Intl formatting and speech recognition. */
export const localeTag = (lang: Lang = current): string => (lang === 'es' ? 'es-MX' : 'en-US');

/** Plural category. English and Spanish both use one/other for whole numbers we show. */
export const pluralCategory = (n: number): keyof Plural => (Math.abs(n) === 1 ? 'one' : 'other');

/** Fill {name} placeholders. Unknown placeholders are left as they are. */
export function interpolate(s: string, params?: TParams): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => {
    const v = params[k];
    return v === undefined || v === null ? m : String(v);
  });
}

function lookup(dict: Dictionary, key: string): Leaf | undefined {
  let node: unknown = dict;
  for (const part of key.split('.')) {
    if (node && typeof node === 'object' && part in (node as object)) node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === 'string' || (node && typeof node === 'object' && 'other' in node) ? (node as Leaf) : undefined;
}

/** Translate a key in the active language (or `lang`). Falls back to English, then to the key. */
export function translate(lang: Lang, key: TKey, params?: TParams): string {
  const leaf = lookup(DICTS[lang], key) ?? lookup(DICTS.en, key);
  if (leaf === undefined) return key;
  if (typeof leaf === 'string') return interpolate(leaf, params);
  const count = Number(params?.count ?? 0);
  return interpolate(leaf[pluralCategory(count)], params);
}

export const t = (key: TKey, params?: TParams): string => translate(current, key, params);
export type TFunction = typeof t;

/** Join a list the way a sentence does: "a, b and c" / "a, b y c". */
export function joinList(items: string[], lang: Lang = current): string {
  if (items.length <= 1) return items.join('');
  const and = lang === 'es' ? ' y ' : ' and ';
  return `${items.slice(0, -1).join(', ')}${and}${items[items.length - 1]}`;
}

/** The raw dictionaries, for tests. */
export const DICTIONARIES = DICTS;
