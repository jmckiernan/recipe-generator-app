// In place of a feature that's shut for you (src/domain/features.ts): what's locked and
// why. Paid on the free plan: the way to the Plan screen. Switched off, testers only, or
// blocked on your account: just the reason (there's nothing to buy).

import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { type FeatureBlock, featureName, type FeatureId } from '../domain/features';
import { useFeatureBlock } from '../sync/usePlan';
import { Muted, useColors } from './ui';
import { useT } from '../i18n/LanguageProvider';
import type { TKey } from '../i18n';

const WHY: Record<FeatureBlock, TKey> = {
  paid: 'account.features.paidOnly',
  off: 'account.features.off',
  testers: 'account.features.testersOnly',
  blocked: 'account.features.blocked',
};

export function PaidLock({ feature, hint }: { feature: FeatureId; hint?: string }) {
  const C = useColors();
  const { t } = useT();
  // Shown where the screen found the feature locked; 'paid' if the reason has changed since (e.g. the server said so).
  const why = useFeatureBlock(feature) ?? 'paid';
  return (
    <View style={{ gap: 4 }}>
      <Text style={{ color: C.text, fontSize: 15 }}>
        <Text accessibilityElementsHidden importantForAccessibility="no">
          {'🔒 '}
        </Text>
        {t(WHY[why], { feature: featureName(feature) })}
      </Text>
      {why === 'paid' && hint ? <Muted>{hint}</Muted> : null}
      {why === 'paid' ? (
        <Pressable onPress={() => router.push('/my-plan')} accessibilityRole="link">
          <Text style={{ color: C.primary, fontWeight: '600' }}>{`${t('account.features.seePlans')} ›`}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
