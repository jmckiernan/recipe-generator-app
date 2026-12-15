// The Admin screen's feature guide should cover every screen, and its links
// should all open a screen that exists.

import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { FEATURE_GUIDE, searchFeatures } from '../src/data/featureGuide';

const APP = join(__dirname, '..', 'src', 'app');

/** Every screen's address, from the files in src/app (Expo Router). */
function screens(dir = APP): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return screens(full);
    // Layouts and Expo Router's special files (+not-found) aren't addresses.
    if (!name.endsWith('.tsx') || name === '_layout.tsx' || name.startsWith('+')) return [];
    const path = relative(APP, full)
      .replace(/\.tsx$/, '')
      .split(/[\\/]/)
      .filter((part) => !/^\(.*\)$/.test(part)) // groups like (tabs) aren't in the address
      .join('/');
    return ['/' + path.replace(/(^|\/)index$/, '')];
  });
}

// Screens reached from other features rather than having one of their own.
// (/i/[code] is an invite link, covered by the "Invite a friend" feature; one account
// in Admin opens from People, one bank recipe from Recipe bank; /admin/guide is this guide itself.)
const NOT_LINKED = ['/recipe/[id]', '/cook/[id]', '/i/[code]', '/admin/user/[id]', '/admin/bank/[id]', '/admin/guide'];

const features = FEATURE_GUIDE.flatMap((g) => g.features);
const links = new Set(features.map((f) => f.href).filter((h): h is string => typeof h === 'string'));

test('every screen is in the feature guide', () => {
  const missing = screens().filter((s) => !NOT_LINKED.includes(s) && !links.has(s));
  expect(missing).toEqual([]);
});

test('every link in the guide opens a screen that exists', () => {
  const all = new Set(screens());
  expect([...links].filter((l) => !all.has(l))).toEqual([]);
});

test('every feature says how it works and how to check it', () => {
  for (const f of features) {
    expect(f.name && f.where).toBeTruthy();
    expect(f.how.length).toBeGreaterThan(0);
    expect(f.check.length).toBeGreaterThan(0);
  }
  const ids = features.map((f) => f.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('search finds features by any words in them', () => {
  const found = searchFeatures(FEATURE_GUIDE, 'receipt photo');
  expect(found.flatMap((g) => g.features.map((f) => f.id))).toContain('scan-receipt');
  expect(searchFeatures(FEATURE_GUIDE, '')).toBe(FEATURE_GUIDE);
  expect(searchFeatures(FEATURE_GUIDE, 'zzzz-nothing')).toEqual([]);
});
