// The household's members kept on the phone (src/db/householdMembers.ts): their
// allergies must count after a restart, before the household's list arrives or offline.

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from '../src/db/schema';
import { loadSavedMembers, saveMembers } from '../src/db/householdMembers';
import type { Member } from '../src/domain/household';
import { nodeDb } from './support/nodeDb';

const ana: Member = { userId: 'u-ana', displayName: 'Ana', allergies: ['peanuts', 'shellfish'], dislikes: ['olives'], portion: 'small', mild: true };
const ben: Member = { userId: 'u-ben', displayName: 'Ben', allergies: [] };

test('the members last seen are there after the app is closed and opened again', async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'fc-members-')), 'app.db');
  const first = nodeDb(file);
  await migrate(first);
  expect(await loadSavedMembers(first)).toBeNull();
  await saveMembers(first, { householdId: 'h1', members: [ana, ben] });
  first.closeSync();

  const again = nodeDb(file);
  const saved = await loadSavedMembers(again);
  expect(saved?.householdId).toBe('h1');
  expect(saved?.members.map((m) => [m.userId, m.allergies])).toEqual([
    ['u-ana', ['peanuts', 'shellfish']],
    ['u-ben', []],
  ]);
  expect(saved?.members[0]).toMatchObject({ dislikes: ['olives'], portion: 'small', mild: true });
});

test('a newer list replaces the old one, and leaving the household clears it', async () => {
  const db = nodeDb();
  await migrate(db);
  await saveMembers(db, { householdId: 'h1', members: [ana] });
  await saveMembers(db, { householdId: 'h1', members: [ana, ben] });
  expect((await loadSavedMembers(db))?.members).toHaveLength(2);
  await saveMembers(db, null);
  expect(await loadSavedMembers(db)).toBeNull();
});

test('a damaged saved list reads as none, and odd entries are left out', async () => {
  const db = nodeDb();
  await migrate(db);
  const put = (value: string) =>
    db.runAsync('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', 'household_members', value);
  await put('{not json');
  expect(await loadSavedMembers(db)).toBeNull();
  await put(JSON.stringify({ members: [ana] }));
  expect(await loadSavedMembers(db)).toBeNull();
  await put(JSON.stringify({ householdId: 'h1', members: [null, { displayName: 'no id' }, { userId: 'u-x', allergies: ['egg', 3, null] }] }));
  expect((await loadSavedMembers(db))?.members).toEqual([{ userId: 'u-x', displayName: '', allergies: ['egg'], dislikes: [], portion: undefined, mild: false }]);
});
