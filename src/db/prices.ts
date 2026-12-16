// Prices you paid (domain/prices): read and written here, synced with the household
// along with My food (sync/localStore).

import type { Db } from '../sync/localStore';
import { addItem } from './repo';
import { UUID_SQL } from './schema';
import { inTransaction } from './transaction';
import { normalizeName } from '../domain/normalize';
import {
  cleanCurrency,
  cleanPrice,
  cleanText,
  cleanWeight,
  HOME_CURRENCY,
  isoDay,
  MAX_TEXT,
  receiptDate,
  type PriceSource,
  type Purchase,
} from '../domain/prices';

const now = () => new Date().toISOString();

interface PriceRow {
  uid: string;
  name: string;
  brand: string | null;
  size: string | null;
  store: string | null;
  paid: number;
  count: number;
  weight_lb: number | null;
  bought_at: string;
  source: string;
  currency: string;
  receipt: string | null;
}

export function toPurchase(r: PriceRow): Purchase {
  const p: Purchase = {
    uid: r.uid,
    name: r.name,
    paid: r.paid,
    count: Math.max(1, r.count),
    boughtAt: r.bought_at,
    source: r.source === 'typed' ? 'typed' : 'receipt',
    currency: r.currency || HOME_CURRENCY,
  };
  if (r.brand) p.brand = r.brand;
  if (r.size) p.size = r.size;
  if (r.store) p.store = r.store;
  if (r.weight_lb) p.weightLb = r.weight_lb;
  if (r.receipt) p.receipt = r.receipt;
  return p;
}

/** Every price you (or the household) saved, newest first. */
export async function listPurchases(db: Db): Promise<Purchase[]> {
  const rows = await db.getAllAsync<PriceRow>(
    'SELECT uid, name, brand, size, store, paid, count, weight_lb, bought_at, source, currency, receipt FROM prices WHERE deleted = 0 ORDER BY bought_at DESC, updated_at DESC',
  );
  return rows.map(toPurchase);
}

/** One line of a scanned receipt, as the review screen has it. */
export interface ReceiptLine {
  name: string;
  count: number;
  /** What the line cost; missing or 0 when it couldn't be read (the food is still added). */
  price?: number;
  weightLb?: number;
  brand?: string;
  size?: string;
}

export interface ScannedReceipt {
  store?: string;
  /** YYYY-MM-DD as printed; today when missing or unlikely. */
  date?: string;
  currency?: string;
  lines: ReceiptLine[];
}

type Tx = Parameters<Parameters<typeof inTransaction>[1]>[0];

async function insertPrice(
  tx: Tx,
  p: Omit<Purchase, 'uid'>,
): Promise<string> {
  const uid = (await tx.getFirstAsync<{ uid: string }>(`SELECT ${UUID_SQL} AS uid`))!.uid;
  await tx.runAsync(
    `INSERT INTO prices (uid, name, brand, size, store, paid, count, weight_lb, bought_at, source, currency, receipt, updated_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    uid,
    p.name,
    p.brand ?? null,
    p.size ?? null,
    p.store ?? null,
    p.paid,
    p.count,
    p.weightLb ?? null,
    p.boughtAt,
    p.source,
    p.currency,
    p.receipt ?? null,
    now(),
  );
  return uid;
}

/**
 * Add the food you kept from a receipt to My food, and save what each line cost. Each
 * item keeps the line it came off. All of it is saved or none of it.
 */
export async function addReceipt(db: Db, r: ScannedReceipt, today: Date = new Date()): Promise<void> {
  const boughtAt = receiptDate(r.date, today) ?? isoDay(today);
  const currency = cleanCurrency(r.currency) ?? HOME_CURRENCY;
  const store = cleanText(r.store, MAX_TEXT.store);
  await inTransaction(db, async (tx) => {
    const receipt = (await tx.getFirstAsync<{ uid: string }>(`SELECT ${UUID_SQL} AS uid`))!.uid;
    for (const line of r.lines) {
      const name = normalizeName(line.name);
      if (!name) continue;
      const count = Math.max(1, Math.round(line.count) || 1);
      const paid = cleanPrice(line.price);
      const priceId = paid
        ? await insertPrice(tx, {
            name: name.slice(0, MAX_TEXT.name),
            brand: cleanText(line.brand, MAX_TEXT.brand),
            size: cleanText(line.size, MAX_TEXT.size),
            store,
            paid,
            count,
            weightLb: cleanWeight(line.weightLb),
            boughtAt,
            source: 'receipt',
            currency,
            receipt,
          })
        : undefined;
      await addItem(tx, { name, count, priceId });
    }
  });
}

/** A price you typed on the Spending page: what a food cost you, today unless you say. */
export async function addTypedPrice(
  db: Db,
  p: { name: string; paid: number; store?: string; size?: string; count?: number; boughtAt?: string },
  today: Date = new Date(),
): Promise<void> {
  const name = normalizeName(p.name).slice(0, MAX_TEXT.name);
  const paid = cleanPrice(p.paid);
  if (!name || !paid) return;
  await inTransaction(db, async (tx) => {
    await insertPrice(tx, {
      name,
      store: cleanText(p.store, MAX_TEXT.store),
      size: cleanText(p.size, MAX_TEXT.size),
      paid,
      count: Math.max(1, Math.round(p.count ?? 1) || 1),
      boughtAt: receiptDate(p.boughtAt, today) ?? isoDay(today),
      source: 'typed' satisfies PriceSource,
      currency: HOME_CURRENCY,
    });
  });
}

/** Fix what a line cost (a misread). */
export async function setPaid(db: Db, uid: string, paid: number): Promise<void> {
  const v = cleanPrice(paid);
  if (!v) return;
  await db.runAsync('UPDATE prices SET paid = ?, dirty = 1, updated_at = ? WHERE uid = ?', v, now(), uid);
}

/** Take a price out. Food it came with stays; it's priced the usual way from then on. */
export async function deletePurchase(db: Db, uid: string): Promise<void> {
  await db.runAsync('UPDATE prices SET deleted = 1, dirty = 1, updated_at = ? WHERE uid = ?', now(), uid);
}
