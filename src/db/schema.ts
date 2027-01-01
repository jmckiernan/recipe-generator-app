// SQLite schema + migrations. Bump DB_VERSION and append to MIGRATIONS to change it.

import type { SQLiteDatabase } from 'expo-sqlite';
import { inTransaction } from './transaction';

/** SQL expression for a random version-4 UUID (SQLite has no built-in). */
export const UUID_SQL =
  "(lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || " +
  "substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6))))";

export const MIGRATIONS: string[] = [
  // v1
  `
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    location TEXT NOT NULL DEFAULT 'fridge',
    count INTEGER NOT NULL DEFAULT 1,
    qty_level TEXT NOT NULL DEFAULT 'full',
    purchased_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    expiry_estimated INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS recipes (
    id TEXT PRIMARY KEY NOT NULL,
    json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ratings (
    recipe_id TEXT PRIMARY KEY NOT NULL,
    stars INTEGER NOT NULL,
    tags TEXT NOT NULL,
    ingredients TEXT NOT NULL,
    rated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS cook_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id TEXT NOT NULL,
    title TEXT NOT NULL,
    cooked_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS waste_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    outcome TEXT NOT NULL,
    logged_at TEXT NOT NULL
  );
  `,
  // v2: shopping list
  `
  CREATE TABLE IF NOT EXISTS shopping (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    reason TEXT NOT NULL DEFAULT '',
    checked INTEGER NOT NULL DEFAULT 0,
    added_at TEXT NOT NULL
  );
  `,
  // v3: nutrition per cooked serving
  `
  ALTER TABLE cook_log ADD COLUMN kcal INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cook_log ADD COLUMN protein INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cook_log ADD COLUMN carbs INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE cook_log ADD COLUMN fat INTEGER NOT NULL DEFAULT 0;
  `,
  // v4: household sync. Shared rows get a UUID, a change time, a "needs upload"
  // flag, and soft deletes (so a delete can be sent to the other phones).
  `
  ALTER TABLE items ADD COLUMN uid TEXT;
  ALTER TABLE items ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
  ALTER TABLE items ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE items ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
  UPDATE items SET uid = ${UUID_SQL} WHERE uid IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS items_uid ON items (uid);

  ALTER TABLE shopping ADD COLUMN uid TEXT;
  ALTER TABLE shopping ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
  ALTER TABLE shopping ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE shopping ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
  UPDATE shopping SET uid = ${UUID_SQL} WHERE uid IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS shopping_uid ON shopping (uid);

  ALTER TABLE recipes ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
  ALTER TABLE recipes ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE recipes ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
  `,
  // v5: food groups and the details people write on a list (brand, size,
  // opened/sealed, what the printed date means, notes).
  `
  ALTER TABLE items ADD COLUMN grp TEXT;
  ALTER TABLE items ADD COLUMN brand TEXT;
  ALTER TABLE items ADD COLUMN size TEXT;
  ALTER TABLE items ADD COLUMN opened INTEGER;
  ALTER TABLE items ADD COLUMN date_kind TEXT;
  ALTER TABLE items ADD COLUMN notes TEXT;
  ALTER TABLE items ADD COLUMN use_soon INTEGER NOT NULL DEFAULT 0;
  `,
  // v6: the used/tossed history is shared with the household too.
  `
  ALTER TABLE waste_log ADD COLUMN uid TEXT;
  ALTER TABLE waste_log ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
  ALTER TABLE waste_log ADD COLUMN dirty INTEGER NOT NULL DEFAULT 1;
  ALTER TABLE waste_log ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0;
  UPDATE waste_log SET uid = ${UUID_SQL} WHERE uid IS NULL;
  CREATE UNIQUE INDEX IF NOT EXISTS waste_log_uid ON waste_log (uid);
  `,
  // v7: which store a shopping list item is from (store meals: "Trader Joe's").
  `
  ALTER TABLE shopping ADD COLUMN store TEXT;
  `,
  // v8: bookmarks ("want to cook") and likes, kept on this device like ratings.
  `
  CREATE TABLE IF NOT EXISTS recipe_marks (
    recipe_id TEXT PRIMARY KEY NOT NULL,
    bookmarked INTEGER NOT NULL DEFAULT 0,
    liked INTEGER NOT NULL DEFAULT 0,
    tags TEXT NOT NULL DEFAULT '[]',
    ingredients TEXT NOT NULL DEFAULT '[]',
    marked_at TEXT NOT NULL
  );
  `,
  // v9: the phone's copy of the shared recipe bank (download only, never uploaded).
  // updated_at is the server's time, used to ask for what changed since.
  `
  CREATE TABLE IF NOT EXISTS bank_recipes (
    id TEXT PRIMARY KEY NOT NULL,
    json TEXT NOT NULL,
    variant_of TEXT,
    variant TEXT,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS bank_recipes_variant_of ON bank_recipes (variant_of);
  `,
];

