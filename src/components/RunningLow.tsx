// "Running low soon" on the shopping list (feature 18): foods the household
// usually buys on a rhythm and is about due for, with one-tap Add, Dismiss and
// Never. Optionally adds them to the list by itself (off by default).
// Works offline from this device's history; see src/db/restock.ts.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { getRestockPrefs, loadHistory, saveRestockPrefs } from '../db/restock';
import {
  allowAgain,
  autoAddPlan,
  confidenceLabel,
  DEFAULT_RESTOCK_PREFS,
  dismiss,
  markAutoAdded,
  neverSuggest,
  restockSuggestions,
  type FoodHistory,
  type RestockPrefs,
  type RestockSuggestion,
} from '../domain/restock';
import { useColors, Card, Chip, H2, Muted, Row } from './ui';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `onShown` gets the names of the foods on show, so other suggestion lists can leave them out. */
export function RunningLow({ onShown }: { onShown?: (names: string[]) => void } = {}) {
  const C = useColors();
  const db = useSQLiteContext();
  const { items, shopping, planningProfile, refresh, ready } = useAppData();
  const [history, setHistory] = useState<FoodHistory[] | null>(null);
  const [prefs, setPrefs] = useState<RestockPrefs>(DEFAULT_RESTOCK_PREFS);
  const [showHidden, setShowHidden] = useState(false);
  const autoAdding = useRef(false);

  // Re-read the history whenever My Food or the list changes (a purchase, a use).
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    Promise.all([loadHistory(db), getRestockPrefs(db)])
      .then(([h, p]) => {
        if (cancelled) return;
        setHistory(h);
        setPrefs(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [db, ready, items, shopping]);

  const suggestions = useMemo(
    () =>
      history
        ? restockSuggestions({ history, inventory: items, list: shopping, profile: planningProfile, prefs })
        : [],
    [history, items, shopping, planningProfile, prefs],
  );

  // Tell the screen which foods are on show (only when the set changes).
  const shownKey = suggestions.map((s) => s.name).join('|');
  useEffect(() => {
    onShown?.(shownKey ? shownKey.split('|') : []);
  }, [shownKey, onShown]);

  const save = useCallback(
    async (next: RestockPrefs) => {
      setPrefs(next);
      await saveRestockPrefs(db, next);
    },
    [db],
  );

  const addToList = useCallback(
    (list: RestockSuggestion[]) =>
      repo.addToShopping(
        db,
        list.map((s) => ({ name: s.name, reason: `Running low: usually every ${s.intervalDays} day${s.intervalDays === 1 ? '' : 's'}` })),
      ),
    [db],
  );

  // Auto-add (only if turned on): each food once per purchase cycle.
  useEffect(() => {
    const due = autoAddPlan(suggestions, prefs);
    if (!due.length || autoAdding.current) return;
    autoAdding.current = true;
    (async () => {
      try {
        await save(markAutoAdded(prefs, due));
        await addToList(due);
        await refresh();
      } finally {
        autoAdding.current = false;
      }
    })().catch(() => {});
  }, [suggestions, prefs, save, addToList, refresh]);

  const hidden = prefs.never;
  if (!history || (!suggestions.length && !hidden.length && !prefs.autoAdd)) return null;

  return (
    <Card>
      <H2>Running low soon</H2>
      {suggestions.length === 0 ? (
        <Muted>Nothing due right now. Foods you buy regularly show here a day or two before you usually run out.</Muted>
      ) : (
        suggestions.map((s) => (
          <View key={s.key} style={{ gap: 6, paddingVertical: 4 }} accessibilityLabel={`${s.name}: ${s.reason}`}>
            <View>
              <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }}>
                {capital(s.name)}
                {s.staple ? <Text style={{ fontSize: 12, fontWeight: '500', color: C.muted }}> · staple</Text> : null}
              </Text>
              <Text style={{ fontSize: 13, color: C.muted }}>{s.reason}</Text>
              <Text style={{ fontSize: 12, color: s.confidence === 'low' ? C.warn : C.muted }}>
                {confidenceLabel(s.confidence)} · from {s.points} {s.basis === 'bought' ? 'purchases' : 'times used up'}
              </Text>
            </View>
            <Row>
              <Chip
                label="+ Add"
                onPress={async () => {
                  await addToList([s]);
                  await refresh();
                }}
              />
              <Chip label="Dismiss" onPress={() => save(dismiss(prefs, s))} />
              <Chip label="Never for this item" onPress={() => save(neverSuggest(prefs, s.key))} />
            </Row>
          </View>
        ))
      )}

      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', marginTop: 4 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, color: C.text, fontWeight: '600' }}>Add these to the list automatically</Text>
          <Text style={{ fontSize: 12, color: C.muted }}>Each food once, when it&apos;s due. Remove it and it stays off until the next purchase.</Text>
        </View>
        <Switch
          value={prefs.autoAdd}
          onValueChange={(v) => save({ ...prefs, autoAdd: v })}
          accessibilityLabel="Add running-low foods to the list automatically"
          trackColor={{ true: C.primary, false: C.border }}
          thumbColor={C.thumb}
        />
      </Row>

      {hidden.length > 0 && (
        <View style={{ gap: 6 }}>
          <Pressable accessibilityRole="button" onPress={() => setShowHidden((v) => !v)}>
            <Text style={{ fontSize: 13, color: C.primary }}>
              {showHidden ? 'Hide' : 'Show'} never-suggest list ({hidden.length})
            </Text>
          </Pressable>
          {showHidden && (
            <Row>
              {hidden.map((k) => (
                <Chip key={k} label={`${k} · allow again`} onPress={() => save(allowAgain(prefs, k))} />
              ))}
            </Row>
          )}
        </View>
      )}
    </Card>
  );
}
