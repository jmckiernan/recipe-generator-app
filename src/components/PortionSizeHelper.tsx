// "Not sure? Work it out from height and weight": under the portion chips, a small
// calculator that suggests an adult size from height, weight, age, sex (optional),
// how active someone is and whether they want to keep, lose or gain weight
// (domain/portionEstimate). Feet, inches and pounds, or centimeters and kilograms,
// by your units setting. Nothing typed here is saved; "Use …" just picks the chip.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { useAppData } from '../state';
import { portionLabel, type PortionSize } from '../domain/household';
import {
  ACTIVITIES,
  WEIGHT_GOALS,
  feetInchesToCm,
  formatCalories,
  parseAmount,
  poundsToKg,
  suggestAdultSize,
  type Activity,
  type Sex,
  type WeightGoal,
} from '../domain/portionEstimate';
import { unitSystemFor } from '../domain/units';
import { Button, Chip, Input, Muted, Row, useColors } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function PortionSizeHelper({
  value,
  onChange,
  goal: startGoal = 'maintain',
}: {
  value: PortionSize;
  onChange: (p: PortionSize) => void;
  /** Where the goal starts: from your own goal setting on Your portion. */
  goal?: WeightGoal;
}) {
  const { t, lang } = useT();
  const C = useColors();
  const { profile } = useAppData();
  const us = unitSystemFor(profile.units) === 'us';
  const [open, setOpen] = useState(false);
  const [feet, setFeet] = useState('');
  const [inches, setInches] = useState('');
  const [pounds, setPounds] = useState('');
  const [cm, setCm] = useState('');
  const [kg, setKg] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<Sex>();
  const [activity, setActivity] = useState<Activity>();
  const [goal, setGoal] = useState<WeightGoal>(startGoal);

  if (!open) return <Chip label={t('account.profile.sizeHelper.open')} onPress={() => setOpen(true)} />;

  const ft = parseAmount(feet);
  const inch = inches.trim() ? parseAmount(inches) : 0;
  const lb = parseAmount(pounds);
  const heightCm = us ? (ft !== undefined && inch !== undefined ? feetInchesToCm(ft, inch) : undefined) : parseAmount(cm);
  const weightKg = us ? (lb !== undefined ? poundsToKg(lb) : undefined) : parseAmount(kg);
  const s = suggestAdultSize({ heightCm, weightKg, age: parseAmount(age), sex, activity, goal });

  // A number box with its unit after it ("6 ft"), kept together when the row wraps.
  const box = (v: string, set: (v: string) => void, unit: string, label: string, width = 60) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Input
        value={v}
        onChangeText={set}
        accessibilityLabel={label}
        keyboardType="decimal-pad"
        maxLength={5}
        style={{ width, paddingHorizontal: 10 }}
      />
      <Text style={{ color: C.muted, fontSize: 15 }}>{unit}</Text>
    </View>
  );
  const label = (text: string) => <Text style={{ color: C.text, fontSize: 15 }}>{text}</Text>;

  return (
    <View style={{ gap: 8, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: C.border }}>
      <Muted>{t('account.profile.sizeHelper.intro')}</Muted>
      <Row>
        {label(t('account.profile.sizeHelper.height'))}
        {us ? (
          <>
            {box(feet, setFeet, t('account.profile.sizeHelper.feet'), t('account.profile.sizeHelper.feetLabel'))}
            {box(inches, setInches, t('account.profile.sizeHelper.inches'), t('account.profile.sizeHelper.inchesLabel'))}
          </>
        ) : (
          box(cm, setCm, t('account.profile.sizeHelper.centimeters'), t('account.profile.sizeHelper.centimetersLabel'), 80)
        )}
      </Row>
      <Row>
        {label(t('account.profile.sizeHelper.weight'))}
        {us
          ? box(pounds, setPounds, t('account.profile.sizeHelper.pounds'), t('account.profile.sizeHelper.poundsLabel'), 80)
          : box(kg, setKg, t('account.profile.sizeHelper.kilograms'), t('account.profile.sizeHelper.kilogramsLabel'), 80)}
        {label(t('account.profile.sizeHelper.age'))}
        {box(age, setAge, t('account.profile.sizeHelper.years'), t('account.profile.sizeHelper.ageLabel'))}
      </Row>

      <Muted>{t('account.profile.sizeHelper.sexTitle')}</Muted>
      <Row>
        {(['male', 'female'] as Sex[]).map((x) => (
          <Chip key={x} label={t(`account.profile.sizeHelper.${x}`)} active={sex === x} onPress={() => setSex(sex === x ? undefined : x)} />
        ))}
      </Row>

      <Muted>{t('account.profile.sizeHelper.activityTitle')}</Muted>
      <Row>
        {ACTIVITIES.map((a) => (
          <Chip key={a} label={t(`account.profile.sizeHelper.activity.${a}`)} active={activity === a} onPress={() => setActivity(a)} />
        ))}
      </Row>

      <Muted>{t('account.profile.sizeHelper.goalTitle')}</Muted>
      <Row>
        {WEIGHT_GOALS.map((g) => (
          <Chip key={g} label={t(`account.profile.sizeHelper.goal.${g}`)} active={goal === g} onPress={() => setGoal(g)} />
        ))}
      </Row>

      {s.kind === 'size' ? (
        <>
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }} accessibilityLiveRegion="polite">
            {t('account.profile.sizeHelper.result', { calories: formatCalories(s.calories, lang), size: portionLabel(s.portion) })}
          </Text>
          {value === s.portion ? (
            <Muted>{t('account.profile.sizeHelper.chosen', { size: portionLabel(s.portion) })}</Muted>
          ) : (
            <Button label={t('account.profile.sizeHelper.use', { size: portionLabel(s.portion) })} onPress={() => onChange(s.portion)} />
          )}
        </>
      ) : (
        <Muted>{t(`account.profile.sizeHelper.${s.kind}`)}</Muted>
      )}
      <Muted>{t('account.profile.sizeHelper.how')}</Muted>
      <Row>
        <Chip label={t('account.profile.sizeHelper.close')} onPress={() => setOpen(false)} />
      </Row>
    </View>
  );
}
