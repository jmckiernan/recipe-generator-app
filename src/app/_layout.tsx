import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { Stack, useNavigationContainerRef, usePathname, type ErrorBoundaryProps } from 'expo-router';
// Phones (and browsers that can't share between tabs) open the database with expo-sqlite's provider.
// eslint-disable-next-line no-restricted-imports
import { SQLiteProvider } from 'expo-sqlite';
import { FromSQLiteProvider } from '../db/context';
import { DB_NAME, migrate } from '../db/schema';
import { repairReceiptDays } from '../db/prices';
import { repairRefiledItems } from '../db/repo';
import { gateConnection } from '../db/transaction';
import { AppDataProvider, useAppData } from '../state';
import { Button, useColors } from '../components/ui';
import { Sidebar } from '../components/Sidebar';
import { useWide } from '../components/layout';
import { sharesTabs, TabGuard } from '../components/TabGuard';
import { ReminderSync } from '../components/usePlanReminder';
import { CookSync } from '../components/useMealCooks';
import { InviteRedeemer } from '../components/InviteRedeemer';
import { ActiveCounter } from '../components/ActiveCounter';
import { AnalyticsSync } from '../components/AnalyticsSync';
import { startAnalytics } from '../lib/analytics';
import { createClient as createAnalyticsClient } from '../lib/analytics/client';
import { LanguageProvider, useT } from '../i18n/LanguageProvider';
import type { TKey } from '../i18n/core';
import { rescheduleNudges } from '../notifications';
import { ThemeProvider } from '../components/useTheme';
import { ConfirmHost } from '../components/ConfirmHost';
import { NavigationTheme, ThemedStatusBar, ThemePrefSync } from '../components/ThemeChrome';
import { ADMIN_SCREENS } from '../components/admin/screens';

// A screen opened straight from a link (a shared recipe, Stripe's return to /my-plan, an
// invite) has the tabs under it, so it has a back button.
export const unstable_settings = { anchor: '(tabs)' };

/** The tab under a stack screen names its back button ("Taste", not "(tabs)"). */
const TAB_TITLE: Record<string, TKey> = {
  index: 'nav.tabs.tonight',
  plan: 'nav.tabs.plan',
  fridge: 'nav.tabs.myFood',
  list: 'nav.tabs.list',
  profile: 'nav.tabs.taste',
};

// Before anything renders, so the first page view and where the visitor came from count.
startAnalytics(createAnalyticsClient);

function Shell({ children }: { children: React.ReactNode }) {
  const C = useColors();
  const wide = useWide();
  if (!wide) return <>{children}</>;
  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: C.bg }}>
      <Sidebar />
      <View style={{ flex: 1 }}>{children}</View>
    </View>
  );
}

