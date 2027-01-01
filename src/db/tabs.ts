// Several Already Dinner tabs, one database (the web).
//
// On the web the database lives in the browser's private file storage, and expo-sqlite
// opens it with file handles that only one tab can hold. So one tab, the host, opens
// it, and every other tab (a guest) sends its statements to the host over a
// BroadcastChannel and gets the results back. Every tab works: My Food in one, a
// recipe in the other.
//
// - The host is whoever holds the Web Lock "fridgechef-database". Guests queue for it,
//   so when the host tab closes or reloads, a guest opens the database itself and
//   carries on without a reload.
// - Transactions: a guest's BEGIN opens a transaction on the host's connection
//   (db/transaction.ts), and nothing else runs there until the guest's COMMIT or
//   ROLLBACK. If the guest tab goes away meanwhile, the host rolls it back.
// - Changes: after a write, a tab tells the others which tables changed, so they read
//   them again (state.tsx). Food added in one tab shows in the other.
// - Versions: only tabs running the same build share. A tab that finds another build
//   holding the database shows a screen instead: the newer tab offers to take over
//   (the older one reloads), the older one offers to reload. Of two builds, the tab
//   loaded earlier runs the older one.
// - Tabs from before this file hold the same lock but don't answer: the new tab says
//   Already Dinner is open in another tab and offers to take over ("take-over" on their
//   channel makes them reload, and they come back as guests).
//
// No React or browser globals here: the browser's locks and channels are passed in,
// so __tests__/tabs.test.ts can run several "tabs" in one process.

import { gateConnection, inTransaction, type Statements } from './transaction';

/** Bump when the messages below change: tabs with different protocols don't share. */
export const PROTOCOL = 1;
/** Held by the tab that has the database open (the tabs before this file used it too). */
export const DB_LOCK = 'fridgechef-database';
/** Each tab holds its own for as long as it's open, so the others can tell when it's gone. */
export const tabLock = (tabId: string) => `fridgechef-tab-${tabId}`;
export const CHANNEL = 'fridgechef-db';
/** The tabs before this file listen here and reload on 'take-over'. */
export const LEGACY_CHANNEL = 'fridgechef-tabs';

export type Op = 'exec' | 'run' | 'all' | 'first';

/** Which code a tab runs: tabs share only with the same protocol and build. */
export interface Version {
  protocol: number;
  build: string;
  /** When the page loaded. Of two builds, the one loaded earlier is the older. */
  loadedAt: number;
}

interface WireError {
  name: string;
  message: string;
}

type Request =
  | { t: 'req'; from: string; id: number; op: Op; sql: string; args: unknown[]; tx?: string }
  | { t: 'begin'; from: string; id: number; tx: string }
  | { t: 'end'; from: string; id: number; tx: string; commit: boolean };
type WithoutSender<T> = T extends unknown ? Omit<T, 'from' | 'id'> : never;
type RequestBody = WithoutSender<Request>;

type Message =
  | Request
  | { t: 'hello'; from: string; v: Version }
  | { t: 'host'; from: string; v: Version }
  | { t: 'res'; to: string; id: number; ok: true; value: unknown }
  | { t: 'res'; to: string; id: number; ok: false; error: WireError }
  | { t: 'changed'; from: string; tables: string[] }
  | { t: 'take-over'; from: string };

/** The part of navigator.locks used here. */
export interface LockManagerLike {
  request(name: string, options: { ifAvailable?: boolean; signal?: AbortSignal }, callback: (lock: unknown) => unknown): Promise<unknown>;
}

/** The part of BroadcastChannel used here. */
export interface ChannelLike {
  postMessage(message: unknown): void;
  onmessage: MessageHandler | null;
  close(): void;
}
// Checked like a method, so BroadcastChannel's (which takes a full MessageEvent) fits.
type MessageHandler = { handle(event: { data: unknown }): void }['handle'];

export interface SharedDatabaseOptions {
  tabId: string;
  /** This page's code: the same in every tab that loaded the same deploy. */
  build: string;
  /** When this page loaded (performance.timeOrigin). */
  loadedAt: number;
  locks: LockManagerLike;
  channel: (name: string) => ChannelLike;
  /** Opens the database in this tab, gated (db/transaction) and migrated. Called once, when this tab becomes the host. */
  open: () => Promise<Statements>;
  /** Reloads this page: to hand the database to a tab that asked for it. */
  reload: () => void;
  /** For a write the host may or may not have finished before its tab closed. */
  lostError?: () => Error;
  timing?: Partial<Timing>;
}

