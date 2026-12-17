// Prices on the phone (db/prices) and shared with the household: a receipt adds food that
// remembers what it cost, tossing it keeps that, and prices sync like My food does.

import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { addReceipt, addTypedPrice, deletePurchase, listPurchases, setPaid } from '../src/db/prices';
import { MissingTableError, syncOnce, type RemoteStore, type Table, type WireRow } from '../src/sync/engine';
import { prepareForHousehold, sqliteLocalStore } from '../src/sync/localStore';
import { itemValue, setPriceBook, wasteCost } from '../src/domain/cost';
import { nodeDb } from './support/nodeDb';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseRemote } from '../src/sync/householdApi';

function fakeServer() {
  const tables = Object.fromEntries(
    (['items', 'shopping', 'recipes', 'waste_log', 'bookmarks', 'household_people', 'prices', 'meals_out'] as Table[]).map((t) => [t, new Map<string, WireRow>()]),
  ) as Record<Table, Map<string, WireRow>>;
  let clock = Date.parse('2026-12-16T12:00:00.000Z');
  const server: RemoteStore & { tables: typeof tables } = {
    tables,
    async upsert(table, rows) {
      for (const r of rows) {
        clock += 1;
        tables[table].set(`${r.household_id}/${r.id}`, { ...r, updated_at: new Date(clock).toISOString() });
      }
    },
    async changedSince(table, hid, since, limit) {
      return [...tables[table].values()]
        .filter((r) => r.household_id === hid && (r.updated_at ?? '') > since)
        .sort((a, b) => (a.updated_at ?? '').localeCompare(b.updated_at ?? ''))
        .slice(0, limit);
    },
  };
  return server;
}

async function phone() {
  const db = nodeDb();
  await migrate(db);
  return { db, local: sqliteLocalStore(db) };
}

const HH = 'house-1';
const today = new Date(2026, 11, 16);

afterEach(() => setPriceBook([]));

describe('a receipt on the phone', () => {
  it('adds the food and saves what each line cost, without changing My food', async () => {
    const { db } = await phone();
    await addReceipt(
      db,
      {
        store: '  Safeway ',
        date: '2026-12-14',
        currency: 'usd',
        lines: [
          { name: 'Greek Yogurt', count: 1, price: 5.49, brand: 'Fage', size: '32 oz' },
          { name: 'egg', count: 12, price: 3.99, size: '12 ct' },
          { name: 'banana', count: 6, price: 1.62, weightLb: 2.7 },
          { name: 'mystery', count: 1, price: 0 }, // unreadable: added, no price
        ],
      },
      today,
    );
    const items = await repo.listItems(db);
    expect(items.map((i) => i.name).sort()).toEqual(['banana', 'egg', 'greek yogurt', 'mystery']);
    // Brand and size stay with the price; My food looks as before.
    const yogurt = items.find((i) => i.name === 'greek yogurt')!;
    expect(yogurt.brand).toBeUndefined();
    expect(yogurt.size).toBeUndefined();
    expect(yogurt.priceId).toBeTruthy();
    expect(items.find((i) => i.name === 'mystery')!.priceId).toBeUndefined();

    const prices = await listPurchases(db);
    expect(prices).toHaveLength(3);
    expect(new Set(prices.map((p) => p.receipt)).size).toBe(1);
    expect(prices.find((p) => p.uid === yogurt.priceId)).toMatchObject({
      name: 'greek yogurt',
      brand: 'Fage',
      size: '32 oz',
      store: 'Safeway',
      paid: 5.49,
      count: 1,
      boughtAt: '2026-12-14',
      source: 'receipt',
      currency: 'USD',
    });
    expect(prices.find((p) => p.name === 'banana')).toMatchObject({ weightLb: 2.7, count: 6 });
  });

  it('uses today for a date it cannot trust', async () => {
    const { db } = await phone();
    await addReceipt(db, { date: '2031-01-01', lines: [{ name: 'milk', count: 1, price: 3 }] }, today);
    expect((await listPurchases(db))[0]).toMatchObject({ boughtAt: '2026-12-16', currency: 'USD' });
  });

  it('keeps what tossed food cost', async () => {
    const { db } = await phone();
    await addReceipt(db, { lines: [{ name: 'steak', count: 1, price: 20, weightLb: 1.6 }] }, today);
    setPriceBook(await listPurchases(db));
    const steak = (await repo.listItems(db))[0];
    expect(itemValue(steak)).toBeCloseTo(20);
    await repo.removeItem(db, steak, 'tossed');
    const log = await repo.wasteLog(db);
    expect(log[0].priceId).toBe(steak.priceId);
    expect(wasteCost(log).month).toBeCloseTo(20);
  });

  it('types, fixes and removes prices', async () => {
    const { db } = await phone();
    await addTypedPrice(db, { name: ' Chicken Breasts ', paid: 9.5, store: 'Aldi', size: '2 lb' }, today);
    await addTypedPrice(db, { name: 'milk', paid: 0 }, today); // not a price
    await addTypedPrice(db, { name: '', paid: 3 }, today);
    let prices = await listPurchases(db);
    expect(prices).toHaveLength(1);
    expect(prices[0]).toMatchObject({ name: 'chicken breast', paid: 9.5, store: 'Aldi', source: 'typed', boughtAt: '2026-12-16' });
    await setPaid(db, prices[0].uid, 8.75);
    await setPaid(db, prices[0].uid, -1); // ignored
    prices = await listPurchases(db);
    expect(prices[0].paid).toBe(8.75);
    await deletePurchase(db, prices[0].uid);
    expect(await listPurchases(db)).toEqual([]);
  });
});

