// The app's database, for every screen. Use useSQLiteContext from here, not from
// expo-sqlite: on the web the database may be open in another Already Dinner tab, and
// this tab reaches it through that one (db/tabs.ts, components/TabGuard.tsx).

import React, { createContext, useContext, useEffect, useMemo } from 'react';
// The one place that reads expo-sqlite's own provider (phones, and browsers that can't share between tabs).
// eslint-disable-next-line no-restricted-imports
import { useSQLiteContext as useExpoSQLiteContext, type SQLiteDatabase } from 'expo-sqlite';

export interface DatabaseValue {
  /** Behaves like expo-sqlite's database for the statements the app runs (exec, run, getAll, getFirst). */
  db: SQLiteDatabase;
  /** Calls back with the tables another tab changed; returns the unsubscribe. Only on the web. */
  onOtherTabs?: (listener: (tables: string[]) => void) => () => void;
}

export const DatabaseContext = createContext<DatabaseValue | null>(null);

/** The app's database. */
export function useSQLiteContext(): SQLiteDatabase {
  const value = useContext(DatabaseContext);
  if (!value) throw new Error('useSQLiteContext must be used inside the app’s database provider (app/_layout.tsx)');
  return value.db;
}

/** Calls `listener` with the tables another Already Dinner tab changed (the web). Pass a stable function. */
export function useOtherTabChanges(listener: (tables: string[]) => void): void {
  const subscribe = useContext(DatabaseContext)?.onOtherTabs;
  useEffect(() => subscribe?.(listener), [subscribe, listener]);
}

/** Hands on the database an expo-sqlite <SQLiteProvider> opened. */
export function FromSQLiteProvider({ children }: { children: React.ReactNode }) {
  const db = useExpoSQLiteContext();
  const value = useMemo<DatabaseValue>(() => ({ db }), [db]);
  return <DatabaseContext.Provider value={value}>{children}</DatabaseContext.Provider>;
}
