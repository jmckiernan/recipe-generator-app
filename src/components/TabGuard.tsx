// Web: Already Dinner works in several tabs at once (My Food in one, a recipe in another).
// The browser lets only one tab open the database's files, so the first tab opens it
// and the others use it through that tab (db/tabs.ts). This opens the database in the
// tab that holds it, hands every tab the shared one, and covers the rare tab that
// can't share: one running another version of Already Dinner (before an update reached it).

import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { DB_NAME } from '../db/schema';
import { SharedDatabase } from '../db/tabs';
import type { Statements } from '../db/transaction';
import { DatabaseContext, type DatabaseValue } from '../db/context';
import { useColors } from './useTheme';
import { Button } from './ui';
import { t as translate } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

/** Left in sessionStorage by the tabs before db/tabs.ts when they handed over. */
const MOVED_FLAG = 'fridgechef-moved';

/** This browser can share the database between tabs (Web Locks and BroadcastChannel). */
export function sharesTabs(): boolean {
  return Platform.OS === 'web' && typeof navigator !== 'undefined' && !!navigator.locks && typeof BroadcastChannel !== 'undefined';
}

/**
 * Which deploy this page runs: the app's script names, which change with their contents.
 * Only the app's own scripts: others (analytics) load at different times in each tab.
 */
function buildOfPage(): string {
  return Array.from(document.querySelectorAll<HTMLScriptElement>('script[src]'), (s) => s.src)
    .filter((src) => src.includes('/_expo/static/js/') || src.includes('.bundle'))
    .sort()
    .join(' ');
}

function newTabId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** One per page: the database stays open however often the app above it renders. */
let shared: SharedDatabase | null = null;

/** `onInit` runs once the database opens in this tab (gate, migrate: app/_layout.tsx). */
function sharedDatabase(onInit: (db: SQLiteDatabase) => Promise<void>): SharedDatabase {
  if (shared) return shared;
  sessionStorage.removeItem(MOVED_FLAG);
  shared = new SharedDatabase({
    tabId: newTabId(),
    build: buildOfPage(),
    loadedAt: performance.timeOrigin,
    locks: navigator.locks,
    channel: (name) => new BroadcastChannel(name),
    open: async () => {
      const db = await openDatabaseAsync(DB_NAME);
      await onInit(db);
      return db as unknown as Statements;
    },
    reload: () => window.location.reload(),
    lostError: () => new Error(translate('account.tabs.lost')),
  });
  void shared.start();
  return shared;
}

export function TabGuard({
  onInit,
  onError,
  children,
}: {
  /** Runs once when this tab opens the database, before anything uses it. The first one given is kept. */
  onInit: (db: SQLiteDatabase) => Promise<void>;
  /** Opening the database failed. */
  onError: (e: Error) => void;
  children: React.ReactNode;
}) {
  const { t } = useT();
  const C = useColors();
  const [tabs] = useState(() => sharedDatabase(onInit));
  const snap = useSyncExternalStore(tabs.subscribe, tabs.snapshot, tabs.snapshot);
  useEffect(() => {
    if (snap.error) onError(snap.error);
  }, [snap.error, onError]);
  const value = useMemo<DatabaseValue>(() => ({ db: tabs.db as unknown as SQLiteDatabase, onOtherTabs: tabs.onChange }), [tabs]);

  if (snap.view === 'app') return <DatabaseContext.Provider value={value}>{children}</DatabaseContext.Provider>;
  if (snap.view === 'loading' || snap.view === 'taking-over') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        <ActivityIndicator color={C.primary} />
      </View>
    );
  }
  const outdated = snap.view === 'outdated';
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24 }}>
      <View style={{ maxWidth: 440, gap: 12, alignItems: 'center' }}>
        <Text style={{ fontSize: 40 }}>🥕</Text>
        <Text style={{ fontSize: 22, fontWeight: '700', color: C.text, textAlign: 'center' }}>
          {outdated ? t('account.app.updatedTitle') : t('account.tabs.elsewhereTitle')}
        </Text>
        <Text style={{ fontSize: 15, color: C.muted, textAlign: 'center' }}>
          {outdated ? t('account.tabs.outdatedBody') : t('account.tabs.body')}
        </Text>
        {outdated ? (
          <Button label={t('account.app.reload')} center onPress={() => window.location.reload()} />
        ) : (
          <Button label={t('account.tabs.useHere')} center onPress={() => tabs.takeOver()} />
        )}
      </View>
    </View>
  );
}
