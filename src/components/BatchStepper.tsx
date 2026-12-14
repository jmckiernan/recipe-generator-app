// − 2x batch + : multiply a recipe. Goes up as far as you like (well, 12x).
// ServingsStepper: − 5 servings + : any number of servings, for the recipe page.
// The two share one value there: servings ÷ the recipe's servings is the batch.
import { Pressable, Text, View } from 'react-native';
import { useColors } from './useTheme';
import { t, type TKey } from '../i18n';
import { useT } from '../i18n/LanguageProvider';

const WORDS: Record<number, TKey> = { 1: 'plan.batch.single', 2: 'plan.batch.double', 3: 'plan.batch.triple', 4: 'plan.batch.quadruple' };
/** 2 → "Double (2x)", 1.5 → "1.5x batch". */
export const batchLabel = (n: number) => (WORDS[n] ? t(WORDS[n]) : t('plan.batch.other', { n: Math.round(n * 100) / 100 }));
const MAX = 12;

function StepButton({ text, onPress, disabled, a11y }: { text: string; onPress: () => void; disabled: boolean; a11y: string }) {
  const C = useColors();
  return (
    <Pressable
      onPress={() => !disabled && onPress()}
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
}

function Stepper(props: {
  label: string;
  text: string;
  onMinus: () => void;
  onPlus: () => void;
  minusDisabled: boolean;
  plusDisabled: boolean;
  minusA11y: string;
  plusA11y: string;
}) {
  const C = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{props.label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <StepButton text="−" onPress={props.onMinus} disabled={props.minusDisabled} a11y={props.minusA11y} />
        <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, minWidth: 120, textAlign: 'center' }} accessibilityLiveRegion="polite">
          {props.text}
        </Text>
        <StepButton text="+" onPress={props.onPlus} disabled={props.plusDisabled} a11y={props.plusA11y} />
      </View>
    </View>
  );
}

export function BatchStepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label?: string }) {
  const { t } = useT();
  // From an in-between batch (1.5x, after picking servings) the buttons go to the next whole batch.
  return (
    <Stepper
      label={label ?? t('plan.batch.size')}
      text={batchLabel(value)}
      onMinus={() => onChange(Math.max(1, Math.ceil(value - 1e-9) - 1))}
      onPlus={() => onChange(Math.min(MAX, Math.floor(value + 1e-9) + 1))}
      minusDisabled={value <= 1}
      plusDisabled={value >= MAX}
      minusA11y={t('plan.batch.smaller')}
      plusA11y={t('plan.batch.bigger')}
    />
  );
}

export function ServingsStepper({ value, onChange, max = 48 }: { value: number; onChange: (n: number) => void; max?: number }) {
  const { t } = useT();
  return (
    <Stepper
      label={t('plan.batch.servings')}
      text={t('common.servings', { count: value })}
      onMinus={() => onChange(Math.max(1, value - 1))}
      onPlus={() => onChange(Math.min(max, value + 1))}
      minusDisabled={value <= 1}
      plusDisabled={value >= max}
      minusA11y={t('plan.batch.fewer')}
      plusA11y={t('plan.batch.more')}
    />
  );
}
