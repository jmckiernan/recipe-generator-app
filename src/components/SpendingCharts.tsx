// Charts for the Spending report, drawn with Views (no chart library): a bar for each
// month, and a share bar for a row of figures. One hue (the app's primary) in light and
// dark mode; the month shown is marked by an outline and a bold label, never by color
// alone. Each bar is a button with its figure as its label, and the page gives each chart
// a text equivalent (the figures beside the bars, or a table).

import { Pressable, Text, View } from 'react-native';
import { useColors } from './ui';

export interface MonthBar {
  key: string;
  /** Under the bar: "Dec". */
  short: string;
  /** Read out: "December 2026: $412.30". */
  label: string;
  value: number;
}

const HEIGHT = 140;

/** A bar per month, oldest on the left, with a dashed line at the usual month. */
export function MonthChart({
  bars,
  selected,
  onSelect,
  average,
  label,
}: {
  bars: MonthBar[];
  selected: string;
  onSelect: (key: string) => void;
  average?: number;
  label: string;
}) {
  const C = useColors();
  const max = Math.max(1, average ?? 0, ...bars.map((b) => b.value));
  return (
    <View accessibilityLabel={label} style={{ gap: 4 }}>
      <View style={{ height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 4, borderBottomWidth: 1, borderBottomColor: C.border }}>
        {average !== undefined && average > 0 && (
          <View
            pointerEvents="none"
            testID="usual-line"
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: (average / max) * HEIGHT,
              borderTopWidth: 1,
              borderStyle: 'dashed',
              borderColor: C.text,
              zIndex: 1,
            }}
          />
        )}
        {bars.map((b) => {
          const on = b.key === selected;
          const h = b.value > 0 ? Math.max(3, (b.value / max) * HEIGHT) : 0;
          return (
            <Pressable
              key={b.key}
              onPress={() => onSelect(b.key)}
              accessibilityRole="button"
              accessibilityLabel={b.label}
              accessibilityState={{ selected: on }}
              style={{ flex: 1, maxWidth: 56, height: HEIGHT, justifyContent: 'flex-end' }}
            >
              <View
                style={{
                  height: h,
                  backgroundColor: C.primary,
                  borderTopLeftRadius: 4,
                  borderTopRightRadius: 4,
                  borderWidth: on ? 2 : 0,
                  borderBottomWidth: 0,
                  borderColor: C.text,
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {bars.map((b) => {
          const on = b.key === selected;
          return (
            <Text
              key={b.key}
              numberOfLines={1}
              style={{ flex: 1, maxWidth: 56, textAlign: 'center', fontSize: 11, color: on ? C.text : C.muted, fontWeight: on ? '700' : '400' }}
            >
              {b.short}
            </Text>
          );
        })}
      </View>
    </View>
  );
}

/** A thin bar for a share, 0–1 of the largest row. */
export function ShareBar({ share, height = 6 }: { share: number; height?: number }) {
  const C = useColors();
  return (
    <View style={{ height, backgroundColor: C.bg, borderRadius: height / 2 }} importantForAccessibility="no" accessibilityElementsHidden>
      <View style={{ height, width: `${Math.max(0, Math.min(1, share)) * 100}%`, backgroundColor: C.primary, borderRadius: height / 2 }} />
    </View>
  );
}
