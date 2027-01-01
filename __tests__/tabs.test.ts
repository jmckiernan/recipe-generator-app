// Several Already Dinner tabs sharing one database (src/db/tabs.ts), each "tab" a
// SharedDatabase in this process: an in-memory BroadcastChannel and Web Locks, and a
// database file on Node's SQLite that only the host tab opens.

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nodeDb } from './support/nodeDb';
import { gateConnection, inTransaction, type Statements } from '../src/db/transaction';
import { DB_LOCK, LEGACY_CHANNEL, SharedDatabase, tablesWritten, transactionControl, type ChannelLike, type LockManagerLike } from '../src/db/tabs';

/** BroadcastChannel: to every other open channel of the same name, copied, in order. */
class Bus {
  private readonly open = new Set<{ name: string; channel: ChannelLike & { closed: boolean } }>();
  channel(name: string): ChannelLike {
    const bus = this;
    const channel = {
      closed: false,
      onmessage: null as ChannelLike['onmessage'],
      postMessage(message: unknown) {
        if (channel.closed) return;
        const data = structuredClone(message); // throws for what a real channel can't copy
        for (const other of bus.open) {
          if (other.name !== name || other.channel === channel) continue;
          setTimeout(() => {
            if (!other.channel.closed) other.channel.onmessage?.({ data });
          }, 0);
        }
      },
      close() {
        channel.closed = true;
        bus.open.delete(entry);
      },
    };
    const entry = { name, channel };
    this.open.add(entry);
    return channel;
  }
}

interface Waiter {
  callback: (lock: unknown) => unknown;
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
}

/** navigator.locks: exclusive, first come first served, held until the callback's promise settles. */
class Locks implements LockManagerLike {
  private readonly held = new Set<string>();
  private readonly queues = new Map<string, Waiter[]>();

