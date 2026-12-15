// An address the app has no screen for (an old or mistyped link). Shown instead of Expo
// Router's developer "Unmatched Route" page, in the app's language, with a way back.

import { Pressable, Text, View } from 'react-native';
import { router, Stack } from 'expo-router';
import { Muted, useColors } from '../components/ui';
import { useT } from '../i18n/LanguageProvider';

export default function NotFound() {
  const { t } = useT();
  const C = useColors();
  return (
    <View style={{ padding: 16, gap: 10 }}>
      <Stack.Screen options={{ title: t('plan.notFound.pageTitle') }} />
      <Muted>{t('plan.notFound.page')}</Muted>
      <Pressable onPress={() => router.navigate('/')} accessibilityRole="link">
        <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.notFound.goTonight')}</Text>
      </Pressable>
    </View>
  );
}
