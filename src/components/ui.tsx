// Small shared UI pieces and the color palette.

import React from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { daysUntil } from '../domain/shelfLife';
import { useWide, type PressState } from './layout';

import { makeStyles, useColors, useTheme } from './useTheme';
import { useT } from '../i18n/LanguageProvider';
import { toggleState } from './a11yState';

export { useColors };

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  const s = useUiStyles();
  return <View style={[s.card, style]}>{children}</View>;
}

export function H1({ children }: { children: React.ReactNode }) {
  const s = useUiStyles();
  return <Text style={s.h1}>{children}</Text>;
}

export function H2({ children }: { children: React.ReactNode }) {
  const s = useUiStyles();
  return <Text style={s.h2}>{children}</Text>;
}

export function Muted({ children }: { children: React.ReactNode }) {
  const s = useUiStyles();
  return <Text style={s.muted}>{children}</Text>;
}

export function Chip({
  label,
  active,
  onPress,
}: {
  label: string;
  active?: boolean;
  onPress?: () => void;
}) {
  const s = useUiStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      {...toggleState(!!active)}
      style={[s.chip, active && s.chipActive]}
    >
      <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  disabled,
  busy,
  center,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  /** Working on the last press (saving, say): it can't be pressed again, and screen readers hear "busy". */
  busy?: boolean;
  /** Center the label-sized desktop button instead of pinning it left (for centered layouts). */
  center?: boolean;
}) {
  const s = useUiStyles();
  const C = useColors();
  const wide = useWide();
  const bg = kind === 'primary' ? C.primary : kind === 'danger' ? C.dangerSoft : C.primarySoft;
  const fg = kind === 'primary' ? C.onPrimary : kind === 'danger' ? C.danger : C.primary;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      accessibilityRole="button"
      style={({ pressed, hovered }: PressState) => [
        s.btn,
        // Full-width buttons suit phones; on desktop they size to their label.
        wide && { alignSelf: center ? 'center' : 'flex-start', paddingHorizontal: 20, paddingVertical: 10 },
        { backgroundColor: bg, opacity: disabled || busy ? 0.5 : pressed ? 0.8 : hovered ? 0.92 : 1 },
      ]}
    >
      <Text style={[s.btnText, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Input(props: TextInputProps) {
  const s = useUiStyles();
  const { colors: C, scheme } = useTheme();
  return <TextInput placeholderTextColor={C.muted} keyboardAppearance={scheme} {...props} style={[s.input, props.style]} />;
}

export function ExpiryBadge({
  expiresAt,
  estimated,
  dateKind,
}: {
  expiresAt: string;
  estimated?: boolean;
  /** Past a best-by date or an estimate: "check it" (often still fine). Past a use-by: "expired". */
  dateKind?: string;
}) {
  const { t } = useT();
  const s = useUiStyles();
  const C = useColors();
  const d = daysUntil(expiresAt);
  const soft = d < 0 && (estimated || dateKind === 'best-by' || dateKind === 'sell-by' || dateKind === 'estimated');
  const label = soft
    ? t('account.badge.checkIt')
    : d < 0
      ? t('account.badge.expired')
      : d === 0
        ? t('account.badge.today')
        : d === 1
          ? t('account.badge.tomorrow')
          : d > 60
            ? t('account.badge.months', { count: Math.round(d / 30) })
            : t('account.badge.days', { count: d });

  const [bg, fg] = soft ? [C.warnSoft, C.warn] : d <= 1 ? [C.dangerSoft, C.danger] : d <= 3 ? [C.warnSoft, C.warn] : [C.primarySoft, C.primary];
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <Text style={[s.badgeText, { color: fg }]}>
        {estimated ? '~' : ''}
        {label}
      </Text>
    </View>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }, style]}>{children}</View>;
}

const useUiStyles = makeStyles((C) => ({
  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
    gap: 6,
  },
  h1: { fontSize: 26, fontWeight: '700', color: C.text },
  h2: { fontSize: 17, fontWeight: '600', color: C.text },
  muted: { fontSize: 14, color: C.muted },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.card,
  },
  chipActive: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 14, color: C.text },
  chipTextActive: { color: C.onPrimary, fontWeight: '600' },
  btn: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center' },
  btnText: { fontSize: 16, fontWeight: '600' },
  input: {
    backgroundColor: C.inputBg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    color: C.text,
  },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  badgeText: { fontSize: 12, fontWeight: '600' },
}));
