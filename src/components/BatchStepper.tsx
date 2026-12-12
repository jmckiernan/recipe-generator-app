// − 2x batch + : multiply a recipe. Goes up as far as you like (well, 12x).
import { Pressable, Text, View } from 'react-native';
import { C } from './theme';

const WORDS: Record<number, string> = { 1: 'Single batch', 2: 'Double (2x)', 3: 'Triple (3x)', 4: 'Quadruple (4x)' };
export const batchLabel = (n: number) => WORDS[n] ?? `${n}x batch`;
const MAX = 12;

export function BatchStepper({ value, onChange, label = 'Batch size' }: { value: number; onChange: (n: number) => void; label?: string }) {
  const btn = (text: string, next: number, disabled: boolean, a11y: string) => (
    <Pressable
      onPress={() => !disabled && onChange(next)}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled }}
      hitSlop={6}
      style={{
        width: 38,
        height: 38,
        borderRadius: 19,
        borderWidth: 1,
        borderColor: disabled ? C.border : C.primary,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: C.card,
      }}
    >
      <Text style={{ fontSize: 20, fontWeight: '700', color: disabled ? C.border : C.primary, lineHeight: 22 }}>{text}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        {btn('−', value - 1, value <= 1, 'Smaller batch')}
        <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, minWidth: 120, textAlign: 'center' }} accessibilityLiveRegion="polite">
          {batchLabel(value)}
        </Text>
        {btn('+', value + 1, value >= MAX, 'Bigger batch')}
      </View>
    </View>
  );
}