interface Timing {
  /** How often a new tab asks who holds the database, */
  helloEvery: number;
  /** and for how long, before it decides that tab can't share. */
  helloFor: number;
  /** Writes within this long are announced together. */
  changesAfter: number;
}
const TIMING: Timing = { helloEvery: 250, helloFor: 5000, changesAfter: 25 };

/**
 * What the tab shows:
 * - loading: finding out who holds the database, or opening it;
 * - app: the app (this tab holds the database, or shares another tab's);
 * - elsewhere: a tab that can't share holds it (an older version): take over, or close this one;
 * - taking-over: asked that tab to hand over, waiting;
 * - outdated: a newer version holds it: reload this tab.
 */
export type TabView = 'loading' | 'app' | 'elsewhere' | 'taking-over' | 'outdated';

export interface TabSnapshot {
  view: TabView;
  /** This tab has the database open (or is opening it). */
  host: boolean;
  /** Opening the database failed. */
  error?: Error;
}

interface Pending {
  msg: Request;
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  /** The host it was sent to. */
  sentTo?: string;
}

/** This tab's open transaction. */
interface OpenTx {
  id: string;
  /** The tab whose connection it's open on. */
  host: string;
  /** Tables written in it, announced if it commits. */
  tables: Set<string>;
}

/** A transaction the host holds open for a tab (itself or a guest). */
interface Session {
  /** Its statements, once BEGIN has run. */
  tx?: Statements;
  decide: (commit: boolean) => void;
  done: Promise<void>;
}

const ROLLED_BACK = new Error('Rolled back');

export class SharedDatabase {
  /** The database for this tab's code, wherever it's open. Behaves like expo-sqlite's for the statements the app uses. */
  readonly db: Statements;
  private readonly opts: SharedDatabaseOptions;
  private readonly timing: Timing;
  private readonly version: Version;
  private snap: TabSnapshot = { view: 'loading', host: false };
  private readonly listeners = new Set<() => void>();
  private readonly changeListeners = new Set<(tables: string[]) => void>();
  private channel?: ChannelLike;
  private legacy?: ChannelLike;
  private releaseTab?: () => void;
  private releaseDb?: () => void;
  private stopped = false;
  /** The app has been shown: a new host keeps it up while it opens the database. */
  private shown = false;

  // Host
  private isHost = false;
  private handingOver = false;
  private ready?: Promise<Statements>;
  private readonly sessions = new Map<string, Session>();

  // Guest
  private hostId?: string;
  private hostWatch?: AbortController;
  private readonly pending = new Map<number, Pending>();
  private helloTimer?: ReturnType<typeof setTimeout>;
  private nextId = 1;

  private tx?: OpenTx;
  private readonly changed = new Set<string>();
  private changeTimer?: ReturnType<typeof setTimeout>;

  constructor(opts: SharedDatabaseOptions) {
    this.opts = opts;
    this.timing = { ...TIMING, ...opts.timing };
    this.version = { protocol: PROTOCOL, build: opts.build, loadedAt: opts.loadedAt };
    this.db = {
      execAsync: (sql: string) => this.statement('exec', sql, []),
      runAsync: (sql: string, ...args: unknown[]) => this.statement('run', sql, args),
      getAllAsync: (sql: string, ...args: unknown[]) => this.statement('all', sql, args),
      getFirstAsync: (sql: string, ...args: unknown[]) => this.statement('first', sql, args),
    } as unknown as Statements;
    // This tab's own transactions take turns here first (db/transaction.ts).
    gateConnection(this.db);
  }

  get tabId(): string {
    return this.opts.tabId;
  }

  readonly snapshot = (): TabSnapshot => this.snap;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Calls back with the tables another tab changed. */
  readonly onChange = (listener: (tables: string[]) => void): (() => void) => {
    this.changeListeners.add(listener);
    return () => this.changeListeners.delete(listener);
  };

  async start(): Promise<void> {
    // Held until this page goes: the host rolls back our transaction then, and a guest
    // watching this tab's lock knows to look for a new host.
    await new Promise<void>((held) => {
      this.opts.locks
        .request(tabLock(this.tabId), {}, () => {
          held();
          return new Promise<void>((release) => (this.releaseTab = release));
        })
        .catch(() => {});
    });
    if (this.stopped) return this.releaseTab?.();
    this.channel = this.opts.channel(CHANNEL);
    this.channel.onmessage = (e) => this.receive(e.data as Message);
    this.legacy = this.opts.channel(LEGACY_CHANNEL);
    this.legacy.onmessage = (e) => {
      if (e.data === 'take-over') this.handOver();
    };
    this.opts.locks
      .request(DB_LOCK, { ifAvailable: true }, (lock) => {
        if (lock) return this.becomeHost();
        // Another tab has it: share it, and take over when that tab goes.
        this.opts.locks.request(DB_LOCK, {}, () => this.becomeHost()).catch(() => {});
        this.lookForHost();
        return undefined;
      })
      .catch(() => {});
  }

