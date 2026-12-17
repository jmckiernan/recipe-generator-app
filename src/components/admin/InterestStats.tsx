// Admin → Stats → What people look for: recipe searches that found nothing, restaurants
// people asked for copycat ideas of, and the sites of recipe and video links they pasted,
// to decide which recipes to add. Anonymous counts (supabase/migrations/0025_search_interest.sql):
// a term shows only once 3 or more different people asked for it, and never who asked.

import { Text, View } from 'react-native';
import type { AdminStats, InterestTerm } from '../../sync/adminStats';
import { INTEREST_KINDS, type InterestKind } from '../../domain/interest';
import { Card, H2, Muted, useColors } from '../ui';

const HEADINGS: Record<InterestKind, string> = {
  search: 'Searches that found nothing',
  restaurant: 'Restaurants asked about for copycat ideas',
  import_site: 'Sites of pasted recipe links',
  video_site: 'Sites of pasted video links',
};

/** How many of each kind to show. */
const SHOWN = 10;

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const times = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`;

export function InterestStatsCard({ stats }: { stats: AdminStats }) {
  const C = useColors();
  const interest = stats.interest;
  if (!interest) return null; // a server older than this app
  const value = interest.value;
  const any = !!value && INTEREST_KINDS.some((k) => value[k]?.length);

  return (
    <Card>
      <H2>What people look for</H2>
      {!value && <Muted>{interest.note}</Muted>}
      {value && !any && <Muted>Nothing yet: a search, restaurant or site shows here once 3 or more people have asked for it.</Muted>}
      {value &&
        any &&
        INTEREST_KINDS.map((kind) => {
          const terms: InterestTerm[] = value[kind] ?? [];
          if (!terms.length) return null;
          return (
            <View key={kind} style={{ gap: 2 }} testID={`interest-${kind}`}>
              <Text style={{ color: C.text, fontWeight: '700', marginTop: 4 }}>{HEADINGS[kind]}</Text>
              {terms.slice(0, SHOWN).map((t) => (
                <View
                  key={t.term}
                  style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, paddingVertical: 4, borderBottomWidth: 1, borderColor: C.border }}
                  accessible
                  accessibilityLabel={`${t.term}: ${people(t.people)}, ${times(t.asks)}`}
                >
                  <Text style={{ color: C.text, flexShrink: 1 }}>{t.term}</Text>
                  <Text style={{ color: C.text, fontWeight: '600' }}>
                    {people(t.people)} · {times(t.asks)}
                  </Text>
                </View>
              ))}
            </View>
          );
        })}
      <Muted>
        Last {stats.windowDays} days. Anonymous: never linked to an account, and a term shows only once 3 or more different people asked for
        it. Searches and restaurant names are cleaned on the phone (no numbers, emails or links), and links are counted by site only.
      </Muted>
    </Card>
  );
}
