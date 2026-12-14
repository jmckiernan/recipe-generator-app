// Week plan: the "Cook: <name>" chip on each dinner, and the picker it opens
// (Anyone, Me, household members, people you cook for).

import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import type { CookOption, CookRef } from '../domain/mealCooks';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Chip, Row } from './ui';

const COLORS = ['#2E7D5B', '#B5532A', '#3D63A8', '#8A4FA3', '#A07B12', '#1F7E8C'];

function colorFor(key: string): string {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

/** A small round initial for a cook. */
export function CookAvatar({ cook, size = 22 }: { cook: CookOption; size?: number }) {
  const C = useColors();
  const { t } = useT();
  const label = cook.key === 'me' ? t('tonight.cook.me') : cook.initial;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colorFor(cook.key), alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ color: C.onAvatar, fontSize: label.length > 1 ? size * 0.4 : size * 0.5, fontWeight: '700' }}>{label}</Text>
    </View>
  );
}

export function CookPicker({
  cook,
  options,
  onPick,
}: {
  cook: CookOption | null;
  options: CookOption[];
  onPick: (ref: CookRef | null) => void;
}) {
  const { t } = useT();
  const C = useColors();
  const [open, setOpen] = useState(false);
  const label = cook ? t('tonight.cook.cookName', { name: cook.name }) : t('tonight.cook.cookAnyone');
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          gap: 6,
          paddingLeft: cook ? 4 : 12,
          paddingRight: 12,
          paddingVertical: 4,
          borderRadius: 999,
          borderWidth: 1,
          borderColor: cook ? C.primary : C.border,
          backgroundColor: cook ? C.primarySoft : C.card,
        }}
      >
        {cook && <CookAvatar cook={cook} />}
        <Text style={{ fontSize: 14, color: cook ? C.primary : C.muted, fontWeight: cook ? '600' : '400' }}>{label}</Text>
        <Text style={{ fontSize: 11, color: C.muted }}>{open ? '▲' : '▼'}</Text>
      </Pressable>
      {open && (
        <Row>
          <Chip
            label={t('tonight.cook.anyone')}
            active={!cook}
            onPress={() => {
              onPick(null);
              setOpen(false);
            }}
          />
          {options.map((o) => (
            <Chip
              key={o.key}
              label={o.name}
              active={cook?.key === o.key}
              onPress={() => {
                onPick(o.ref);
                setOpen(false);
              }}
            />
          ))}
        </Row>
      )}
    </View>
  );
}
