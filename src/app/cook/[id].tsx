// Cook mode: full screen, one step at a time, in big text. First an ingredient
// checklist (scaled to your batch, with any swaps you picked), then each step
// with tap-to-start timers for the times it mentions. The screen stays awake.
// The last step's "I made this" goes back to the recipe page's I-made-this flow.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, type GestureResponderEvent } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAppData } from '../../state';
import { amountFor } from '../../data/amounts';
import { findItemFor } from '../../domain/inventory';
import { isStaple } from '../../domain/matcher';
import { makeVariant, parseVariantId } from '../../domain/variants';
import { defaultStyle } from '../../domain/nutrition';
import { cookChecklist, cookSteps } from '../../domain/cookMode';
import { formatClock, parseStepTimes } from '../../domain/cookTimes';
import { decodeSwaps } from '../../domain/swaps';
import { servingsFactor, unitSystemFor } from '../../domain/units';
import type { Style } from '../../domain/types';
import { useColors } from '../../components/useTheme';
import { Button } from '../../components/ui';
import { useWide } from '../../components/layout';
import { requestMade, timerAlert } from '../../lib/cookSession';

interface Timer {
  key: string;
  label: string;
  /** Which step it came from, for the bar. */
  step: number;
  endsAt: number;
  done: boolean;
}

const STYLES: Style[] = ['lighter', 'classic', 'hearty'];

/** Wall-clock time, read only in effects and event handlers. */
const clock = () => Date.now();

