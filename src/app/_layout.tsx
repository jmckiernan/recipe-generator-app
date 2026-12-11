import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { Stack, type ErrorBoundaryProps } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { DB_NAME, migrate } from '../db/schema';
import { AppDataProvider } from '../state';
import { Button, C } from '../components/ui';
import { Sidebar } from '../components/Sidebar';
import { useWide } from '../components/layout';
import { TabGuard } from '../components/TabGuard';

function Shell({ children }: { children: React.ReactNode }) {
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
      <Stack.Screen name="household" options={{ title: 'Household' }} />
      <Stack.Screen name="recipes" options={{ title: 'My recipes' }} />
    </Stack>
  );
}

/**
 * Opens the app database. If it can't (on the web, usually another tab still
 * closing it), retry briefly, then show what went wrong instead of a blank page.
 */
function Database({ children }: { children: React.ReactNode }) {
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<string>();
  const onError = useCallback(
    (e: Error) => {
      const msg = e?.message ?? String(e);
      // Errors arrive during render; schedule state changes instead of setting them now.
      setTimeout(() => {
        if (/access handle|lock|busy/i.test(msg) && attempt < 8) setAttempt((a) => a + 1);
        else setFailure(msg);
      }, 600);
    },
    [attempt],
  );
  if (failure) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24, gap: 12 }}>
        <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>FridgeChef couldn&apos;t open your data</Text>
        <Text style={{ fontSize: 14, color: C.muted, textAlign: 'center', maxWidth: 480 }}>{failure}</Text>
        <Button label="Reload" onPress={() => (typeof window !== 'undefined' ? window.location.reload() : setFailure(undefined))} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.primary} />
      </View>
      {/* Non-suspense mode closes the database on unmount, so a paused tab really lets go of it. */}
      <SQLiteProvider key={attempt} databaseName={DB_NAME} onInit={migrate} useSuspense={false} onError={onError}>
        {children}
      </SQLiteProvider>
    </View>
  );
}

/** If anything crashes while the app loads or runs, say so (instead of a blank page). */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24, gap: 12 }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: C.text }}>Something went wrong</Text>
      <Text selectable style={{ fontSize: 14, color: C.muted, textAlign: 'center', maxWidth: 560 }}>
        {error.message}
      </Text>
      <Button label="Try again" onPress={() => retry()} />
      <Button label="Reload the page" kind="secondary" onPress={() => (typeof window !== 'undefined' ? window.location.reload() : retry())} />
    </View>
  );
}

export default function RootLayout() {
  return (
    <TabGuard>
      <Database>
        <AppDataProvider>
          <StatusBar style="dark" />
          <Shell>
            <AppStack />
          </Shell>
        </AppDataProvider>
      </Database>
    </TabGuard>
  );
}
