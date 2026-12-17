// "Running low soon" on the shopping list (feature 18): foods the household
// usually buys on a rhythm and is about due for, with one-tap Add, Dismiss and
// Never. Optionally adds them to the list by itself (off by default).
// Works offline from this device's history; see src/db/restock.ts.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { useSQLiteContext } from '../db/context';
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
import { useT } from '../i18n/LanguageProvider';

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `onShown` gets the names of the foods on show, so other suggestion lists can leave them out. */
export function RunningLow({ onShown }: { onShown?: (names: string[]) => void } = {}) {
  const { t } = useT();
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
        list.map((s) => ({ name: s.name, reason: t('food.restock.listReason', { count: s.intervalDays }) })),
      ),
    [db, t],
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
      <H2>{t('food.restock.title')}</H2>
      {suggestions.length === 0 ? (
        <Muted>{t('food.restock.nothingDue')}</Muted>
      ) : (
        suggestions.map((s) => (
          <View key={s.key} style={{ gap: 6, paddingVertical: 4 }} accessibilityLabel={`${s.name}: ${s.reason}`}>
            <View>
              <Text style={{ fontSize: 15, fontWeight: '600', color: C.text }}>
                {capital(s.name)}
                {s.staple ? <Text style={{ fontSize: 12, fontWeight: '500', color: C.muted }}> · {t('food.restock.staple')}</Text> : null}
              </Text>
              <Text style={{ fontSize: 13, color: C.muted }}>{s.reason}</Text>
              <Text style={{ fontSize: 12, color: s.confidence === 'low' ? C.warn : C.muted }}>
                {t(s.basis === 'bought' ? 'food.restock.fromPurchases' : 'food.restock.fromUsedUp', { confidence: confidenceLabel(s.confidence), count: s.points })}
              </Text>
            </View>
            <Row>
              <Chip
                label={t('food.list.plusAdd')}
                onPress={async () => {
                  await addToList([s]);
                  await refresh();
                }}
              />
              <Chip label={t('food.restock.dismiss')} onPress={() => save(dismiss(prefs, s))} />
              <Chip label={t('food.restock.never')} onPress={() => save(neverSuggest(prefs, s.key))} />
            </Row>
          </View>
        ))
      )}

      <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap', marginTop: 4 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 14, color: C.text, fontWeight: '600' }}>{t('food.restock.autoTitle')}</Text>
          <Text style={{ fontSize: 12, color: C.muted }}>{t('food.restock.autoBody')}</Text>
        </View>
        <Switch
          value={prefs.autoAdd}
          onValueChange={(v) => save({ ...prefs, autoAdd: v })}
          accessibilityLabel={t('food.restock.autoLabel')}
          trackColor={{ true: C.primary, false: C.border }}
          thumbColor={C.thumb}
          // react-native-web colors the "on" knob separately (its default is teal).
          {...({ activeThumbColor: C.thumb } as object)}
        />
      </Row>

      {hidden.length > 0 && (
        <View style={{ gap: 6 }}>
          <Pressable accessibilityRole="button" onPress={() => setShowHidden((v) => !v)}>
            <Text style={{ fontSize: 13, color: C.primary }}>
              {t(showHidden ? 'food.restock.hideHidden' : 'food.restock.showHidden', { count: hidden.length })}
            </Text>
          </Pressable>
          {showHidden && (
            <Row>
              {hidden.map((k) => (
                <Chip key={k} label={t('food.restock.allowAgain', { name: k })} onPress={() => save(allowAgain(prefs, k))} />
              ))}
            </Row>
          )}
        </View>
      )}
    </Card>
  );
}
