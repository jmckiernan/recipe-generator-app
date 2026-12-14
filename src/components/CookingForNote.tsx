// On a recipe: notes for whoever you're cooking for ("Sam doesn't like
// mushrooms", "Spicy: Mia prefers mild") and how many servings they need,
// with the leftovers you can expect from this batch.

import { Text, View } from 'react-native';
import { useAppData } from '../state';
import { leftoverEstimate } from '../domain/household';
import { tableNotes } from '../domain/taste';
import type { Recipe } from '../domain/types';
import { useT } from '../i18n/LanguageProvider';
import { useColors } from './ui';

export function CookingForNote({ recipe, servings }: { recipe: Recipe; servings: number }) {
  const { t } = useT();
  const C = useColors();
  const { planningProfile } = useAppData();
  const notes = tableNotes(recipe, planningProfile.cookingForPrefs);
  const needed = planningProfile.cookingForServings;
  // Only worth saying when someone other than an adult you is at the table.
  const showServings = needed !== undefined && needed !== 1;
  if (!notes.length && !showServings) return null;
  const left = leftoverEstimate(servings, needed);
  return (
    <View style={{ gap: 2 }}>
      {notes.map((n) => (
        <Text key={n} style={{ color: C.danger, fontSize: 14 }}>
          {n}
        </Text>
      ))}
      {showServings && (
        <Text style={{ color: C.muted, fontSize: 14 }}>
          {t('tonight.cookingFor.eatsAbout', { count: needed })}
          {servings < needed - 0.2
            ? t('tonight.cookingFor.biggerBatch', { servings })
            : left > 0
              ? t('tonight.cookingFor.expectLeftovers', { count: left })
              : t('tonight.cookingFor.noLeftovers')}
        </Text>
      )}
    </View>
  );
}
