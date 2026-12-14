// Tonight: "Tonight: Sam is cooking Chicken tikka" or "You're cooking … tonight",
// shown only when tonight's planned dinner has a cook (Week plan → Cook).

import { Pressable, Text } from 'react-native';
import { router } from 'expo-router';
import { useAppData } from '../state';
import { tonightLine } from '../domain/mealCooks';
import { toISODate } from '../domain/shelfLife';
import { useMealCooks } from './useMealCooks';
import { useSavedPlan } from './usePlanReminder';
import { CookAvatar } from './CookPicker';
import { useColors, Card, Row } from './ui';

export function TonightCook() {
  const C = useColors();
  const { findRecipe } = useAppData();
  const saved = useSavedPlan();
  const { cooks, options, myUserId, cookOf, ready } = useMealCooks();
  if (!ready || saved === undefined) return null;
  const today = toISODate(new Date());
  const off = !!saved?.skip.includes(today);
  const recipeId = off ? undefined : saved?.fixed[today];
  const planned = recipeId ? (findRecipe(recipeId)?.title ?? cooks[today]?.recipeTitle) : undefined;
  // Nothing planned here, but a household member planned tonight and set a cook: show theirs.
  const line = off ? null : tonightLine(cooks, today, planned, options, myUserId);
  const cook = cookOf(today);
  if (!line || !cook) return null;
  const id = recipeId ?? cooks[today]?.recipeId;
  return (
    <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primary }}>
      <Pressable
        accessibilityRole="link"
        onPress={() => (id ? router.push({ pathname: '/recipe/[id]', params: { id } }) : router.push('/plan'))}
      >
        <Row style={{ flexWrap: 'nowrap' }}>
          <CookAvatar cook={cook} size={28} />
          <Text testID="tonight-cook" style={{ color: C.text, fontSize: 16, fontWeight: '600', flexShrink: 1 }}>
            {line}
          </Text>
        </Row>
      </Pressable>
    </Card>
  );
}
