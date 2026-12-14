import { Text, type ColorValue } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';
import { useColors } from '../../components/ui';
import { useWide } from '../../components/layout';
import { FridgeIcon } from '../../components/FridgeIcon';

const icon = (glyph: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={{ fontSize: 20, color }}>{glyph}</Text>;
  };

export default function TabsLayout() {
  const C = useColors();
  const wide = useWide();
  return (
    <Tabs
      // Wide screens use the sidebar (see components/Sidebar) instead of a tab bar.
      tabBar={wide ? () => null : undefined}
      screenOptions={{
        headerShown: !wide,
        tabBarActiveTintColor: C.primary,
        tabBarInactiveTintColor: C.muted,
        headerStyle: { backgroundColor: C.bg },
        sceneStyle: { backgroundColor: C.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Tonight', tabBarIcon: icon('🍳') }} />
      <Tabs.Screen name="plan" options={{ title: 'Plan', tabBarIcon: icon('📅') }} />
      <Tabs.Screen name="fridge" options={{ title: 'My Food', tabBarIcon: () => <FridgeIcon size={22} /> }} />
      <Tabs.Screen name="list" options={{ title: 'List', tabBarIcon: icon('🛒') }} />
      <Tabs.Screen name="profile" options={{ title: 'Taste', tabBarIcon: icon('⭐') }} />
    </Tabs>
  );
}
