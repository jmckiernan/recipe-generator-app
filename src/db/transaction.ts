// Transactions on the app's SQLite connection: one at a time, and nothing else
// while one is open.
//
// expo-sqlite has one connection to the database, and its withTransactionAsync
// isn't exclusive:
// - A second transaction that starts while one is open fails ("cannot start a
//   transaction within a transaction"). That happened when a household was created
//   while the first launch was still saving the recipe bank.
// - Any other statement that runs meanwhile becomes part of the open transaction.
//   Food added while the recipe bank was saving showed up, but was lost if the
//   page closed before the save committed, or if the save failed and rolled back.
//
// So the connection is gated when the database opens (gateConnection):
// - transactions queue up and run one at a time;
// - a statement waits while a transaction is queued or open;
// - a transaction waits for statements already running to finish.
//
// Inside a transaction, use the `tx` handle the task is given, not the connection:
// the connection's own statements would wait for the transaction they're part of.

import type { SQLiteDatabase } from 'expo-sqlite';

/** The statements the app runs. Inside a transaction, these come from its `tx`. */
export type Statements = Pick<SQLiteDatabase, 'execAsync' | 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

const METHODS = ['execAsync', 'runAsync', 'getAllAsync', 'getFirstAsync'] as const;

interface Gate {
  /** The connection's statements, not gated: for transactions. */
  raw: Statements;
  /** Statements running now. */
  running: number;
  /** Wakes the transaction that's waiting for them to finish. */
  idle?: () => void;
  /** Transactions queued or open. */
  queued: number;
  /** Settles when the last transaction queued has finished. */
  tail: Promise<void>;
}

const gates = new WeakMap<object, Gate>();

/**
 * Gate a connection (see above). Call it once, as the database opens and before
 * anything else uses it. Calling it again does nothing.
 */
export function gateConnection(db: Statements): void {
  gateOf(db);
}

function gateOf(db: Statements): Gate {
  const known = gates.get(db);
  if (known) return known;
  const target = db as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const raw = {} as Record<string, (...args: unknown[]) => Promise<unknown>>;
  const gate: Gate = { raw: raw as unknown as Statements, running: 0, queued: 0, tail: Promise.resolve() };
  for (const name of METHODS) {
    const call = target[name].bind(db);
    raw[name] = call;
    target[name] = async (...args: unknown[]) => {
      // Wait for every transaction queued so far, and any queued while waiting.
      while (gate.queued > 0) await gate.tail;
      gate.running += 1;
      try {
        return await call(...args);
      } finally {
        gate.running -= 1;
        if (gate.running === 0) gate.idle?.();
      }
    };
  }
  gates.set(db, gate);
  return gate;
}

/**
 * Run `task` in a transaction: committed if it finishes, rolled back if it throws
 * (the caller gets the error). Use `tx` for every statement inside it, and don't
 * start another transaction from inside: it would wait for this one forever.
 */
export function inTransaction(db: Statements, task: (tx: Statements) => Promise<void>): Promise<void> {
  const gate = gateOf(db);
  const before = gate.tail;
  gate.queued += 1;
  const mine = (async () => {
    await before;
    // Statements that started before this transaction finish first, outside it.
    while (gate.running > 0) await new Promise<void>((wake) => (gate.idle = wake));
    gate.idle = undefined;
    const { raw } = gate;
    await raw.execAsync('BEGIN');
    try {
      await task(raw);
      await raw.execAsync('COMMIT');
    } catch (e) {
      try {
        await raw.execAsync('ROLLBACK');
      } catch {
        // SQLite may already have rolled back (for example after an interrupted write).
      }
      throw e;
    }
  })();
  // The next transaction, and waiting statements, go once this one is done, whether
  // it committed or not.
  gate.tail = mine.then(
    () => {
      gate.queued -= 1;
    },
    () => {
      gate.queued -= 1;
    },
  );
  return mine;
}
