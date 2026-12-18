// Charts for the Spending report, drawn with Views (no chart library): a bar for each
// month, and a share bar for a row of figures. One hue (the app's primary) in light and
// dark mode; the month shown is marked by an outline and a bold label, never by color
// alone. Each bar is a button with its figure as its label, and the page gives each chart
// a text equivalent (the figures beside the bars, or a table).

import { Pressable, Text, View } from 'react-native';
import { useColors } from './ui';
import { toggleState } from './a11yState';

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
              {...toggleState(on)}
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

export interface PairBar {
  key: string;
  /** Under the pair: "Dec". */
  short: string;
  /** Read out: "December 2026: groceries $412.30, eating out $96.10". */
  label: string;
  /** The left bar (the app's primary). */
  a: number;
  /** The right bar (amber), always beside its pair and named in the legend. */
  b: number;
}

/**
 * Two bars per month side by side, oldest on the left: groceries (primary) and eating out
 * (amber), with a legend. Not a button: the page gives it a table as its text equivalent.
 */
export function PairChart({ bars, label, legend }: { bars: PairBar[]; label: string; legend: [string, string] }) {
  const C = useColors();
  const max = Math.max(1, ...bars.map((b) => Math.max(b.a, b.b)));
  const h = (v: number) => (v > 0 ? Math.max(3, (v / max) * HEIGHT) : 0);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${label}. ${bars.map((b) => b.label).join('. ')}`} style={{ gap: 4 }}>
      <View style={{ height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 4, borderBottomWidth: 1, borderBottomColor: C.border }}>
        {bars.map((b) => (
          <View key={b.key} style={{ flex: 1, maxWidth: 56, height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 1 }}>
            <View style={{ flex: 1, height: h(b.a), backgroundColor: C.primary, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
            <View style={{ flex: 1, height: h(b.b), backgroundColor: C.warn, borderTopLeftRadius: 3, borderTopRightRadius: 3 }} />
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        {bars.map((b) => (
          <Text key={b.key} numberOfLines={1} style={{ flex: 1, maxWidth: 56, textAlign: 'center', fontSize: 11, color: C.muted }}>
            {b.short}
          </Text>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: 16, flexWrap: 'wrap' }}>
        {legend.map((name, i) => (
          <View key={name} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <View style={{ width: 12, height: 12, borderRadius: 2, backgroundColor: i === 0 ? C.primary : C.warn }} />
            <Text style={{ color: C.text, fontSize: 13 }}>{name}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
