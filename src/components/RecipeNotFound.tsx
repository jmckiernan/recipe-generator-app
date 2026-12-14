// The recipe page when the recipe isn't on this device (yet). Someone opening a
// shared link for the first time has an empty recipe bank until it downloads, so
// wait a few seconds before saying "not found", and offer the recipe's public page.

import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useColors, Muted } from './ui';
import { publicRecipeUrl } from '../domain/shareLink';
import { shareOrigin } from '../lib/shareRecipe';
import { useT } from '../i18n/LanguageProvider';

const WAIT_MS = 10_000;
const BANK_ID = /^[a-z0-9][a-z0-9-]{1,79}$/;

export function RecipeNotFound({ id }: { id: string }) {
  const { t } = useT();
  const C = useColors();
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setWaiting(false), WAIT_MS);
    return () => clearTimeout(t);
  }, []);
  if (waiting) {
    return (
      <View style={{ padding: 16 }}>
        <Muted>{t('plan.notFound.loading')}</Muted>
      </View>
    );
  }
  return (
    <View style={{ padding: 16, gap: 10 }}>
      <Muted>{t('plan.notFound.notFound')}</Muted>
      {BANK_ID.test(id) && (
        <Pressable onPress={() => Linking.openURL(publicRecipeUrl(shareOrigin(), id))} accessibilityRole="link">
          <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.notFound.website')}</Text>
        </Pressable>
      )}
      <Pressable onPress={() => router.navigate('/')} accessibilityRole="link">
        <Text style={{ color: C.primary, fontWeight: '600' }}>{t('plan.notFound.goTonight')}</Text>
      </Pressable>
    </View>
  );
}
