import React, { Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Stack } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { DB_NAME, migrate } from '../db/schema';
import { AppDataProvider } from '../state';
import { C } from '../components/ui';
import { Sidebar } from '../components/Sidebar';
import { useWide } from '../components/layout';

function Loading() {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
      <ActivityIndicator color={C.primary} />
    </View>
  );
}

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

export default function RootLayout() {
  return (
    <Suspense fallback={<Loading />}>
      <SQLiteProvider databaseName={DB_NAME} onInit={migrate} useSuspense>
        <AppDataProvider>
          <StatusBar style="dark" />
          <Shell>
            <AppStack />
          </Shell>
        </AppDataProvider>
      </SQLiteProvider>
    </Suspense>
  );
}
