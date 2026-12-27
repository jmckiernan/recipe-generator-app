// One entry per food on My food, with each purchase (its own day and date) inside, and
// food from a receipt dated from the day on the receipt.

import { addReceipt, repairReceiptDays } from '../src/db/prices';
import * as repo from '../src/db/repo';
import { migrate } from '../src/db/schema';
import { describeTotal, foodEntries } from '../src/domain/inventory';
import { nodeDb } from './support/nodeDb';

const today = new Date(2026, 11, 26);

async function open() {
  const db = nodeDb();
  await migrate(db);
  return db;
}
const receipt = (date: string, name = 'blueberries', count = 1) => ({ store: 'Safeway', date, lines: [{ name, count, price: 3.99 }] });

describe('one entry per food', () => {
  test('blueberries bought three times: one entry, three purchases, soonest first', async () => {
    const db = await open();
    await addReceipt(db, receipt('2026-12-26', 'blueberries', 2), today);
    await addReceipt(db, receipt('2026-12-12', 'Blueberry'), today);
    await addReceipt(db, receipt('2026-12-14'), today);
    const entries = foodEntries(await repo.listItems(db));
    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('blueberry');
    expect(entries[0].items.map((i) => [i.purchasedAt, i.expiresAt, i.count])).toEqual([
      ['2026-12-12', '2026-12-16', 1],
      ['2026-12-14', '2026-12-18', 1],
      ['2026-12-26', '2026-12-30', 2],
    ]);
    expect(describeTotal(entries[0].items)).toBe('4');
  });

  test('another food, or the same food in another place, is another entry', async () => {
    const db = await open();
    await repo.addItems(db, [{ name: 'blueberry' }, { name: 'blackberry' }, { name: 'blueberry', location: 'freezer' }]);
    expect(foodEntries(await repo.listItems(db)).map((e) => e.key).sort()).toEqual(['freezer|blueberry', 'fridge|blackberry', 'fridge|blueberry']);
  });

  test('the total counts part-used ones', () => {
    const full = { count: 2, qtyLevel: 'full' as const };
    const half = { count: 1, qtyLevel: 'half' as const };
    expect(describeTotal([full, half])).toBe('2 + ½');
    expect(describeTotal([half, half])).toBe('1');
    expect(describeTotal([full, half, half])).toBe('3');
  });
});

describe('food from receipts scanned before their day was kept', () => {
  async function scannedLate() {
    const db = await open();
    await addReceipt(db, receipt('2026-12-12'), today);
    // As the app saved it then: bought the day it was scanned.
    await db.runAsync("UPDATE items SET purchased_at = '2026-12-15', expires_at = '2026-12-19', dirty = 0");
    return db;
  }

  test('gets the receipt’s day and an estimate from it, once', async () => {
    const db = await scannedLate();
    expect(await repairReceiptDays(db)).toBe(1);
    expect((await repo.listItems(db))[0]).toMatchObject({ purchasedAt: '2026-12-12', expiresAt: '2026-12-16' });
    expect(await db.getAllAsync('SELECT dirty FROM items')).toEqual([{ dirty: 1 }]);
    expect(await repairReceiptDays(db)).toBe(0);
  });

  test('keeps a date you set', async () => {
    const db = await scannedLate();
    await repo.updateItem(db, (await repo.listItems(db))[0].id, { expiresAt: '2026-12-24' });
    await repairReceiptDays(db);
    expect((await repo.listItems(db))[0]).toMatchObject({ purchasedAt: '2026-12-12', expiresAt: '2026-12-24' });
  });

  test('leaves food that isn’t from a receipt alone', async () => {
    const db = await open();
    await repo.addItem(db, { name: 'blueberry', purchasedAt: '2026-12-01' });
    expect(await repairReceiptDays(db)).toBe(0);
  });
});
