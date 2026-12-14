// Chips for "what kind of recipe?": breakfast, high protein, soup...
import { Text, View } from 'react-native';
import { RECIPE_TYPES, recipeTypeLabel, typeFitsMeal, type MealId, type RecipeTypeId } from '../domain/recipeTypes';
import { useT } from '../i18n/LanguageProvider';
import { Chip, Row } from './ui';
import { useColors } from './useTheme';

export function RecipeTypePicker({
  value,
  onChange,
  label,
  hideMeals,
  meal,
}: {
  value: RecipeTypeId[];
  onChange: (next: RecipeTypeId[]) => void;
  label?: string;
  /** Leave out breakfast/lunch/dinner: Week plan is all dinners, and Tonight picks the meal on its own. */
  hideMeals?: boolean;
  /** Only the chips that go with this meal: cakes and cookies for dessert, soups and pasta for dinner. */
  meal?: MealId;
}) {
  const { t: tr } = useT();
  const C = useColors();
  const types = RECIPE_TYPES.filter((t) => !(hideMeals && t.group === 'meal') && typeFitsMeal(t.id, meal));
  const toggle = (id: RecipeTypeId) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label ?? tr('tonight.recipeTypes.label')}</Text>
      <Row style={{ gap: 6 }}>
        <Chip label={tr('tonight.recipeTypes.anything')} active={value.length === 0} onPress={() => onChange([])} />
        {types.map((t) => (
          <Chip key={t.id} label={recipeTypeLabel(t.id)} active={value.includes(t.id)} onPress={() => toggle(t.id)} />
        ))}
      </Row>
    </View>
  );
}