/** Keeps the app's first name (FridgeChef), like the browser storage keys: a new name would lose everyone's saved data. */
export const DB_NAME = 'fridgechef.db';

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    await inTransaction(db, async (tx) => {
      await tx.execAsync(MIGRATIONS[version]);
    });
    version += 1;
    await db.execAsync(`PRAGMA user_version = ${version}`);
  }
  await ensureSchema(db);
}

type SchemaDb = Pick<SQLiteDatabase, 'execAsync' | 'runAsync' | 'getAllAsync' | 'getFirstAsync'>;

/**
 * Make sure the tables and columns the app needs exist, whatever user_version
 * says. Test builds of feature branches were once published to the live site
 * with their own v7/v8 steps, so a browser that opened one reports a version
 * whose steps here never ran (e.g. no shopping.store column). Every check is
 * safe to repeat, and runs after the numbered migrations above.
 */
export async function ensureSchema(db: SchemaDb): Promise<void> {
  await inTransaction(db, async (tx) => {
    const columns = async (table: string) =>
      (await tx.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name);
    const addColumn = async (table: string, column: string, def: string) => {
      if (!(await columns(table)).includes(column)) await tx.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
    };
    // v7: store meals.
    await addColumn('shopping', 'store', 'TEXT');
    // The Food report: the item as it was when it was finished or tossed (where it was,
    // open or sealed, its date, how much was left), and why it was tossed if someone said.
    // Older entries leave these empty.
    await addColumn('waste_log', 'location', 'TEXT');
    await addColumn('waste_log', 'opened', 'INTEGER');
    await addColumn('waste_log', 'expires_at', 'TEXT');
    await addColumn('waste_log', 'count', 'INTEGER');
    await addColumn('waste_log', 'qty_level', 'TEXT');
    await addColumn('waste_log', 'reason', 'TEXT');
    // Prices you paid (domain/prices): a line per receipt line, or a price you typed.
    // Shared with the household along with My food, like the other synced rows. The item
    // on My food and its entry in the used/tossed log keep the line they came off
    // (price_id), so tossed food counts what you paid. Here rather than a numbered step so
    // parallel branches don't fight over the next number.
    await tx.execAsync(`
      CREATE TABLE IF NOT EXISTS prices (
        uid TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        brand TEXT,
        size TEXT,
        store TEXT,
        paid REAL NOT NULL,
        count INTEGER NOT NULL DEFAULT 1,
        weight_lb REAL,
        bought_at TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'receipt',
        currency TEXT NOT NULL DEFAULT 'USD',
        receipt TEXT,
        updated_at TEXT NOT NULL DEFAULT '',
        dirty INTEGER NOT NULL DEFAULT 1,
        deleted INTEGER NOT NULL DEFAULT 0
      );
    `);
    await addColumn('items', 'price_id', 'TEXT');
    await addColumn('waste_log', 'price_id', 'TEXT');
    // Meals out (domain/mealsOut): one row per restaurant meal, kept apart from the grocery
    // prices above so a burrito bowl never lands on My food or in a recipe's cost. Shared
    // with the household along with My food. Here rather than a numbered step, like prices.
    await tx.execAsync(`
      CREATE TABLE IF NOT EXISTS meals_out (
        uid TEXT PRIMARY KEY NOT NULL,
        place TEXT NOT NULL,
        eaten_at TEXT NOT NULL,
        total REAL NOT NULL,
        subtotal REAL,
        tax REAL,
        tip REAL,
        category TEXT NOT NULL DEFAULT 'restaurant',
        how TEXT,
        people INTEGER NOT NULL DEFAULT 1,
        dishes TEXT NOT NULL DEFAULT '[]',
        source TEXT NOT NULL DEFAULT 'typed',
        currency TEXT NOT NULL DEFAULT 'USD',
        receipt TEXT,
        updated_at TEXT NOT NULL DEFAULT '',
        dirty INTEGER NOT NULL DEFAULT 1,
        deleted INTEGER NOT NULL DEFAULT 0
      );
    `);
    // v8: bookmarks and likes.
    await tx.execAsync(`
      CREATE TABLE IF NOT EXISTS recipe_marks (
        recipe_id TEXT PRIMARY KEY NOT NULL,
        bookmarked INTEGER NOT NULL DEFAULT 0,
        liked INTEGER NOT NULL DEFAULT 0,
        tags TEXT NOT NULL DEFAULT '[]',
        ingredients TEXT NOT NULL DEFAULT '[]',
        marked_at TEXT NOT NULL
      );
    `);
    // Bookmarks can be shared with the household (if you choose to): a change
    // time and a "needs upload" flag, like other shared rows. Likes never upload.
    await addColumn('recipe_marks', 'updated_at', "TEXT NOT NULL DEFAULT ''");
    await addColumn('recipe_marks', 'dirty', 'INTEGER NOT NULL DEFAULT 0');
    // People without an account (kids) you cook for: name, allergies, dislikes,
    // portion. Shared with the household like other synced rows. Here rather than
    // a numbered step so parallel branches don't fight over the next number.
    await tx.execAsync(`
      CREATE TABLE IF NOT EXISTS household_people (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        allergies TEXT NOT NULL DEFAULT '[]',
        dislikes TEXT NOT NULL DEFAULT '[]',
        portion TEXT NOT NULL DEFAULT 'adult',
        mild INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT '',
        dirty INTEGER NOT NULL DEFAULT 1,
        deleted INTEGER NOT NULL DEFAULT 0
      );
    `);
    // Collections you make yourself ("Sunday dinners"), and which recipes are in
    // each. On this device only for now; the built-in collections are rules over
    // the recipes (domain/collections) and aren't stored.
    await tx.execAsync(`
      CREATE TABLE IF NOT EXISTS user_collections (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL,
        icon TEXT NOT NULL DEFAULT '',
        note TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS user_collection_recipes (
        collection_id TEXT NOT NULL,
        recipe_id TEXT NOT NULL,
        added_at TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (collection_id, recipe_id)
      );
    `);
    // The Meal prep collection is a rule over the recipes (domain/mealPrepCollection);
    // only your changes to it are kept: a recipe you added (included = 1), or one of
    // the app's picks you took out (included = 0). On this device only, like the above.
    await tx.execAsync(`
      CREATE TABLE IF NOT EXISTS meal_prep_recipes (
        recipe_id TEXT PRIMARY KEY NOT NULL,
        included INTEGER NOT NULL,
        changed_at TEXT NOT NULL DEFAULT ''
      );
    `);
    // A test build of the first "Cook later" version kept bookmarks in a table
    // of their own: move them into recipe_marks.
    const old = await tx.getFirstAsync<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'bookmarks'");
    if (old) {
      const live = (await columns('bookmarks')).includes('deleted') ? 'deleted = 0' : '1';
      await tx.execAsync(`
        INSERT INTO recipe_marks (recipe_id, bookmarked, liked, tags, ingredients, marked_at)
          SELECT recipe_id, 1, 0, '[]', '[]', added_at FROM bookmarks WHERE ${live}
          ON CONFLICT(recipe_id) DO UPDATE SET bookmarked = 1;
        DROP TABLE bookmarks;
      `);
    }
  });
}
