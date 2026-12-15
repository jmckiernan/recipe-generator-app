// Responsive layout pieces. Phones and narrow windows keep the single-column
// mobile layout; wide screens (desktop web, tablets) get a sidebar, a readable
// content width, columns, and card grids.

import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type PressableStateCallbackType, type ViewStyle } from 'react-native';
import { router, type Href } from 'expo-router';
import { useColors, makeStyles } from './useTheme';
import { toggleState } from './a11yState';
import { REPLAY_PRIVATE } from '../domain/analytics';

/** Pressable state on the web also reports mouse hover. */
export type PressState = PressableStateCallbackType & { hovered?: boolean };

/** Width at which the desktop layout kicks in. */
export const WIDE = 900;

export function useWide(): boolean {
  return useWindowDimensions().width >= WIDE;
}

const SIDEBAR = 232;
const PAGE_PAD = 80;
const PAGE_MAX = 1180;

/** Side columns shrink a little on smaller laptops. */
function effectiveSide(width: number, sideWidth: number): number {
  return width < 1200 ? Math.min(sideWidth, 300) : sideWidth;
}

/**
 * How many cards fit side by side in the main column next to a side column
 * of `sideWidth` (0 = no side column), with cards at least `minCard` wide.
 */
export function useMainColumns(sideWidth: number, minCard = 300, max = 3): number {
  const { width } = useWindowDimensions();
  if (width < WIDE) return 1;
  const content = Math.min(width - SIDEBAR - PAGE_PAD, PAGE_MAX - PAGE_PAD);
  const main = content - (sideWidth ? effectiveSide(width, sideWidth) + 24 : 0);
  return Math.max(1, Math.min(max, Math.floor((main + 16) / (minCard + 16))));
}

/** Columns for a card grid at the current width. */
export function useGridColumns(min = 1, max = 3): number {
  const { width } = useWindowDimensions();
  const cols = width >= 1500 ? 3 : width >= WIDE ? 2 : 1;
  return Math.max(min, Math.min(max, cols));
}

/**
 * A scrolling page. On wide screens: centered at a readable width with a page
 * title (the sidebar replaces the top bar there). On phones: the usual padding.
 */
export function Page({
  title,
  subtitle,
  actions,
  maxWidth = 1180,
  replayPrivate,
  children,
}: {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  maxWidth?: number;
  /** Hide all of this page's text in web session replays (names, allergies, invite codes). */
  replayPrivate?: boolean;
  children: React.ReactNode;
}) {
  const l = useLayoutStyles();
  const C = useColors();
  const wide = useWide();
  return (
    <ScrollView
      testID={replayPrivate ? `${REPLAY_PRIVATE}-page` : undefined}
      style={{ flex: 1, backgroundColor: C.bg }}
      contentContainerStyle={
        wide
          ? { paddingHorizontal: 40, paddingTop: 32, paddingBottom: 64, width: '100%', maxWidth, alignSelf: 'center', gap: 20 }
          : { padding: 16, gap: 14 }
      }
      keyboardShouldPersistTaps="handled"
    >
      {wide && title ? (
        <View style={l.header}>
          <View style={{ flexShrink: 1, gap: 4 }}>
            <Text role="heading" aria-level={1} style={l.title}>
              {title}
            </Text>
            {subtitle ? <Text style={l.subtitle}>{subtitle}</Text> : null}
          </View>
          {actions ? <View style={{ flexDirection: 'row', gap: 8 }}>{actions}</View> : null}
        </View>
      ) : null}
      {children}
    </ScrollView>
  );
}

/** Main content plus a side column on wide screens; stacked on phones (side first if `sideFirst`). */
export function Columns({
  main,
  side,
  sideWidth = 360,
  sideFirst = false,
}: {
  main: React.ReactNode;
  side: React.ReactNode;
  sideWidth?: number;
  sideFirst?: boolean;
}) {
  const { width } = useWindowDimensions();
  const wide = width >= WIDE;
  sideWidth = effectiveSide(width, sideWidth);
  if (!wide) {
    return (
      <View style={{ gap: 14 }}>
        {sideFirst ? side : main}
        {sideFirst ? main : side}
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 24, alignItems: 'flex-start' }}>
      {sideFirst && <View style={{ width: sideWidth, gap: 16 }}>{side}</View>}
      <View style={{ flex: 1, minWidth: 0, gap: 16 }}>{main}</View>
      {!sideFirst && <View style={{ width: sideWidth, gap: 16 }}>{side}</View>}
    </View>
  );
}

