// In place of a feature the admin made paid, for someone on the free plan
// (src/domain/features.ts): what's locked, and the way to the Plan screen.

import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { featureName, type FeatureId } from '../domain/features';
import { Muted, useColors } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function PaidLock({ feature, hint }: { feature: FeatureId; hint?: string }) {
  const C = useColors();
  const { t } = useT();
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: C.text, fontSize: 15 }}>
        <Text accessibilityElementsHidden importantForAccessibility="no">
          {'🔒 '}
        </Text>
        {t('account.features.paidOnly', { feature: featureName(feature) })}
      </Text>
      {hint ? <Muted>{hint}</Muted> : null}
      <Pressable onPress={() => router.push('/my-plan')} accessibilityRole="link">
        <Text style={{ color: C.primary, fontWeight: '600' }}>{`${t('account.features.seePlans')} ›`}</Text>
      </Pressable>
    </View>
  );
}
