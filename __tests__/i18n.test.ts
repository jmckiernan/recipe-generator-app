// Translation setup: language choice, plurals, placeholders, Spanish coverage,
// and no hard-coded English left in screens and components.

import * as path from 'path';
import { DICTIONARIES, joinList, languageForLocale, resolveLanguage, setLanguage, t, translate, type Plural } from '../src/i18n';
import { scanApp, scanSource } from '../scripts/i18n-scan';

afterEach(() => setLanguage('en'));

describe('language choice', () => {
  test('device language: Spanish if it starts with es, otherwise English', () => {
    expect(languageForLocale('es-MX')).toBe('es');
    expect(languageForLocale('es')).toBe('es');
    expect(languageForLocale('es_419')).toBe('es');
    expect(languageForLocale('ES-us')).toBe('es');
    expect(languageForLocale('en-US')).toBe('en');
    expect(languageForLocale('pt-BR')).toBe('en');
    expect(languageForLocale('est')).toBe('en');
    expect(languageForLocale(undefined)).toBe('en');
  });
  test('Automatic follows the first device language; a fixed setting wins', () => {
    expect(resolveLanguage(undefined, ['es-AR', 'en-US'])).toBe('es');
    expect(resolveLanguage(undefined, ['en-GB', 'es-ES'])).toBe('en');
    expect(resolveLanguage(undefined, [null, 'es-CO'])).toBe('es');
    expect(resolveLanguage(undefined, [])).toBe('en');
    expect(resolveLanguage('en', ['es-MX'])).toBe('en');
    expect(resolveLanguage('es', ['en-US'])).toBe('es');
    expect(resolveLanguage('fr', ['es-MX'])).toBe('es');
  });
});

describe('plurals and placeholders', () => {
  test('servings', () => {
    expect(translate('en', 'common.servings', { count: 1 })).toBe('1 serving');
    expect(translate('en', 'common.servings', { count: 2 })).toBe('2 servings');
    expect(translate('es', 'common.servings', { count: 1 })).toBe('1 porción');
    expect(translate('es', 'common.servings', { count: 4 })).toBe('4 porciones');
    expect(translate('es', 'common.servings', { count: 0 })).toBe('0 porciones');
  });
  test('friends joined', () => {
    expect(translate('en', 'common.friendsJoined', { count: 1 })).toBe('1 friend joined');
    expect(translate('en', 'common.friendsJoined', { count: 2 })).toBe('2 friends joined');
    expect(translate('es', 'common.friendsJoined', { count: 1 })).toBe('Se unió 1 amigo');
    expect(translate('es', 'common.friendsJoined', { count: 2 })).toBe('Se unieron 2 amigos');
  });
  test('t follows the active language', () => {
    expect(t('common.save')).toBe('Save');
    setLanguage('es');
    expect(t('common.save')).toBe('Guardar');
    expect(t('lang.fromDevice', { language: 'English' })).toContain('English');
  });
  test('lists', () => {
    expect(joinList(['a', 'b', 'c'], 'en')).toBe('a, b and c');
    expect(joinList(['a', 'b', 'c'], 'es')).toBe('a, b y c');
    expect(joinList(['a'], 'es')).toBe('a');
  });
});

type Node = string | Plural | { [k: string]: Node };
function leaves(node: Node, prefix = ''): [string, string][] {
  if (typeof node === 'string') return [[prefix, node]];
  return Object.entries(node).flatMap(([k, v]) => leaves(v as Node, prefix ? `${prefix}.${k}` : k));
}
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

describe('Spanish dictionary', () => {
  const en = new Map(leaves(DICTIONARIES.en as unknown as Node));
  const es = new Map(leaves(DICTIONARIES.es as unknown as Node));
  test('has every English key and no extras', () => {
    expect([...en.keys()].filter((k) => !es.has(k))).toEqual([]);
    expect([...es.keys()].filter((k) => !en.has(k))).toEqual([]);
  });
  test('uses the same {placeholders}', () => {
    const wrong = [...en].filter(([k, v]) => es.has(k) && holes(v) !== holes(es.get(k)!)).map(([k]) => k);
    expect(wrong).toEqual([]);
  });
  test('no empty strings', () => {
    expect([...es].filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([]);
  });
});

describe('hard-coded English in screens', () => {
  test('the scanner finds text in tags, props, options and alerts', () => {
    const src = `
      export default function X() {
        Alert.alert('Oops', 'Try again');
        return (<View>
          <Text>Hello there</Text>
          <Text>{busy ? 'Saving' : t('common.save')}</Text>
          <Button label="Delete it" />
          <Stack.Screen options={{ title: 'Recipe' }} />
          <Text>{t('common.save')} · 2×</Text>
          <Text>Already Dinner</Text>
        </View>);
      }`;
    expect(scanSource('x.tsx', src).map((f) => f.text)).toEqual(['Oops', 'Try again', 'Hello there', 'Saving', 'Delete it', 'Recipe']);
  });
  test('every screen and component goes through t()', () => {
    const findings = scanApp(path.resolve(__dirname, '..'));
    expect(findings.map((f) => `${f.file}:${f.line} ${f.text}`)).toEqual([]);
  });
});