/** Equal-width card grid. */
export function Grid({ columns, gap = 16, children }: { columns: number; gap?: number; children: React.ReactNode }) {
  const kids = React.Children.toArray(children).filter(Boolean);
  if (columns <= 1) return <View style={{ gap: 12 }}>{kids}</View>;
  const rows: React.ReactNode[][] = [];
  kids.forEach((k, i) => {
    if (i % columns === 0) rows.push([]);
    rows[rows.length - 1].push(k);
  });
  return (
    <View style={{ gap }}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap, alignItems: 'stretch' }}>
          {row.map((k, i) => (
            <View key={i} style={{ flex: 1, minWidth: 0 }}>
              {k}
            </View>
          ))}
          {Array.from({ length: columns - row.length }).map((_, i) => (
            <View key={`pad${i}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * Columns that each stack on their own, so a tall block in one column doesn't
 * leave a gap next to a short one (unlike Grid's rows). Blocks go to the
 * shortest column, judged by `weight` (e.g. number of rows inside).
 */
export function Masonry({
  columns,
  gap = 16,
  blocks,
}: {
  columns: number;
  gap?: number;
  blocks: { key: string; weight: number; node: React.ReactNode }[];
}) {
  if (columns <= 1) return <View style={{ gap }}>{blocks.map((b) => <View key={b.key}>{b.node}</View>)}</View>;
  const cols: { weight: number; items: typeof blocks }[] = Array.from({ length: columns }, () => ({ weight: 0, items: [] }));
  for (const b of blocks) {
    const target = cols.reduce((min, c) => (c.weight < min.weight ? c : min), cols[0]);
    target.items.push(b);
    target.weight += b.weight;
  }
  return (
    <View style={{ flexDirection: 'row', gap, alignItems: 'flex-start' }}>
      {cols.map((c, i) => (
        <View key={i} style={{ flex: 1, minWidth: 0, gap }}>
          {c.items.map((b) => (
            <View key={b.key}>{b.node}</View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** A labeled, connected group of choices (replaces rows of loose chips). */
export function Segmented<T>({
  label,
  options,
  value,
  onChange,
}: {
  label?: string;
  options: { label: string; value: T }[];
  value: T;
  onChange: (v: T) => void;
}) {
  const l = useLayoutStyles();
  return (
    <View style={l.segWrap}>
      {label ? <Text style={l.segLabel}>{label}</Text> : null}
      <View style={l.seg}>
        {options.map((o, i) => {
          const active = o.value === value;
          return (
            <Pressable
              key={o.label}
              onPress={() => onChange(o.value)}
              accessibilityRole="button"
              {...toggleState(active)}
              style={[l.segItem, i > 0 && l.segDivider, active && l.segActive]}
            >
              <Text style={[l.segText, active && l.segTextActive]} numberOfLines={1}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** A tappable card that navigates somewhere. */
export function LinkCard({ href, title, body, style }: { href: Href; title: string; body?: string; style?: ViewStyle }) {
  const l = useLayoutStyles();
  const C = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(href)}
      style={({ hovered, pressed }: PressState) => [l.linkCard, (hovered || pressed) && l.linkCardHover, style]}
    >
        <View style={{ flexShrink: 1, gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }}>{title}</Text>
          {body ? <Text style={{ fontSize: 13, color: C.muted }}>{body}</Text> : null}
        </View>
        <Text style={{ color: C.primary, fontSize: 20 }}>›</Text>
    </Pressable>
  );
}

/** Small section heading inside a page. */
export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  const C = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
      <Text style={{ fontSize: 18, fontWeight: '700', color: C.text }}>{children}</Text>
      {right}
    </View>
  );
}

const useLayoutStyles = makeStyles((C) => ({
  header: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, marginBottom: 4 },
  title: { fontSize: 30, fontWeight: '700', color: C.text, letterSpacing: -0.5 },
  subtitle: { fontSize: 15, color: C.muted },
  segWrap: { gap: 6 },
  segLabel: { fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  seg: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    flexWrap: 'wrap',
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    backgroundColor: C.card,
    overflow: 'hidden',
  },
  segItem: { paddingHorizontal: 12, paddingVertical: 7 },
  segDivider: { borderLeftWidth: 1, borderLeftColor: C.border },
  segActive: { backgroundColor: C.primary },
  segText: { fontSize: 14, color: C.text },
  segTextActive: { color: C.onPrimary, fontWeight: '600' },
  linkCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    backgroundColor: C.card,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border,
  },
  linkCardHover: { borderColor: C.primary },
}));