  request(name: string, options: { ifAvailable?: boolean; signal?: AbortSignal }, callback: (lock: unknown) => unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const waiter: Waiter = { callback, resolve, reject };
      if (!this.held.has(name)) return this.grant(name, waiter);
      if (options.ifAvailable) {
        Promise.resolve()
          .then(() => callback(null))
          .then(resolve, reject);
        return;
      }
      const queue = this.queues.get(name) ?? [];
      queue.push(waiter);
      this.queues.set(name, queue);
      options.signal?.addEventListener('abort', () => {
        const i = queue.indexOf(waiter);
        if (i === -1) return;
        queue.splice(i, 1);
        reject(new DOMException('Aborted', 'AbortError'));
      });
    });
  }

  /** A tab from before tabs could share: holds the database and never answers. */
  hold(name: string): () => void {
    let release!: () => void;
    void this.request(name, {}, () => new Promise<void>((r) => (release = r)));
    return () => release();
  }

  private grant(name: string, waiter: Waiter): void {
    this.held.add(name);
    Promise.resolve()
      .then(() => waiter.callback({ name }))
      .then(
        (v) => {
          this.release(name);
          waiter.resolve(v);
        },
        (e) => {
          this.release(name);
          waiter.reject(e);
        },
      );
  }

  private release(name: string): void {
    this.held.delete(name);
    const next = this.queues.get(name)?.shift();
    if (next) this.grant(name, next);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitFor(check: () => boolean, what = 'condition'): Promise<void> {
  for (let i = 0; i < 500; i++) {
    if (check()) return;
    await sleep(2);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

let dir: string;
let file: string;
let bus: Bus;
let locks: Locks;
const opened: Tab[] = [];

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fridgechef-tabs-'));
  file = join(dir, 'fridgechef.db');
  bus = new Bus();
  locks = new Locks();
});

afterEach(async () => {
  for (const tab of opened.splice(0)) tab.close();
  await sleep(5);
  rmSync(dir, { recursive: true, force: true });
});

interface Tab {
  shared: SharedDatabase;
  db: Statements;
  reloads: number;
  /** Hold every statement on this tab's own connection until called. */
  stall: () => () => void;
  /** The page goes away: its connection (and any transaction on it) and its locks. */
  close: () => void;
}

function tab(id: string, { build = 'build-1', loadedAt = 1 } = {}): Tab {
  let conn: ReturnType<typeof nodeDb> | undefined;
  let stalled: Promise<void> | null = null;
  const t: Tab = {
    shared: new SharedDatabase({
      tabId: id,
      build,
      loadedAt,
      locks,
      channel: (name) => bus.channel(name),
      open: async () => {
        conn = nodeDb(file);
        for (const name of ['execAsync', 'runAsync', 'getAllAsync', 'getFirstAsync'] as const) {
          const real = conn[name].bind(conn) as (...a: unknown[]) => Promise<unknown>;
          (conn as unknown as Record<string, unknown>)[name] = async (...a: unknown[]) => {
            if (stalled) await stalled;
            return real(...a);
          };
        }
        gateConnection(conn);
        await conn.execAsync('CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY, name TEXT NOT NULL)');
        return conn;
      },
      reload: () => {
        t.reloads += 1;
      },
      lostError: () => new Error('lost'),
      timing: { helloEvery: 5, helloFor: 80, changesAfter: 2 },
    }),
    get db() {
      return t.shared.db;
    },
    reloads: 0,
    stall: () => {
      let go!: () => void;
      stalled = new Promise<void>((r) => (go = r));
      return () => {
        stalled = null;
        go();
      };
    },
    close: () => {
      try {
        conn?.closeSync();
      } catch {
        // closed already
      }
      t.shared.stop();
    },
  };
  opened.push(t);
  void t.shared.start();
  return t;
}

const names = async (t: Tab) => (await t.db.getAllAsync<{ name: string }>('SELECT name FROM items ORDER BY id')).map((r) => r.name);
const add = (t: Tab, name: string) => t.db.runAsync('INSERT INTO items (name) VALUES (?)', name);
const view = (t: Tab) => t.shared.snapshot().view;

describe('two tabs share one database', () => {
  it('the first tab opens it, a second uses it through the first, and both see each other’s changes', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app', 'a to open');
    expect(a.shared.snapshot().host).toBe(true);

    const b = tab('b');
    await waitFor(() => view(b) === 'app', 'b to join');
    expect(b.shared.snapshot().host).toBe(false);

    await add(b, 'milk');
    await add(a, 'eggs');
    expect(await names(a)).toEqual(['milk', 'eggs']);
    expect(await names(b)).toEqual(['milk', 'eggs']);
    expect(await b.db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM items WHERE name = ?', 'milk')).toEqual({ n: 1 });
  });

  it('tells the other tabs which tables a write changed, and not about writes that changed nothing', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');
    const heardByA: string[][] = [];
    const heardByB: string[][] = [];
    a.shared.onChange((tables) => heardByA.push(tables));
    b.shared.onChange((tables) => heardByB.push(tables));

    await add(a, 'milk');
    await waitFor(() => heardByB.length === 1, 'b to hear');
    expect(heardByB).toEqual([['items']]);

    await b.db.runAsync('UPDATE items SET name = ? WHERE id = ?', 'oat milk', 1);
    await waitFor(() => heardByA.length === 1, 'a to hear');
    expect(heardByA).toEqual([['items']]);

    await b.db.runAsync('DELETE FROM items WHERE name = ?', 'nothing like this');
    await sleep(20);
    expect(heardByA).toHaveLength(1);
  });

  it('a run’s result crosses to the other tab without expo-sqlite’s methods', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');
    // expo-sqlite's run result has cursor methods, which a channel can't copy.
    const conn = (await (a.shared as unknown as { ready: Promise<Statements> }).ready) as unknown as Record<string, unknown>;
    const run = conn.runAsync as (...a: unknown[]) => Promise<Record<string, unknown>>;
    conn.runAsync = async (...args: unknown[]) => ({ ...(await run(...args)), getAllAsync: async () => [] });
    expect(await add(b, 'milk')).toEqual({ lastInsertRowId: 1, changes: 1 });
  });

  it('an error in the host reaches the tab that ran the statement', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');
    await expect(b.db.getAllAsync('SELECT * FROM no_such_table')).rejects.toThrow(/no such table/);
    // The next statement works.
    await add(b, 'milk');
    expect(await names(b)).toEqual(['milk']);
  });
});

