// Chips for "what kind of recipe?": breakfast, high protein, soup...
import { Text, View } from 'react-native';
import { RECIPE_TYPES, type RecipeTypeId } from '../domain/recipeTypes';
import { Chip, Row } from './ui';
import { useColors } from './useTheme';

export function RecipeTypePicker({
  value,
  onChange,
  label = 'Kind of recipe',
  hideMeals,
}: {
  value: RecipeTypeId[];
  onChange: (next: RecipeTypeId[]) => void;
  label?: string;
  /** Week plan is all dinners, so breakfast/lunch/dinner don't apply. */
  hideMeals?: boolean;
}) {
  const C = useColors();
  const types = RECIPE_TYPES.filter((t) => !(hideMeals && t.group === 'meal'));
  const toggle = (id: RecipeTypeId) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Text>
      <Row style={{ gap: 6 }}>
        <Chip label="Anything" active={value.length === 0} onPress={() => onChange([])} />
        {types.map((t) => (
          <Chip key={t.id} label={t.label} active={value.includes(t.id)} onPress={() => toggle(t.id)} />
        ))}
      </Row>
    </View>
  );
}