  /** Stop taking part (tests; a page simply goes away). */
  stop(): void {
    this.stopped = true;
    this.stopHello();
    this.hostWatch?.abort();
    if (this.changeTimer) clearTimeout(this.changeTimer);
    this.channel?.close();
    this.legacy?.close();
    this.releaseDb?.();
    this.releaseTab?.();
  }

  /** From the "open in another tab" screen: ask that tab to hand the database over. */
  takeOver(): void {
    this.setView('taking-over');
    this.post({ t: 'take-over', from: this.tabId });
    // Tabs from before this file reload on this.
    this.legacy?.postMessage('take-over');
  }

  // --- This tab's statements -------------------------------------------------------

  private async statement(op: Op, sql: string, args: unknown[]): Promise<unknown> {
    if (op === 'exec') {
      const control = transactionControl(sql);
      if (control === 'begin') return this.begin();
      if (control) return this.end(control === 'commit');
    }
    const tx = this.tx;
    let value: unknown;
    if (tx) {
      if (tx.host !== this.currentHost()) throw this.lost();
      value = tx.host === this.tabId ? await call(this.session(tx.id), op, sql, args) : await this.request({ t: 'req', op, sql, args, tx: tx.id });
    } else if (this.isHost) {
      value = await call(await this.ready!, op, sql, args);
    } else {
      value = await this.request({ t: 'req', op, sql, args });
    }
    if (op === 'run' || op === 'exec') {
      // A run that changed nothing (an update that matched no rows) isn't worth a re-read.
      if (op === 'run' && (value as { changes?: number } | null)?.changes === 0) return value;
      const tables = tablesWritten(sql);
      if (tx) for (const table of tables) tx.tables.add(table);
      else this.announceChanges(tables);
    }
    return value;
  }

  private async begin(): Promise<void> {
    const id = `${this.tabId}:${this.nextId++}`;
    const host = (await this.request({ t: 'begin', tx: id })) as string;
    this.tx = { id, host, tables: new Set() };
  }

  private async end(commit: boolean): Promise<void> {
    const tx = this.tx;
    // ROLLBACK after a failed COMMIT (db/transaction.ts): there's nothing left to end.
    if (!tx) return;
    this.tx = undefined;
    if (tx.host !== this.currentHost()) {
      // The tab it was open in closed, and the transaction went with it.
      if (commit) throw this.lost();
      return;
    }
    await this.request({ t: 'end', tx: tx.id, commit });
    if (commit) this.announceChanges(tx.tables);
  }

  private currentHost(): string | undefined {
    return this.isHost ? this.tabId : this.hostId;
  }

  private lost(): Error {
    return this.opts.lostError?.() ?? new Error('The Already Dinner tab holding your data closed. Try again.');
  }

  /** Send a request to the host, or serve it here if this tab is the host. */
  private request(body: RequestBody): Promise<unknown> {
    const msg = { ...body, from: this.tabId, id: this.nextId++ } as Request;
    return new Promise((resolve, reject) => {
      const p: Pending = { msg, resolve, reject };
      this.pending.set(msg.id, p);
      this.dispatch(p);
    });
  }

  private dispatch(p: Pending): void {
    if (this.isHost) {
      this.pending.delete(p.msg.id);
      this.serve(p.msg).then(p.resolve, p.reject);
      return;
    }
    if (this.hostId) {
      p.sentTo = this.hostId;
      this.post(p.msg);
    }
    // Otherwise it waits for a host (rehome).
  }

  /**
   * The host changed (or went): send what's waiting to the new one. Reads, BEGINs and
   * anything never sent can go again; a write or COMMIT the old host may have done
   * can't, so it fails, and so does whatever was inside a transaction there.
   */
  private rehome(): void {
    const host = this.currentHost();
    for (const p of [...this.pending.values()]) {
      if (host !== undefined && p.sentTo === host) continue;
      const m = p.msg;
      const inTx = m.t === 'end' || (m.t === 'req' && m.tx !== undefined);
      const again = !inTx && (p.sentTo === undefined || m.t === 'begin' || (m.t === 'req' && (m.op === 'all' || m.op === 'first')));
      if (!again) {
        this.pending.delete(m.id);
        p.reject(this.lost());
      } else if (host === undefined) {
        p.sentTo = undefined;
      } else {
        this.dispatch(p);
      }
    }
  }