function AppStack() {
  const C = useColors();
  const wide = useWide();
  const { t } = useT();
  return (
    <Stack
      screenOptions={{
        headerTintColor: C.primary,
        headerStyle: { backgroundColor: C.bg },
        contentStyle: { backgroundColor: C.bg },
        // On wide screens the sidebar is the navigation; pages show their own titles.
        headerShown: !wide,
        animation: wide ? 'none' : 'default',
      }}
    >
      <Stack.Screen
        name="(tabs)"
        options={({ route }) => {
          const tabs = (route as { state?: { index?: number; routes?: { name: string }[] } }).state;
          const tab = tabs?.routes?.[tabs.index ?? 0]?.name ?? 'index';
          return { headerShown: false, title: t(TAB_TITLE[tab] ?? 'nav.tabs.tonight') };
        }}
      />
      <Stack.Screen name="recipe/[id]" options={{ title: t('nav.stack.recipe') }} />
      <Stack.Screen name="meal-prep" options={{ title: t('nav.stack.mealPrep') }} />
      <Stack.Screen name="trip" options={{ title: t('nav.stack.trip') }} />
      <Stack.Screen name="scan" options={{ title: t('nav.stack.scan') }} />
      <Stack.Screen name="import" options={{ title: t('nav.stack.webRecipes') }} />
      <Stack.Screen name="videos" options={{ title: t('nav.stack.recipeVideos') }} />
      <Stack.Screen name="household" options={{ title: t('nav.stack.household') }} />
      <Stack.Screen name="recipes" options={{ title: t('nav.stack.myRecipes') }} />
      <Stack.Screen name="new-recipe" options={{ title: t('nav.stack.addRecipe') }} />
      <Stack.Screen name="import-list" options={{ title: t('nav.stack.importList') }} />
      <Stack.Screen name="cook-with" options={{ title: t('nav.stack.cookWith') }} />
      <Stack.Screen name="report" options={{ title: t('nav.stack.foodReport') }} />
      <Stack.Screen name="spending" options={{ title: t('nav.stack.spending') }} />
      {ADMIN_SCREENS.map((a) => (
        <Stack.Screen key={a.name} name={a.name} options={{ title: a.title }} />
      ))}
      <Stack.Screen name="store-meals" options={{ title: t('nav.stack.storeMeals') }} />
      <Stack.Screen name="simple-meals" options={{ title: t('nav.stack.simpleMeals') }} />
      <Stack.Screen name="drinks" options={{ title: t('nav.stack.drinks') }} />
      <Stack.Screen name="kitchen-basics" options={{ title: t('nav.stack.kitchenBasics') }} />
      <Stack.Screen name="collections" options={{ title: t('nav.stack.collections') }} />
      <Stack.Screen name="my-plan" options={{ title: t('nav.stack.yourPlan') }} />
      <Stack.Screen name="setup" options={{ title: t('nav.stack.getStarted') }} />
      <Stack.Screen name="i/[code]" options={{ title: t('nav.stack.invite') }} />
    </Stack>
  );
}

/** On the web, the browser tab names the screen you're on ("Household · Already Dinner"). */
function DocumentTitle() {
  const nav = useNavigationContainerRef();
  const pathname = usePathname();
  const { lang } = useT();
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const update = () => {
      const title = (nav.getCurrentOptions() as { title?: unknown } | undefined)?.title;
      document.title = typeof title === 'string' && title ? `${title} · Already Dinner` : 'Already Dinner';
    };
    update();
    const unsubscribe = nav.addListener('state', update);
    // The first screen's options can be ready only just after this runs.
    const later = setTimeout(update, 0);
    return () => {
      unsubscribe();
      clearTimeout(later);
    };
  }, [nav, pathname, lang]);
  return null;
}

const RELOADS_KEY = 'fridgechef-db-reloads';
const MAX_AUTO_RELOADS = 3;

/**
 * Opens the app database. On the web, every Already Dinner tab uses the one database: the
 * first tab opens it and the others go through that tab (TabGuard, db/tabs.ts). If the
 * browser's database files are still held (by a window of an older version of the site,
 * say), the engine can't start in this page, and only a fresh page load can try again.
 * So: reload a few times with growing pauses, then explain what to close instead of a
 * blank page.
 */
function Database({ children }: { children: React.ReactNode }) {
  const { t } = useT();
  const C = useColors();
  const [failure, setFailure] = useState<string>();
  const onError = useCallback((e: Error) => {
    const msg = e?.message ?? String(e);
    // Errors arrive during render; schedule state changes instead of setting them now.
    setTimeout(() => {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const tries = Number(sessionStorage.getItem(RELOADS_KEY) ?? '0');
        if (tries < MAX_AUTO_RELOADS) {
          sessionStorage.setItem(RELOADS_KEY, String(tries + 1));
          setTimeout(() => window.location.reload(), 1000 * 2 ** tries);
          return;
        }
      }
      setFailure(msg);
    }, 0);
  }, []);
  const opened = useCallback(async (db: Parameters<typeof migrate>[0]) => {
    // Before anything uses it: saves wait while a transaction is open (src/db/transaction.ts).
    gateConnection(db);
    await migrate(db);
    // Tidying old data must never keep the app from opening.
    await repairRefiledItems(db).catch((e) => console.warn('Could not refile old food', e));
    await repairReceiptDays(db).catch((e) => console.warn('Could not date food from receipts', e));
    if (Platform.OS === 'web' && typeof window !== 'undefined') sessionStorage.removeItem(RELOADS_KEY);
  }, []);

  if (failure) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: C.text, textAlign: 'center' }}>{t('account.app.dbTitle')}</Text>
        <Text style={{ fontSize: 15, color: C.text, textAlign: 'center', maxWidth: 520 }}>
          {t('account.app.dbBody')}
        </Text>
        <Text selectable style={{ fontSize: 12, color: C.muted, textAlign: 'center' }}>
          {t('account.app.details', { details: failure })}
        </Text>
        <Button
          label={t('account.app.reload')}
          onPress={() => {
            if (typeof window === 'undefined') return setFailure(undefined);
            sessionStorage.removeItem(RELOADS_KEY);
            window.location.reload();
          }}
        />
      </View>
    );
  }
  if (sharesTabs()) {
    return (
      <TabGuard onInit={opened} onError={onError}>
        {children}
      </TabGuard>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.primary} />
      </View>
      <SQLiteProvider databaseName={DB_NAME} onInit={opened} useSuspense={false} onError={onError}>
        <FromSQLiteProvider>{children}</FromSQLiteProvider>
      </SQLiteProvider>
    </View>
  );
}