describe('prices in the household', () => {
  it('shares prices and the food they came with, including fixes and removals', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    await prepareForHousehold(a.db);
    await prepareForHousehold(b.db);
    await addReceipt(a.db, { store: 'Costco', lines: [{ name: 'egg', count: 24, price: 6.49, brand: 'Kirkland Signature', size: '24 ct' }] }, today);
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH);

    const [onB] = await listPurchases(b.db);
    expect(onB).toMatchObject({ name: 'egg', paid: 6.49, count: 24, brand: 'Kirkland Signature', store: 'Costco' });
    const eggsB = (await repo.listItems(b.db))[0];
    expect(eggsB.priceId).toBe(onB.uid);
    const wire = [...server.tables.prices.values()][0];
    expect(wire).toMatchObject({ household_id: HH, id: onB.uid, paid: 6.49, currency: 'USD', source: 'receipt' });
    expect([...server.tables.items.values()][0].price_id).toBe(onB.uid);

    // B fixes a misread price; A sees it. A removes it; it's gone on B.
    await setPaid(b.db, onB.uid, 5.99);
    await syncOnce(b.local, server, HH);
    await syncOnce(a.local, server, HH);
    expect((await listPurchases(a.db))[0].paid).toBe(5.99);
    await deletePurchase(a.db, onB.uid);
    await syncOnce(a.local, server, HH);
    await syncOnce(b.local, server, HH);
    expect(await listPurchases(b.db)).toEqual([]);
    // The food stays.
    expect((await repo.listItems(b.db)).map((i) => i.name)).toEqual(['egg']);
  });

  it('keeps prices on the phone until the household database has the table', async () => {
    const server = fakeServer();
    const a = await phone();
    await prepareForHousehold(a.db);
    await addTypedPrice(a.db, { name: 'milk', paid: 3.49 }, today);
    const upsert = server.upsert.bind(server);
    const changed = server.changedSince.bind(server);
    server.upsert = async (t, rows) => {
      if (t === 'prices') throw new MissingTableError('relation "public.prices" does not exist');
      return upsert(t, rows);
    };
    server.changedSince = async (t, ...rest) => {
      if (t === 'prices') throw new MissingTableError('relation "public.prices" does not exist');
      return changed(t, ...rest);
    };
    await syncOnce(a.local, server, HH);
    expect(server.tables.prices.size).toBe(0);
    expect(await listPurchases(a.db)).toHaveLength(1);
    server.upsert = upsert;
    server.changedSince = changed;
    await syncOnce(a.local, server, HH);
    expect([...server.tables.prices.values()][0]).toMatchObject({ name: 'milk', paid: 3.49 });
  });

  it('keeps an item’s price when the household database leaves price_id out', async () => {
    const server = fakeServer();
    const a = await phone();
    const b = await phone();
    await prepareForHousehold(a.db);
    await addReceipt(a.db, { lines: [{ name: 'milk', count: 1, price: 3.49 }] }, today);
    await syncOnce(a.local, server, HH);
    const priceId = (await repo.listItems(a.db))[0].priceId;
    // A household database from before 0023 has no price_id column: rows come back without it.
    for (const [k, r] of server.tables.items) {
      const { price_id: _drop, ...rest } = r;
      server.tables.items.set(k, { ...rest, updated_at: '2026-12-16T13:00:00.000Z' } as WireRow);
    }
    await syncOnce(a.local, server, HH);
    expect((await repo.listItems(a.db))[0].priceId).toBe(priceId);
    await syncOnce(b.local, server, HH);
    expect((await repo.listItems(b.db))[0].priceId).toBeUndefined();
  });
});

describe('a household database from before prices (0023 not run)', () => {
  // Fakes Supabase: refuses any row with a column it doesn't have.
  function database(columns: Record<string, string[]>) {
    const sent: Record<string, unknown>[][] = [];
    const sb = {
      from: (table: string) => ({
        upsert: async (rows: Record<string, unknown>[]) => {
          sent.push(rows);
          const extra = rows.flatMap((r) => Object.keys(r)).find((k) => !columns[table].includes(k));
          return { error: extra ? { message: `Could not find the '${extra}' column of '${table}' in the schema cache` } : null };
        },
      }),
    } as unknown as SupabaseClient;
    return { sb, sent };
  }
  const ITEM = ['id', 'household_id', 'name', 'grp', 'brand', 'size', 'opened', 'date_kind', 'notes', 'use_soon', 'deleted'];
  const LOG = ['id', 'household_id', 'name', 'outcome', 'location', 'opened', 'expires_at', 'count', 'qty_level', 'reason', 'deleted'];

  it('sends food and the history without the receipt line they came off', async () => {
    const { sb, sent } = database({ items: ITEM, waste_log: LOG });
    await supabaseRemote(sb).upsert('items', [{ id: 'i1', household_id: HH, name: 'milk', grp: 'milk_cream', price_id: 'p1', updated_at: 'x' }]);
    expect(sent).toHaveLength(2);
    expect(sent[1][0]).toEqual({ id: 'i1', household_id: HH, name: 'milk', grp: 'milk_cream' });
    await supabaseRemote(sb).upsert('waste_log', [{ id: 'w1', household_id: HH, name: 'milk', outcome: 'tossed', reason: 'forgot', price_id: 'p1' }]);
    expect(sent[3][0]).toEqual({ id: 'w1', household_id: HH, name: 'milk', outcome: 'tossed', reason: 'forgot' });
  });

  it('falls back further for a database from before food details too', async () => {
    const { sb, sent } = database({ items: ['id', 'household_id', 'name', 'deleted'] });
    await supabaseRemote(sb).upsert('items', [{ id: 'i1', household_id: HH, name: 'milk', grp: 'milk_cream', price_id: 'p1' }]);
    expect(sent.at(-1)![0]).toEqual({ id: 'i1', household_id: HH, name: 'milk' });
  });
});
