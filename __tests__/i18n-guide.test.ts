// The Admin screen's feature guide in Spanish (src/data/featureGuide.ts,
// src/i18n/locales/guide.ts), and that English stays as it was.

import { featureGuide, FEATURE_GUIDE, searchFeatures } from '../src/data/featureGuide';
import { setLanguage, t } from '../src/i18n';

afterEach(() => setLanguage('en'));

const features = (groups: ReturnType<typeof featureGuide>) => groups.flatMap((g) => g.features);

test('the guide follows the active language', () => {
  expect(featureGuide()[0].features[0].name).toBe('When to offer AI ideas');
  setLanguage('es');
  const es = featureGuide();
  expect(es.find((g) => g.id === 'food')?.title).toBe('Mi comida');
  expect(features(es).find((f) => f.id === 'quick-add')?.name).toBe('Agregar rápido');
  expect(t('guide.ui.title')).toBe('Guía de funciones');
  expect(t('guide.ui.intro', { total: 67 })).toContain('Las 67 funciones');
  // FEATURE_GUIDE is always English.
  expect(FEATURE_GUIDE.find((g) => g.id === 'food')?.title).toBe('My Food');
});

test('Spanish has every entry, with the same ids, links and number of lines', () => {
  const en = features(featureGuide('en'));
  const es = features(featureGuide('es'));
  expect(es.map((f) => f.id)).toEqual(en.map((f) => f.id));
  es.forEach((f, i) => {
    expect(f.href).toBe(en[i].href);
    expect(f.how).toHaveLength(en[i].how.length);
    expect(f.check).toHaveLength(en[i].check.length);
    expect(!!f.needs).toBe(!!en[i].needs);
    expect(f.name).not.toBe('');
  });
});

test('shared setup notes are filled in, in the same language', () => {
  const en = features(featureGuide('en')).find((f) => f.id === 'scan-receipt')!;
  const es = features(featureGuide('es')).find((f) => f.id === 'scan-receipt')!;
  expect(en.needs).toMatch(/^The AI server: EXPO_PUBLIC_AI_URL/);
  expect(es.needs).toMatch(/^El servidor de IA: EXPO_PUBLIC_AI_URL/);
  const signIn = features(featureGuide('es')).find((f) => f.id === 'sign-in')!;
  expect(signIn.needs).toContain('Inicio de sesión (Hogar)');
  expect(signIn.needs).toContain('{{ .Token }}');
  expect(features(featureGuide('es')).every((f) => !/\{(ai|signIn)\}/.test(f.needs ?? ''))).toBe(true);
});

test('the Spanish feature is in the guide, in both languages', () => {
  const en = features(featureGuide('en')).find((f) => f.id === 'spanish')!;
  const es = features(featureGuide('es')).find((f) => f.id === 'spanish')!;
  expect(en.name).toBe('Spanish');
  expect(en.where).toBe('Taste & settings → Language');
  expect(en.href).toBe('/profile');
  expect(es.name).toBe('Español');
  expect(es.where).toBe('Gustos y ajustes → Idioma');
  expect(es.how.join(' ')).toMatch(/siguen en inglés/);
});

test('search works on the Spanish guide, with or without accents', () => {
  const es = featureGuide('es');
  const ids = (q: string) => features(searchFeatures(es, q)).map((f) => f.id);
  expect(ids('ticket foto')).toContain('scan-receipt');
  expect(ids('codigo de barras')).toContain('scan-barcode');
  expect(ids('código de barras')).toContain('scan-barcode');
  expect(ids('idioma')).toContain('spanish');
});
