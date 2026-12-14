// The feature guide on the Admin screen: every feature, how it works, and how to
// check it yourself. The words live in src/data/featureGuide.ts.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { FEATURE_GUIDE, searchFeatures, type Feature } from '../data/featureGuide';
import { useColors, Card, Chip, H2, Input, Muted, Row } from './ui';

export function FeatureGuide() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const groups = useMemo(() => searchFeatures(FEATURE_GUIDE, query), [query]);
  const total = FEATURE_GUIDE.reduce((n, g) => n + g.features.length, 0);
  const shownIds = groups.flatMap((g) => g.features.map((f) => f.id));
  const allOpen = shownIds.length > 0 && shownIds.every((id) => open[id]);
  // While searching, show every match opened up.
  const isOpen = (id: string) => !!query.trim() || !!open[id];

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <H2>Feature guide</H2>
        <Muted>
          All {total} features in the app: where to find each one, how it works, and how to check it yourself. Tap a feature to open it.
        </Muted>
        <Row>
          <Input value={query} onChangeText={setQuery} placeholder="🔍  Search features" style={{ flex: 1, minWidth: 180 }} />
          {!query.trim() && (
            <Chip
              label={allOpen ? 'Close all' : 'Open all'}
              onPress={() => setOpen(allOpen ? {} : Object.fromEntries(shownIds.map((id) => [id, true])))}
            />
          )}
        </Row>
        {groups.length === 0 && <Muted>Nothing matches “{query.trim()}”.</Muted>}
      </Card>

      {groups.map((g) => (
        <Card key={g.id}>
          <H2>{g.title}</H2>
          <Muted>{g.blurb}</Muted>
          {g.features.map((f) => (
            <FeatureRow key={f.id} feature={f} open={isOpen(f.id)} onToggle={() => setOpen({ ...open, [f.id]: !open[f.id] })} />
          ))}
        </Card>
      ))}
    </View>
  );
}

function FeatureRow({ feature: f, open, onToggle }: { feature: Feature; open: boolean; onToggle: () => void }) {
  const C = useColors();
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8, gap: 6 }}>
      <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ fontSize: 15, fontWeight: '600', color: C.text, flexShrink: 1 }}>{f.name}</Text>
          <Text style={{ color: C.primary, fontSize: 16 }}>{open ? '−' : '+'}</Text>
        </Row>
      </Pressable>
      {open && (
        <View style={{ gap: 6, paddingBottom: 4 }}>
          <Text style={{ fontSize: 13, color: C.muted }}>Where: {f.where}</Text>
          <Section title="How it works" lines={f.how} />
          <Section title="Check it yourself" lines={f.check} numbered />
          {f.needs && (
            <Text style={{ fontSize: 13, color: C.warn }}>
              <Text style={{ fontWeight: '700' }}>Needs: </Text>
              {f.needs}
            </Text>
          )}
          {f.href && (
            <Pressable onPress={() => router.push(f.href!)} accessibilityRole="link">
              <Text style={{ color: C.primary, fontWeight: '600' }}>Go there ›</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function Section({ title, lines, numbered }: { title: string; lines: string[]; numbered?: boolean }) {
  const C = useColors();
  return (
    <View style={{ gap: 3 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: C.text }}>{title}</Text>
      {lines.map((line, i) => (
        <Text key={i} style={{ fontSize: 14, color: C.text }}>
          {numbered ? `${i + 1}. ` : '• '}
          {line}
        </Text>
      ))}
    </View>
  );
}