/** A page of the app couldn't be fetched: usually a tab left open across an update. */
const STALE_CODE = /Loading module|ChunkLoadError|dynamically imported module|Importing a module script failed/i;
const STALE_KEY = 'fridgechef-stale-reload';

/** If anything crashes while the app loads or runs, say so (instead of a blank page). */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  // Shown outside the root layout, so it brings its own theme.
  return (
    <ThemeProvider>
      <ErrorScreen {...props} />
    </ThemeProvider>
  );
}

function ErrorScreen({ error, retry }: ErrorBoundaryProps) {
  const { t } = useT();
  // Old code after an update: reload once to get the new version (at most once a minute).
  const C = useColors();
  const stale = STALE_CODE.test(error.message) && typeof window !== 'undefined';
  useEffect(() => {
    if (!stale) return;
    const last = Number(window.sessionStorage.getItem(STALE_KEY) ?? 0);
    if (Date.now() - last > 60_000) {
      window.sessionStorage.setItem(STALE_KEY, String(Date.now()));
      window.location.reload();
    }
  }, [stale]);
  if (stale) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>{t('account.app.updatedTitle')}</Text>
        <Text style={{ fontSize: 14, color: C.muted, textAlign: 'center', maxWidth: 560 }}>{t('account.app.updatedBody')}</Text>
        <Button center label={t('account.app.reload')} onPress={() => window.location.reload()} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24, gap: 12 }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>{t('common.error')}</Text>
      <Text selectable style={{ fontSize: 14, color: C.muted, textAlign: 'center', maxWidth: 560 }}>
        {error.message}
      </Text>
      <Button center label={t('common.tryAgain')} onPress={() => retry()} />
      <Button center label={t('account.app.reloadPage')} kind
="secondary" onPress={() => (typeof window !== 'undefined' ? window.location.reload() : retry())} />
    </View>
  );
}

/** Your Language setting (Taste & settings) once your profile has loaded. */
function ProfileLanguage({ children }: { children: React.ReactNode }) {
  const { profile } = useAppData();
  return (
    <LanguageProvider setting={profile.language}>
      <NudgeLanguage />
      {children}
    </LanguageProvider>
  );
}

/** Re-word the scheduled use-it-up reminders when the language changes (phones). */
function NudgeLanguage() {
  const { lang } = useT();
  const { items, profile, ready } = useAppData();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (ready) rescheduleNudges(items, profile).catch(() => {});
    // Only when the language changes; data changes reschedule from state.tsx.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);
  return null;
}

export default function RootLayout() {
  return (
    // The device's language until your profile (and its Language setting) loads.
    <LanguageProvider setting={undefined}>
      <ThemeProvider>
        <NavigationTheme>
          <Database>
            <AppDataProvider>
              <ProfileLanguage>
                <ThemePrefSync />
                <ThemedStatusBar />
                <ReminderSync />
                <CookSync />
                <InviteRedeemer />
                <DocumentTitle />
                <ActiveCounter />
                <AnalyticsSync />
                <ConfirmHost />
                <Shell>
                  <AppStack />
                </Shell>
              </ProfileLanguage>
            </AppDataProvider>
          </Database>
        </NavigationTheme>
      </ThemeProvider>
    </LanguageProvider>
  );
}
