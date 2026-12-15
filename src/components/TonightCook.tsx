// Tonight: "Tonight: Sam is cooking Chicken tikka" or "You're cooking … tonight",
// shown only when today's planned meals have a cook (Week plan → Cook). With breakfast
// and lunch planned too, their lines come first, until that meal's time has passed.

import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAppData } from '../state';
import { mealLine, slotKey } from '../domain/mealCooks';
import { DAY_MEALS, mealAt, type DayMeal } from '../domain/recipeTypes';
import { slotsOf } from '../domain/weekPlan';
import { toISODate } from '../domain/shelfLife';
import { useMealCooks } from './useMealCooks';
import { useSavedPlan } from './usePlanReminder';
import { CookAvatar } from './CookPicker';
import { useColors, Card, Row } from './ui';

const TEST_IDS: Record<DayMeal, string> = { breakfast: 'tonight-cook-breakfast', lunch: 'tonight-cook-lunch', dinner: 'tonight-cook' };

export function TonightCook() {
  const C = useColors();
  const { findRecipe } = useAppData();
  const saved = useSavedPlan();
  const { cooks, options, myUserId, cookOf, ready } = useMealCooks();
  if (!ready || saved === undefined) return null;
  const now = new Date();
  const today = toISODate(now);
  // Breakfast until 11, lunch until 3; dinner all day, as before.
  const ahead = DAY_MEALS.slice(DAY_MEALS.indexOf(mealAt(now)));
  const lines = ahead.flatMap((meal) => {
    const slots = saved ? slotsOf(saved, meal) : undefined;
    if (slots?.skip.includes(today)) return [];
    const recipeId = slots?.fixed[today];
    const assigned = cooks[slotKey(today, meal)];
    const planned = recipeId ? (findRecipe(recipeId)?.title ?? assigned?.recipeTitle) : undefined;
    // Nothing planned here, but a household member planned it and set a cook: show theirs.
    const line = mealLine(cooks, today, meal, planned, options, myUserId);
    const cook = cookOf(today, meal);
    if (!line || !cook) return [];
    return [{ meal, line, cook, id: recipeId ?? assigned?.recipeId }];
  });
  if (!lines.length) return null;
  return (
    <Card style={{ backgroundColor: C.primarySoft, borderColor: C.primary }}>
      <View style={{ gap: 10 }}>
        {lines.map(({ meal, line, cook, id }) => (
          <Pressable
            key={meal}
            accessibilityRole="link"
            onPress={() => (id ? router.push({ pathname: '/recipe/[id]', params: { id } }) : router.push('/plan'))}
          >
            <Row style={{ flexWrap: 'nowrap' }}>
              <CookAvatar cook={cook} size={28} />
              <Text testID={TEST_IDS[meal]} style={{ color: C.text, fontSize: 16, fontWeight: '600', flexShrink: 1 }}>
                {line}
              </Text>
            </Row>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}
