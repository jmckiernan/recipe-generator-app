import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { DB_NAME, migrate } from '../db/schema';
import { AppDataProvider } from '../state';
import { Button, useColors } from '../components/ui';
import { Sidebar } from '../components/Sidebar';
import { useWide } from '../components/layout';
import { TabGuard } from '../components/TabGuard';
import { ReminderSync } from '../components/usePlanReminder';
import { CookSync } from '../components/useMealCooks';
import { InviteRedeemer } from '../components/InviteRedeemer';
import { ThemeProvider } from '../components/useTheme';
import { NavigationTheme, ThemedStatusBar, ThemePrefSync } from '../components/ThemeChrome';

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
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="recipe/[id]" options={{ title: 'Recipe' }} />
      <Stack.Screen name="meal-prep" options={{ title: 'Meal prep' }} />
      <Stack.Screen name="scan" options={{ title: 'Scan' }} />
      <Stack.Screen name="import" options={{ title: 'Web recipes' }} />
      <Stack.Screen name="videos" options={{ title: 'Recipe videos' }} />
      <Stack.Screen name="household" options={{ title: 'Household' }} />
      <Stack.Screen name="recipes" options={{ title: 'My recipes' }} />
      <Stack.Screen name="new-recipe" options={{ title: 'Add a recipe' }} />
      <Stack.Screen name="import-list" options={{ title: 'Import a list' }} />
      <Stack.Screen name="cook-with" options={{ title: 'Cook with these' }} />
      <Stack.Screen name="report" options={{ title: 'Food report' }} />
      <Stack.Screen name="admin" options={{ title: 'Admin' }} />
      <Stack.Screen name="store-meals" options={{ title: 'Store meals' }} />
      <Stack.Screen name="collections" options={{ title: 'Collections' }} />
      <Stack.Screen name="my-plan" options={{ title: 'Your plan' }} />
      <Stack.Screen name="setup" options={{ title: 'Get started' }} />
      <Stack.Screen name="i/[code]" options={{ title: 'Invite' }} />
    </Stack>
  );
}

const RELOADS_KEY = 'fridgechef-db-reloads';
const MAX_AUTO_RELOADS = 3;

/**
 * Opens the app database. On the web, if another tab or window (possibly an older
 * version of the site) still holds the browser's database files, the engine can't
 * start in this page, and only a fresh page load can try again. So: reload a few
 * times with growing pauses, then explain what to close instead of a blank page.
 */
function Database({ children }: { children: React.ReactNode }) {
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
    await migrate(db);
    if (Platform.OS === 'web' && typeof window !== 'undefined') sessionStorage.removeItem(RELOADS_KEY);
  }, []);

  if (failure) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: C.text, textAlign: 'center' }}>FridgeChef can&apos;t open your data in this tab</Text>
        <Text style={{ fontSize: 15, color: C.text, textAlign: 'center', maxWidth: 520 }}>
          Another tab or window is probably still using it, possibly one opened before the latest update. Close every other
          FridgeChef tab and window, then click Reload. If that doesn&apos;t help, quit and reopen your browser.
        </Text>
        <Text selectable style={{ fontSize: 12, color: C.muted, textAlign: 'center' }}>
          Details: {failure}
        </Text>
        <Button
          label="Reload"
          onPress={() => {
            if (typeof window === 'undefined') return setFailure(undefined);
            sessionStorage.removeItem(RELOADS_KEY);
            window.location.reload();
          }}
        />
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.primary} />
      </View>
      {/* Non-suspense mode closes the database on unmount, so a paused tab really lets go of it. */}
      <SQLiteProvider databaseName={DB_NAME} onInit={opened} useSuspense={false} onError={onError}>
        {children}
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
        <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>FridgeChef was updated</Text>
        <Text style={{ fontSize: 14, color: C.muted, textAlign: 'center', maxWidth: 560 }}>Reload to get the new version.</Text>
        <Button center label="Reload" onPress={() => window.location.reload()} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24, gap: 12 }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>Something went wrong</Text>
      <Text selectable style={{ fontSize: 14, color: C.muted, textAlign: 'center', maxWidth: 560 }}>
        {error.message}
      </Text>
      <Button center label="Try again" onPress={() => retry()} />
      <Button center label="Reload the page" kind="secondary" onPress={() => (typeof window !== 'undefined' ? window.location.reload() : retry())} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <NavigationTheme>
        <TabGuard>
          <Database>
            <AppDataProvider>
              <ThemePrefSync />
              <ThemedStatusBar />
              <ReminderSync />
              <CookSync />
              <InviteRedeemer />
              <Shell>
                <AppStack />
              </Shell>
            </AppDataProvider>
          </Database>
        </TabGuard>
      </NavigationTheme>
    </ThemeProvider>
  );
}