  // --- Changes ---------------------------------------------------------------------

  private announceChanges(tables: Iterable<string>): void {
    for (const table of tables) this.changed.add(table);
    if (this.changeTimer || this.changed.size === 0) return;
    this.changeTimer = setTimeout(() => {
      this.changeTimer = undefined;
      const changed = [...this.changed];
      this.changed.clear();
      this.post({ t: 'changed', from: this.tabId, tables: changed });
    }, this.timing.changesAfter);
  }

  // --- Messages --------------------------------------------------------------------

  private post(msg: Message): void {
    if (this.stopped) return;
    this.channel?.postMessage(msg);
  }

  private receive(m: Message): void {
    if (this.stopped || !m || typeof m !== 'object') return;
    switch (m.t) {
      case 'hello':
        if (this.isHost) this.announceHost();
        return;
      case 'host':
        if (!this.isHost) this.heardHost(m.from, m.v);
        return;
      case 'req':
      case 'begin':
      case 'end':
        if (this.isHost) this.answer(m);
        return;
      case 'res': {
        if (m.to !== this.tabId) return;
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        if (m.ok) p.resolve(m.value);
        else p.reject(Object.assign(new Error(m.error.message), { name: m.error.name }));
        return;
      }
      case 'changed':
        for (const listener of this.changeListeners) listener(m.tables);
        return;
      case 'take-over':
        this.handOver();
        return;
    }
  }

  private answer(m: Request): void {
    this.serve(m).then(
      (value) => {
        try {
          this.post({ t: 'res', to: m.from, id: m.id, ok: true, value });
        } catch (e) {
          // A value the channel can't copy.
          this.post({ t: 'res', to: m.from, id: m.id, ok: false, error: wireError(e) });
        }
      },
      (e) => this.post({ t: 'res', to: m.from, id: m.id, ok: false, error: wireError(e) }),
    );
  }

  // --- Guest -----------------------------------------------------------------------

  /** Ask who holds the database until a tab that can share answers, or give up. */
  private lookForHost(): void {
    this.stopHello();
    let left = Math.ceil(this.timing.helloFor / this.timing.helloEvery);
    const ask = () => {
      this.helloTimer = undefined;
      if (this.isHost || this.hostId || this.stopped) return;
      if (left-- <= 0) {
        // It doesn't answer: a tab from before tabs could share.
        if (this.snap.view !== 'taking-over') this.setView('elsewhere');
        return;
      }
      this.post({ t: 'hello', from: this.tabId, v: this.version });
      this.helloTimer = setTimeout(ask, this.timing.helloEvery);
    };
    ask();
  }

  private stopHello(): void {
    if (this.helloTimer) clearTimeout(this.helloTimer);
    this.helloTimer = undefined;
  }

  private heardHost(id: string, v: Version): void {
    if (v.protocol !== this.version.protocol || v.build !== this.version.build) {
      this.stopHello();
      if (this.snap.view === 'taking-over') return;
      // The tab loaded earlier runs the older version.
      this.setView(v.loadedAt > this.version.loadedAt ? 'outdated' : 'elsewhere');
      return;
    }
    if (id === this.hostId) return;
    this.hostId = id;
    this.stopHello();
    // Its lock frees up when its page goes.
    this.hostWatch?.abort();
    const watch = new AbortController();
    this.hostWatch = watch;
    this.opts.locks.request(tabLock(id), { signal: watch.signal }, () => this.hostGone(id)).catch(() => {});
    this.setView('app');
    this.rehome();
  }

  private hostGone(id: string): void {
    if (this.hostId !== id || this.stopped) return;
    this.hostId = undefined;
    this.rehome();
    // A guest that queued earlier takes over and says so; or this tab does.
    if (!this.isHost) this.lookForHost();
  }

  // --- Host ------------------------------------------------------------------------

  private becomeHost(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    this.isHost = true;
    this.hostId = undefined;
    this.hostWatch?.abort();
    this.stopHello();
    this.ready = this.opts.open();
    this.ready.then(
      () => this.setView('app'),
      (error: Error) => this.update({ error }),
    );
    // A tab that was showing the app keeps it up; its statements wait for the database.
    this.update({ view: this.shown ? 'app' : 'loading' });
    this.announceHost();
    this.rehome();
    return new Promise<void>((release) => (this.releaseDb = release));
  }

  /** Another tab asked for the database: reload, which lets go of it (the files stay open until the page goes). */
  private handOver(): void {
    if (!this.isHost || this.handingOver) return;
    this.handingOver = true;
    this.opts.reload();
  }

  private announceHost(): void {
    this.post({ t: 'host', from: this.tabId, v: this.version });
  }