export default function CookScreen() {
  const C = useColors();
  const params = useLocalSearchParams<{ id: string; style?: string; batch?: string; servings?: string; swaps?: string }>();
  const id = params.id;
  // Keep the screen on while cooking. Browsers without a wake lock just skip it.
  useKeepAwake('fridgechef-cook-mode', { suppressDeactivateWarnings: true });
  const data = useAppData();
  const wide = useWide();
  const parsed = parseVariantId(id);
  const base = data.findRecipe(parsed.baseId);
  const style: Style = STYLES.includes(params.style as Style)
    ? (params.style as Style)
    : parsed.style !== 'classic'
      ? parsed.style
      : defaultStyle(data.profile.goal);
  // The recipe page sends the servings you picked; older links send a whole batch.
  const wanted = Math.round(Number(params.servings));
  const batches = wanted >= 1 ? servingsFactor(Math.min(48, wanted), base?.servings) : Math.min(12, Math.max(1, Number(params.batch) || 1));
  const units = unitSystemFor(data.profile.units);

  const recipe = useMemo(() => {
    if (!base) return undefined;
    const have = (n: string) => isStaple(n, data.profile.staples) || !!findItemFor(data.items, n);
    return makeVariant(base, style, data.planningProfile.allergies, have).recipe;
  }, [base, style, data.planningProfile.allergies, data.profile.staples, data.items]);

  const chosen = useMemo(
    () =>
      recipe ? decodeSwaps(params.swaps, recipe, { allergies: data.planningProfile.allergies, dislikes: data.profile.dislikes }) : {},
    [recipe, params.swaps, data.planningProfile.allergies, data.profile.dislikes],
  );
  const steps = useMemo(() => (recipe ? cookSteps(recipe, batches, units) : []), [recipe, batches, units]);
  const checklist = useMemo(() => {
    if (!recipe || !base) return [];
    return cookChecklist(recipe, batches, chosen, (name) => amountFor(base.id, name, recipe.servings ?? 2), units);
  }, [recipe, base, batches, chosen, units]);

  // 0 = ingredient checklist, 1..n = steps.
  const [page, setPage] = useState(0);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [timers, setTimers] = useState<Timer[]>([]);
  const [now, setNow] = useState(clock);
  const [banner, setBanner] = useState<string>();
  const last = steps.length;

  // Tick once a second while any timer runs; alert when one finishes.
  const timersRef = useRef(timers);
  useEffect(() => {
    timersRef.current = timers;
  }, [timers]);
  const running = timers.some((t) => !t.done);
  useEffect(() => {
    if (!running) return;
    const iv = setInterval(() => {
      const t = clock();
      setNow(t);
      const finished = timersRef.current.filter((x) => !x.done && x.endsAt <= t);
      if (!finished.length) return;
      const keys = new Set(finished.map((x) => x.key));
      setTimers((list) => list.map((x) => (keys.has(x.key) ? { ...x, done: true } : x)));
      timerAlert();
      setBanner(`⏰ ${finished.map((x) => `Step ${x.step}: ${x.label}`).join(', ')} timer${finished.length > 1 ? 's' : ''} done`);
    }, 1000);
    return () => clearInterval(iv);
  }, [running]);

  const go = (next: number) => setPage(Math.min(last, Math.max(0, next)));

  // Swipe left / right between steps on phones.
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: GestureResponderEvent) => {
    touchStart.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
  };
  const onTouchEnd = (e: GestureResponderEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const dx = e.nativeEvent.pageX - start.x;
    const dy = e.nativeEvent.pageY - start.y;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 2) return;
    go(dx < 0 ? page + 1 : page - 1);
  };

  function exit() {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/recipe/[id]', params: { id } });
  }

  function madeIt() {
    requestMade(id);
    if (router.canGoBack()) router.back();
    else
      router.replace({
        pathname: '/recipe/[id]',
        params: { id, ...(wanted >= 1 ? { servings: String(wanted) } : { batch: String(batches) }), swaps: params.swaps ?? '' },
      });
  }

  function startTimer(key: string, label: string, seconds: number, step: number) {
    const t = clock();
    setNow(t);
    setTimers((list) => [...list.filter((x) => x.key !== key), { key, label, step, endsAt: t + seconds * 1000, done: false }]);
  }

  const cancelTimer = (key: string) => setTimers((list) => list.filter((t) => t.key !== key));

  if (!base || !recipe) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, padding: 16, gap: 12 }}>
        <Stack.Screen options={{ headerShown: false, title: 'Cook mode' }} />
        <Text style={{ color: C.muted, fontSize: 16 }}>Recipe not found.</Text>
        <Button label="Back" kind="secondary" onPress={exit} />
      </SafeAreaView>
    );
  }

  const big = wide ? 30 : 24;
  const step = page > 0 ? steps[page - 1] : undefined;
  const stepTimes = step ? parseStepTimes(step.text) : [];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }} edges={['top', 'bottom', 'left', 'right']}>
      <Stack.Screen options={{ headerShown: false, title: `Cook: ${base.title}` }} />
      <View style={{ flex: 1, width: '100%', maxWidth: 820, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, gap: 12 }}>
        {/* Top bar */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Pressable onPress={exit} accessibilityRole="button" accessibilityLabel="Leave cook mode" hitSlop={10}>
            <Text style={{ color: C.primary, fontWeight: '700', fontSize: 16 }}>✕ Exit</Text>
          </Pressable>
          <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontWeight: '700', fontSize: 16, textAlign: 'center' }}>
            {base.title}
          </Text>
          <Text style={{ color: C.muted, fontSize: 14, fontWeight: '600' }} accessibilityLiveRegion="polite">
            {page === 0 ? 'Ingredients' : `Step ${page} of ${last}`}
          </Text>
        </View>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: C.border, overflow: 'hidden' }}>
          <View style={{ height: 6, width: `${(page / Math.max(1, last)) * 100}%`, backgroundColor: C.primary }} />
        </View>

        {banner && (
          <Pressable
            onPress={() => setBanner(undefined)}
            accessibilityRole="alert"
            style={{ backgroundColor: C.warnSoft, borderColor: C.warn, borderWidth: 1, borderRadius: 10, padding: 12, flexDirection: 'row', gap: 8 }}
          >
            <Text style={{ flex: 1, color: C.text, fontWeight: '700', fontSize: 16 }}>{banner}</Text>
            <Text style={{ color: C.warn, fontWeight: '700' }}>Dismiss</Text>
          </Pressable>
        )}

        {timers.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} accessibilityLabel="Running timers">
            {timers.map((t) => (
              <View
                key={t.key}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingVertical: 6,
                  paddingHorizontal: 12,
                  borderRadius: 999,
                  backgroundColor: t.done ? C.warnSoft : C.primarySoft,
                }}
              >
                <Text style={{ color: C.text, fontWeight: '600' }}>
                  ⏱ Step {t.step} ({t.label}) · {t.done ? 'Done!' : formatClock((t.endsAt - now) / 1000)}
                </Text>
                <Pressable onPress={() => cancelTimer(t.key)} accessibilityLabel={`Stop the step ${t.step} timer`} hitSlop={8}>
                  <Text style={{ color: C.muted, fontWeight: '700' }}>✕</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ gap: 16, paddingVertical: 8 }}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          {page === 0 ? (
            <>
              <Text style={{ fontSize: big, fontWeight: '700', color: C.text }}>Get everything out</Text>
              {batches !== 1 && (
                <Text style={{ color: C.muted, fontSize: 16 }}>
                  {Number.isInteger(batches)
                    ? `Amounts are for your ${batches}x batch.`
                    : `Amounts are for ${Math.round(batches * (recipe.servings ?? 2))} servings, rounded to easy measures.`}
                </Text>
              )}
              {checklist.length === 0 && <Text style={{ color: C.muted, fontSize: 18 }}>No ingredients listed.</Text>}
              {checklist.map((it) => {
                const on = ticked.has(it.key);
                return (
                  <Pressable
                    key={it.key}
                    onPress={() =>
                      setTicked((prev) => {
                        const next = new Set(prev);
                        if (next.has(it.key)) next.delete(it.key);
                        else next.add(it.key);
                        return next;
                      })
                    }
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 4 }}
                  >
                    <Text style={{ fontSize: big - 2, color: on ? C.primary : C.muted, width: 32 }}>{on ? '☑' : '☐'}</Text>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: big - 4,
                          color: on ? C.muted : C.text,
                          textDecorationLine: on ? 'line-through' : 'none',
                        }}
                      >
                        {it.swap ? <Text style={{ textDecorationLine: 'line-through', color: C.muted }}>{it.label}</Text> : it.label}
                        {it.optional ? <Text style={{ color: C.muted, fontSize: 16 }}> optional</Text> : null}
                      </Text>
                      {it.swap && (
                        <Text style={{ fontSize: 17, color: C.primary, marginTop: 2 }}>
                          ↻ Using {it.swap.foods}: {it.swap.ratio}. {it.swap.note}
                        </Text>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </>
          ) : step ? (
            <>
              {step.title && <Text style={{ fontSize: big, fontWeight: '700', color: C.text }}>{step.title}</Text>}
              {recipe.kind === 'assembly' || recipe.steps.length === 0 ? (
                <View style={{ gap: 4 }}>
                  {checklist.map((it) => (
                    <Text key={it.key} style={{ fontSize: 18, color: C.text }}>
                      • {it.swap ? `${it.swap.foods} (instead of ${it.key})` : it.label}
                    </Text>
                  ))}
                </View>
              ) : null}
              <Text style={{ fontSize: big, lineHeight: big * 1.4, color: C.text }}>{step.text}</Text>
              {stepTimes.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  {stepTimes.map((st, i) => {
                    const key = `${page}-${i}`;
                    const t = timers.find((x) => x.key === key);
                    return (
                      <Pressable
                        key={key}
                        onPress={() => (t && !t.done ? cancelTimer(key) : startTimer(key, st.label, st.seconds, page))}
                        accessibilityRole="button"
                        accessibilityLabel={t && !t.done ? `Stop the ${st.label} timer` : `Start a ${st.label} timer`}
                        style={{
                          paddingVertical: 12,
                          paddingHorizontal: 18,
                          borderRadius: 12,
                          borderWidth: 2,
                          borderColor: C.primary,
                          backgroundColor: t && !t.done ? C.primary : C.card,
                        }}
                      >
                        <Text style={{ fontSize: 18, fontWeight: '700', color: t && !t.done ? C.onPrimary : C.primary }}>
                          {t && !t.done ? `⏱ ${formatClock((t.endsAt - now) / 1000)} · Stop` : `⏱ Start ${st.label} timer`}
                        </Text>
                        {st.label.includes('–') ? (
                          <Text style={{ fontSize: 13, color: t && !t.done ? C.onPrimary : C.muted }}>Counts the shorter time; check then.</Text>
                        ) : null}
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </>
          ) : null}
        </ScrollView>

        {/* Bottom controls */}
        <View style={{ flexDirection: 'row', gap: 12, paddingBottom: 12 }}>
          <View style={{ flex: 1 }}>
            <BigButton label="‹ Back" secondary onPress={() => (page === 0 ? exit() : go(page - 1))} />
          </View>
          <View style={{ flex: 2 }}>
            {page < last ? (
              <BigButton label={page === 0 ? 'Start cooking ›' : 'Next step ›'} onPress={() => go(page + 1)} />
            ) : (
              <BigButton label="I made this" onPress={madeIt} />
            )}
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

/** Cook mode's Back / Next: full width and easy to hit with messy hands, on every screen size. */
function BigButton({ label, onPress, secondary }: { label: string; onPress: () => void; secondary?: boolean }) {
  const C = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        paddingVertical: 16,
        borderRadius: 12,
        alignItems: 'center',
        backgroundColor: secondary ? C.primarySoft : C.primary,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <Text style={{ fontSize: 18, fontWeight: '700', color: secondary ? C.primary : C.onPrimary }}>{label}</Text>
    </Pressable>
  );
}
