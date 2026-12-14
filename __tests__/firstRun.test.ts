// First-run setup: only a truly fresh start opens it by itself. Anyone who already
// has food, a profile, or any other history must never see it automatically.

import { readFileSync } from 'fs';
import { join } from 'path';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { savePerson } from '../src/db/people';
import { firstRunSignals, setFirstRunState } from '../src/db/firstRun';
import { addTyped, choicesWith, shouldOfferFirstRun, toggleIn, type FirstRunSignals } from '../src/domain/firstRun';
import { addFoodText } from '../src/lib/addFoodText';
import { FEATURE_GUIDE } from '../src/data/featureGuide';
import { t } from '../src/i18n';
import { nodeDb } from './support/nodeDb';

const FRESH: FirstRunSignals = { items: 0, hasProfile: false, otherUse: 0, signedIn: false };

async function freshDb() {
  const db = nodeDb();
  await migrate(db);
  return db;
}

async function offered(db: Awaited<ReturnType<typeof freshDb>>, signedIn = false) {
  return shouldOfferFirstRun(await firstRunSignals(db, signedIn));
}

describe('who gets the setup automatically', () => {
  test('a brand-new install does', async () => {
    expect(shouldOfferFirstRun(FRESH)).toBe(true);
    expect(await offered(await freshDb())).toBe(true);
  });

  test('only once: after it has opened, been skipped or finished, never again', async () => {
    for (const state of ['shown', 'skipped', 'done'] as const) {
      const db = await freshDb();
      await setFirstRunState(db, state);
      expect(await offered(db)).toBe(false);
    }
  });

  test('existing users with food never see it', async () => {
    const db = await freshDb();
    await repo.addItem(db, { name: 'milk' });
    expect(await offered(db)).toBe(false);
  });

  test('food that was used up or deleted still counts as an existing user', async () => {
    const db = await freshDb();
    await repo.addItem(db, { name: 'milk' });
    const [milk] = await repo.listItems(db);
    await repo.removeItem(db, milk, 'used');
    expect(await repo.listItems(db)).toHaveLength(0);
    expect(await offered(db)).toBe(false);

    const db2 = await freshDb();
    await repo.addItem(db2, { name: 'eggs' });
    await repo.deleteItems(db2, (await repo.listItems(db2)).map((i) => i.id));
    expect(await offered(db2)).toBe(false);
  });

  test('existing users with a profile never see it, even with no food', async () => {
    const db = await freshDb();
    await repo.saveProfile(db, { ...repo.DEFAULT_PROFILE, allergies: ['peanuts'] });
    expect(await offered(db)).toBe(false);
    // Even a profile that only holds the defaults (e.g. a reminder time was tapped).
    const db2 = await freshDb();
    await repo.saveProfile(db2, repo.DEFAULT_PROFILE);
    expect(await offered(db2)).toBe(false);
  });

  test('any other history means an existing user', async () => {
    const uses: ((db: Awaited<ReturnType<typeof freshDb>>) => Promise<unknown>)[] = [
      (db) => repo.addToShopping(db, [{ name: 'bread' }]),
      (db) => savePerson(db, { name: 'Sam', allergies: [], dislikes: [], portion: 'child', mild: false }),
      (db) => db.runAsync("INSERT INTO cook_log (recipe_id, title, cooked_at) VALUES ('x', 'X', '2026-12-01')"),
      (db) => db.runAsync("INSERT INTO ratings (recipe_id, stars, tags, ingredients, rated_at) VALUES ('x', 5, '[]', '[]', '2026-12-01')"),
      (db) => db.runAsync("INSERT INTO settings (key, value) VALUES ('sync_cursor_items', '2026-12-01')"),
    ];
    for (const use of uses) {
      const db = await freshDb();
      await use(db);
      expect(await offered(db)).toBe(false);
    }
  });

  test('signed in (data may still be syncing down): not shown', async () => {
    expect(await offered(await freshDb(), true)).toBe(false);
  });

  test('settings the app writes by itself on first launch do not count as use', async () => {
    const db = await freshDb();
    await db.runAsync("INSERT INTO settings (key, value) VALUES ('app_settings_checked_at', '2026-12-13')");
    expect(await offered(db)).toBe(true);
  });
});

describe('setup choices', () => {
  test('toggling and typing are case-insensitive and keep order', () => {
    expect(toggleIn(['salt', 'pepper'], 'Pepper')).toEqual(['salt']);
    expect(toggleIn(['salt'], 'Rice')).toEqual(['salt', 'rice']);
    expect(addTyped(['salt'], ' Kiwi, salt,, mango ')).toEqual(['salt', 'kiwi', 'mango']);
  });

  test('custom choices show next to the suggestions', () => {
    expect(choicesWith(['salt', 'pepper'], ['Salt', 'sumac'])).toEqual(['salt', 'pepper', 'sumac']);
  });

  test('quick add from the setup adds food like My Food does', async () => {
    const db = await freshDb();
    expect(await addFoodText(db, '2 onions, milk')).toEqual(['onion', 'milk']);
    const items = await repo.listItems(db);
    expect(items.map((i) => i.name).sort()).toEqual(['milk', 'onion']);
    expect(items.find((i) => i.name === 'onion')?.count).toBe(2);
  });
});

test('the setup is reachable from Taste & settings and in the feature guide', () => {
  const profile = readFileSync(join(__dirname, '..', 'src', 'app', '(tabs)', 'profile.tsx'), 'utf8');
  expect(profile).toMatch(/href="\/setup"/);
  // The card's text lives in the dictionary now (account.profile.setupAgain).
  expect(profile).toMatch(/account\.profile\.setupAgain/);
  expect(t('account.profile.setupAgain')).toBe('Run setup again');
  const f = FEATURE_GUIDE.flatMap((g) => g.features).find((x) => x.id === 'first-run');
  expect(f?.href).toBe('/setup');
});