  private async serve(m: Request): Promise<unknown> {
    const db = await this.ready!;
    if (m.t === 'begin') {
      await this.openSession(m.tx, m.from, db);
      return this.tabId;
    }
    if (m.t === 'end') return this.closeSession(m.tx, m.commit);
    const value = await call(m.tx ? this.session(m.tx) : db, m.op, m.sql, m.args);
    if (m.op !== 'run') return value;
    // expo-sqlite's result has methods, which can't cross to another tab.
    const { lastInsertRowId, changes } = value as { lastInsertRowId: number; changes: number };
    return { lastInsertRowId, changes };
  }

  private session(id: string): Statements {
    const tx = this.sessions.get(id)?.tx;
    if (!tx) throw new Error('This transaction has ended.');
    return tx;
  }

  /** Open a transaction for a tab; resolves once BEGIN has run. */
  private openSession(id: string, owner: string, db: Statements): Promise<void> {
    return new Promise<void>((begun, failed) => {
      let decide!: (commit: boolean) => void;
      const decided = new Promise<boolean>((d) => (decide = d));
      const session: Session = { decide, done: Promise.resolve() };
      this.sessions.set(id, session);
      session.done = inTransaction(db, async (tx) => {
        session.tx = tx;
        begun();
        if (!(await decided)) throw ROLLED_BACK;
      });
      // A guest's tab that closes mid-transaction: roll it back, or the connection waits forever.
      const watch = new AbortController();
      if (owner !== this.tabId) {
        this.opts.locks.request(tabLock(owner), { signal: watch.signal }, () => decide(false)).catch(() => {});
      }
      session.done.then(
        () => {
          this.sessions.delete(id);
          watch.abort();
        },
        (e) => {
          this.sessions.delete(id);
          watch.abort();
          if (!session.tx) failed(e); // BEGIN itself failed
        },
      );
    });
  }

  private async closeSession(id: string, commit: boolean): Promise<null> {
    const session = this.sessions.get(id);
    if (!session) {
      if (commit) throw this.lost();
      return null;
    }
    session.decide(commit);
    try {
      await session.done;
    } catch (e) {
      // Rolled back as asked; or rolled back because its tab seemed gone, though it wanted to commit.
      if (e !== ROLLED_BACK) throw e;
      if (commit) throw this.lost();
    }
    return null;
  }

  // --- Snapshot --------------------------------------------------------------------

  private setView(view: TabView): void {
    this.update({ view });
  }

  private update(change: Partial<TabSnapshot>): void {
    const next = { ...this.snap, ...change, host: this.isHost };
    if (next.view === 'app') this.shown = true;
    if (next.view === this.snap.view && next.host === this.snap.host && next.error === this.snap.error) return;
    this.snap = next;
    for (const listener of this.listeners) listener();
  }
}

function call(db: Statements, op: Op, sql: string, args: unknown[]): Promise<unknown> {
  const d = db as unknown as Record<string, (sql: string, ...args: unknown[]) => Promise<unknown>>;
  switch (op) {
    case 'exec':
      return d.execAsync(sql);
    case 'run':
      return d.runAsync(sql, ...args);
    case 'all':
      return d.getAllAsync(sql, ...args);
    case 'first':
      return d.getFirstAsync(sql, ...args);
  }
}

function wireError(e: unknown): WireError {
  return e instanceof Error ? { name: e.name, message: e.message } : { name: 'Error', message: String(e) };
}

/** BEGIN, COMMIT or ROLLBACK on its own (what db/transaction.ts runs), else null. */
export function transactionControl(sql: string): 'begin' | 'commit' | 'rollback' | null {
  const m = /^\s*(BEGIN|COMMIT|END|ROLLBACK)(?:\s+TRANSACTION)?\s*;?\s*$/i.exec(sql);
  if (!m) return null;
  const word = m[1].toLowerCase();
  return word === 'begin' ? 'begin' : word === 'rollback' ? 'rollback' : 'commit';
}

const WRITES =
  /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM|(?:CREATE|ALTER|DROP)\s+TABLE(?:\s+IF\s+(?:NOT\s+)?EXISTS)?)\s+["'`[]?(\w+)/gi;

/** The tables a statement writes to, or ['*'] if it can't tell (another tab then reads everything again). */
export function tablesWritten(sql: string): string[] {
  const found = new Set<string>();
  for (const m of sql.matchAll(WRITES)) {
    const name = m[1].toLowerCase();
    // "ON CONFLICT ... DO UPDATE SET": not a table.
    if (name !== 'set') found.add(name);
  }
  return found.size > 0 ? [...found] : ['*'];
}
