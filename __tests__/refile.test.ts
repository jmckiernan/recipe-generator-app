// Food an older version filed in the wrong group gets the right group, and an
// expiry estimated for it, once, at start (repairRefiledItems).

import { migrate } from '../src/db/schema';
import { addItem, listItems, repairRefiledItems } from '../src/db/repo';
import { nodeDb } from './support/nodeDb';

type Row = { name: string; grp: string; category: string; location: string; expires_at: string; dirty: number };

async function setUp() {
  const db = nodeDb();
  await migrate(db);
  // What the old version saved: "flour tortillas" read as Baking (a year in the pantry).
  await addItem(db, { name: 'flour tortilla', group: 'baking', location: 'pantry', purchasedAt: '2026-11-01' });
  await addItem(db, { name: 'almond flour tortilla', group: 'baking', location: 'fridge', purchasedAt: '2026-11-01' });
  // A date read off the package.
  await addItem(db, { name: 'flour wrap', group: 'baking', location: 'pantry', purchasedAt: '2026-11-01', expiresAt: '2026-12-20' });
  // Real flour, and tortillas filed right.
  await addItem(db, { name: 'flour', group: 'baking', location: 'pantry', purchasedAt: '2026-11-01' });
  await addItem(db, { name: 'corn tortilla', location: 'fridge', purchasedAt: '2026-11-01' });
  await db.runAsync('UPDATE items SET dirty = 0');
  const row = async (name: string) => (await db.getFirstAsync<Row>('SELECT * FROM items WHERE name = ?', name))!;
  return { db, row };
}

describe('refiling food an older version filed wrongly', () => {
  it('starts from what the old version saved', async () => {
    const { row } = await setUp();
    expect(await row('flour tortilla')).toMatchObject({ grp: 'baking', expires_at: '2027-11-01' });
  });

  it('moves flour tortillas to Tortillas and estimates their expiry again from the day they were bought', async () => {
    const { db, row } = await setUp();
    expect(await repairRefiledItems(db)).toBe(3);
    // Tortillas: a week in the pantry, three weeks in the fridge. Where they are is kept.
    expect(await row('flour tortilla')).toMatchObject({ grp: 'tortillas', category: 'bread', location: 'pantry', expires_at: '2026-11-08', dirty: 1 });
    expect(await row('almond flour tortilla')).toMatchObject({ grp: 'tortillas', location: 'fridge', expires_at: '2026-11-22', dirty: 1 });
  });

  it('keeps a date read off the package', async () => {
    const { db, row } = await setUp();
    await repairRefiledItems(db);
    expect(await row('flour wrap')).toMatchObject({ grp: 'tortillas', expires_at: '2026-12-20' });
  });

  it('leaves everything else alone', async () => {
    const { db, row } = await setUp();
    await repairRefiledItems(db);
    expect(await row('flour')).toMatchObject({ grp: 'baking', expires_at: '2027-11-01', dirty: 0 });
    expect(await row('corn tortilla')).toMatchObject({ grp: 'tortillas', dirty: 0 });
  });

  it('does nothing the second time', async () => {
    const { db } = await setUp();
    await repairRefiledItems(db);
    await db.runAsync('UPDATE items SET dirty = 0');
    expect(await repairRefiledItems(db)).toBe(0);
    expect(await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM items WHERE dirty = 1')).toEqual({ n: 0 });
  });

  it('shows them as tortillas in My Food', async () => {
    const { db } = await setUp();
    await repairRefiledItems(db);
    const items = await listItems(db);
    expect(items.find((i) => i.name === 'flour tortilla')?.group).toBe('tortillas');
    expect(items.find((i) => i.name === 'flour')?.group).toBe('baking');
  });
});

describe('refiling "cream of" foods', () => {
  async function setUpCream() {
    const db = nodeDb();
    await migrate(db);
    // What the old version saved: "cream of" foods read as cream (ten days), or as chicken (two).
    await addItem(db, { name: 'cream of tartar', group: 'milk_cream', location: 'pantry', purchasedAt: '2026-11-01' });
    await addItem(db, { name: 'cream of wheat', group: 'milk_cream', location: 'pantry', purchasedAt: '2026-11-01' });
    await addItem(db, { name: 'cream of chicken soup', group: 'poultry', location: 'pantry', purchasedAt: '2026-11-01' });
    // Real cream, and coconut milk kept under Milk & cream.
    await addItem(db, { name: 'heavy cream', location: 'fridge', purchasedAt: '2026-11-01' });
    await addItem(db, { name: 'coconut milk', group: 'milk_cream', location: 'fridge', purchasedAt: '2026-11-01' });
    await db.runAsync('UPDATE items SET dirty = 0');
    const row = async (name: string) => (await db.getFirstAsync<Row>('SELECT * FROM items WHERE name = ?', name))!;
    return { db, row };
  }

  it('starts from what the old version saved', async () => {
    const { row } = await setUpCream();
    expect(await row('cream of tartar')).toMatchObject({ grp: 'milk_cream', expires_at: '2026-11-11' });
    expect(await row('cream of chicken soup')).toMatchObject({ grp: 'poultry', expires_at: '2026-11-03' });
  });

  it('moves them to their groups and estimates their expiry again, once', async () => {
    const { db, row } = await setUpCream();
    expect(await repairRefiledItems(db)).toBe(3);
    expect(await row('cream of tartar')).toMatchObject({ grp: 'baking', location: 'pantry', expires_at: '2027-11-01', dirty: 1 });
    expect(await row('cream of wheat')).toMatchObject({ grp: 'breakfast', location: 'pantry', expires_at: '2027-11-01', dirty: 1 });
    expect(await row('cream of chicken soup')).toMatchObject({ grp: 'canned', category: 'grain', expires_at: '2028-10-31', dirty: 1 });
    expect(await repairRefiledItems(db)).toBe(0);
  });

  it('leaves real cream and coconut milk alone', async () => {
    const { db, row } = await setUpCream();
    await repairRefiledItems(db);
    expect(await row('heavy cream')).toMatchObject({ grp: 'milk_cream', dirty: 0 });
    expect(await row('coconut milk')).toMatchObject({ grp: 'milk_cream', dirty: 0 });
  });
});