describe('transactions from another tab', () => {
  it('nothing else runs on the connection until the guest commits, and the others hear once, after', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');
    const heard: string[][] = [];
    a.shared.onChange((tables) => heard.push(tables));

    let midway!: () => void;
    const reachedMidway = new Promise<void>((r) => (midway = r));
    let finish!: () => void;
    const finishing = new Promise<void>((r) => (finish = r));
    const saving = inTransaction(b.db, async (tx) => {
      await tx.runAsync('INSERT INTO items (name) VALUES (?)', 'rice');
      midway();
      await finishing;
      await tx.runAsync('INSERT INTO items (name) VALUES (?)', 'beans');
    });
    await reachedMidway;

    // The host's own read waits for the guest's transaction instead of joining it.
    let read: string[] | undefined;
    const reading = names(a).then((n) => (read = n));
    await sleep(20);
    expect(read).toBeUndefined();
    expect(heard).toEqual([]);

    finish();
    await saving;
    await reading;
    expect(read).toEqual(['rice', 'beans']);
    await waitFor(() => heard.length === 1);
    expect(heard).toEqual([['items']]);
  });

  it('a guest’s rollback leaves nothing behind and tells no one', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');
    const heard: string[][] = [];
    a.shared.onChange((tables) => heard.push(tables));

    await expect(
      inTransaction(b.db, async (tx) => {
        await tx.runAsync('INSERT INTO items (name) VALUES (?)', 'rice');
        throw new Error('changed my mind');
      }),
    ).rejects.toThrow('changed my mind');
    await sleep(20);
    expect(await names(a)).toEqual([]);
    expect(heard).toEqual([]);
  });

  it('the host’s own transactions and a guest’s take turns', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');
    const both = (t: Tab, prefix: string) =>
      inTransaction(t.db, async (tx) => {
        for (let i = 0; i < 5; i++) {
          await tx.runAsync('INSERT INTO items (name) VALUES (?)', `${prefix}${i}`);
          await sleep(1);
        }
      });
    await Promise.all([both(a, 'a'), both(b, 'b'), both(a, 'c'), both(b, 'd')]);
    const all = await names(a);
    expect(all).toHaveLength(20);
    // Each transaction's rows are together: none ran inside another.
    const runs = all.map((n) => n[0]).join('').replace(/(.)\1*/g, '$1');
    expect(runs).toHaveLength(4);
  });

  it('a guest that closes mid-transaction is rolled back, and the host carries on', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');

    let midway!: () => void;
    const reachedMidway = new Promise<void>((r) => (midway = r));
    void inTransaction(b.db, async (tx) => {
      await tx.runAsync('INSERT INTO items (name) VALUES (?)', 'rice');
      midway();
      await new Promise(() => {}); // the tab closes before this finishes
    }).catch(() => {});
    await reachedMidway;
    b.close();

    await add(a, 'milk');
    expect(await names(a)).toEqual(['milk']);
  });
});

describe('when the tab holding the database closes', () => {
  it('a guest opens it itself and keeps going, with everything saved so far', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');
    await add(b, 'milk');
    await add(a, 'eggs');

    a.close();
    await waitFor(() => b.shared.snapshot().host, 'b to take over');
    // The app stayed up the whole time.
    expect(view(b)).toBe('app');
    await add(b, 'rice');
    expect(await names(b)).toEqual(['milk', 'eggs', 'rice']);
  });

  it('a third tab finds the new host', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');
    const c = tab('c');
    await waitFor(() => view(c) === 'app');

    a.close();
    await waitFor(() => b.shared.snapshot().host, 'b (first in line) to take over');
    await add(c, 'milk');
    expect(await names(b)).toEqual(['milk']);
    expect(c.shared.snapshot().host).toBe(false);
    expect(view(c)).toBe('app');
  });

  it('a read waiting on it is asked again; a write that may or may not have happened fails', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    await add(a, 'milk');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');

    a.stall();
    const reading = names(b);
    const writing = add(b, 'eggs');
    writing.catch(() => {});
    await sleep(20);
    a.close();

    expect(await reading).toEqual(['milk']);
    await expect(writing).rejects.toThrow('lost');
    // And the next write works.
    await add(b, 'rice');
    expect(await names(b)).toEqual(['milk', 'rice']);
  });

  it('a transaction that was open there fails rather than half-saving', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    const b = tab('b');
    await waitFor(() => view(b) === 'app');

    let midway!: () => void;
    const reachedMidway = new Promise<void>((r) => (midway = r));
    let finish!: () => void;
    const finishing = new Promise<void>((r) => (finish = r));
    const saving = inTransaction(b.db, async (tx) => {
      await tx.runAsync('INSERT INTO items (name) VALUES (?)', 'rice');
      midway();
      await finishing;
      await tx.runAsync('INSERT INTO items (name) VALUES (?)', 'beans');
    });
    saving.catch(() => {});
    await reachedMidway;
    a.close();
    await waitFor(() => b.shared.snapshot().host);
    finish();

    await expect(saving).rejects.toThrow('lost');
    expect(await names(b)).toEqual([]);
    await add(b, 'milk');
    expect(await names(b)).toEqual(['milk']);
  });
});

