import { Text, type ColorValue } from 'react-native';
import { Tabs } from 'expo-router/js-tabs';
import { useColors } from '../../components/ui';
import { useWide } from '../../components/layout';
import { FridgeIcon } from '../../components/FridgeIcon';
import { useT } from '../../i18n/LanguageProvider';

// The icon is decoration: the tab's label already names it, so screen readers skip the emoji.
const icon = (glyph: string) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return (
      <Text aria-hidden style={{ fontSize: 20, color }}>
        {glyph}
      </Text>
    );
  };

export default function TabsLayout() {
  const C = useColors();
  const wide = useWide();
  const { t } = useT();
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
      {/* Wide screens name each screen as the sidebar does; that's also the browser tab's title. */}
      <Tabs.Screen name="index" options={{ title: t(wide ? 'nav.sidebar.tonight' : 'nav.tabs.tonight'), tabBarIcon: icon('🍳') }} />
      <Tabs.Screen name="plan" options={{ title: t(wide ? 'nav.sidebar.weekPlan' : 'nav.tabs.plan'), tabBarIcon: icon('📅') }} />
      <Tabs.Screen name="fridge" options={{ title: t(wide ? 'nav.sidebar.myFood' : 'nav.tabs.myFood'), tabBarIcon: () => <FridgeIcon size={22} /> }} />
      <Tabs.Screen name="list" options={{ title: t(wide ? 'nav.sidebar.shoppingList' : 'nav.tabs.list'), tabBarIcon: icon('🛒') }} />
      <Tabs.Screen name="profile" options={{ title: t(wide ? 'nav.sidebar.tasteSettings' : 'nav.tabs.taste'), tabBarIcon: icon('⭐') }} />
    </Tabs>
  );
}
