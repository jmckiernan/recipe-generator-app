// One SQLite transaction at a time on a connection.
//
// expo-sqlite's withTransactionAsync isn't exclusive: a second one that starts
// while the first is still open fails with "cannot start a transaction within a
// transaction". That happened when a household was created while the first
// launch was still saving the recipe bank. Every transaction in the app goes
// through here, so a second one waits for the first to commit or roll back.
//
// Don't call inTransaction from inside a task: the inner one would wait for the
// outer one, which is waiting for it.

type TxDb = { withTransactionAsync(task: () => Promise<void>): Promise<void> };

const queues = new WeakMap<object, Promise<void>>();

export function inTransaction(db: TxDb, task: () => Promise<void>): Promise<void> {
  const before = queues.get(db) ?? Promise.resolve();
  const mine = before.then(() => db.withTransactionAsync(task));
  // The next one waits for this one whether it commits or rolls back; the caller still gets the error.
  queues.set(
    db,
    mine.catch(() => undefined),
  );
  return mine;
}