describe('tabs that can’t share', () => {
  it('a newer build offers to take over; the older tab reloads when asked, and the newer one opens the database', async () => {
    const old = tab('old', { build: 'build-1', loadedAt: 1 });
    await waitFor(() => view(old) === 'app');
    const fresh = tab('new', { build: 'build-2', loadedAt: 2 });
    await waitFor(() => view(fresh) === 'elsewhere', 'the newer tab to say it’s open elsewhere');
    expect(old.reloads).toBe(0);

    fresh.shared.takeOver();
    expect(view(fresh)).toBe('taking-over');
    await waitFor(() => old.reloads === 1, 'the older tab to reload');
    old.close(); // the reload
    await waitFor(() => view(fresh) === 'app' && fresh.shared.snapshot().host);
  });

  it('an older build that meets a newer one holding the database is told to reload', async () => {
    const fresh = tab('new', { build: 'build-2', loadedAt: 5 });
    await waitFor(() => view(fresh) === 'app');
    const old = tab('old', { build: 'build-1', loadedAt: 1 });
    await waitFor(() => view(old) === 'outdated');
    expect(fresh.reloads).toBe(0);
  });

  it('a tab from before tabs could share: says so, and asks it on its old channel to hand over', async () => {
    const release = locks.hold(DB_LOCK);
    const legacy = bus.channel(LEGACY_CHANNEL);
    const heard: unknown[] = [];
    legacy.onmessage = (e) => heard.push(e.data);

    const b = tab('b');
    await waitFor(() => view(b) === 'elsewhere');
    b.shared.takeOver();
    await waitFor(() => heard.length === 1);
    expect(heard).toEqual(['take-over']);

    release(); // it reloads
    await waitFor(() => view(b) === 'app' && b.shared.snapshot().host);
    await add(b, 'milk');
    expect(await names(b)).toEqual(['milk']);
  });

  it('a host reloads when a tab from before asks it to take over', async () => {
    const a = tab('a');
    await waitFor(() => view(a) === 'app');
    bus.channel(LEGACY_CHANNEL).postMessage('take-over');
    await waitFor(() => a.reloads === 1);
  });
});

describe('reading statements', () => {
  it('knows the transaction statements db/transaction.ts runs', () => {
    expect(transactionControl('BEGIN')).toBe('begin');
    expect(transactionControl(' commit; ')).toBe('commit');
    expect(transactionControl('END TRANSACTION')).toBe('commit');
    expect(transactionControl('ROLLBACK')).toBe('rollback');
    expect(transactionControl('ROLLBACK TO sp1')).toBeNull();
    expect(transactionControl('BEGIN; INSERT INTO items (name) VALUES (1)')).toBeNull();
    expect(transactionControl('SELECT 1')).toBeNull();
  });

  it('names the tables a statement writes to', () => {
    expect(tablesWritten('INSERT INTO items (name) VALUES (?)')).toEqual(['items']);
    expect(tablesWritten('INSERT OR REPLACE INTO recipe_marks (recipe_id) VALUES (?)')).toEqual(['recipe_marks']);
    expect(tablesWritten('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')).toEqual(['settings']);
    expect(tablesWritten('UPDATE shopping SET done = 1 WHERE id = ?')).toEqual(['shopping']);
    expect(tablesWritten('DELETE FROM bank_recipes WHERE id = ?')).toEqual(['bank_recipes']);
    expect(tablesWritten('DELETE FROM items; DELETE FROM waste_log;').sort()).toEqual(['items', 'waste_log']);
    expect(tablesWritten('CREATE TABLE IF NOT EXISTS user_collections (id TEXT)')).toEqual(['user_collections']);
    expect(tablesWritten('PRAGMA user_version = 3')).toEqual(['*']);
  });
});
