// Keeps the weekly "plan next week" reminder (feature 9) up to date, and works out
// the summary for the web card on Tonight.

import { useEffect, useMemo, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import * as repo from '../db/repo';
import { planReminderOf, planSummary, reminderText, type PlanSummary } from '../domain/planReminder';
import { reschedulePlanReminder, useNotificationTaps } from '../notifications';
import { useT } from '../i18n/LanguageProvider';

/** The saved week plan, re-read whenever it's saved. */
export function useSavedPlan(): repo.WeekPlanState | null | undefined {
  const db = useSQLiteContext();
  const [saved, setSaved] = useState<repo.WeekPlanState | null | undefined>(undefined);
  useEffect(() => {
    const load = () => repo.getWeekPlan(db).then(setSaved, () => setSaved(null));
    load();
    repo.weekPlanListeners.add(load);
    return () => {
      repo.weekPlanListeners.delete(load);
    };
  }, [db]);
  return saved;
}

/** Phones: reschedule the reminder when the app opens, comes back, or the food, plan or settings change. */
function usePlanReminderSync(): void {
  const { ready, items, profile, planningProfile, tasteRatings, allRecipes, bankVersions } = useAppData();
  const saved = useSavedPlan();
  const settings = planReminderOf(profile);
  const [wake, setWake] = useState(0);
  // Reminder text is in the app language: reschedule when it changes.
  const { lang } = useT();

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setWake((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  const { on, weekday, hour, minute } = settings;
  useEffect(() => {
    if (Platform.OS === 'web' || !ready || saved === undefined) return;
    // Wait for a burst of changes to settle; planning a week takes a moment.
    const t = setTimeout(() => {
      reschedulePlanReminder({ on, weekday, hour, minute }, (at) =>
        reminderText(planSummary(allRecipes, items, planningProfile, tasteRatings, at, { saved, versions: bankVersions })),
      ).catch(() => {});
    }, 1500);
    return () => clearTimeout(t);
  }, [ready, saved, on, weekday, hour, minute, allRecipes, items, planningProfile, tasteRatings, bankVersions, wake, lang]);
}

/** Mounted once inside the app's data provider (src/app/_layout.tsx). */
export function ReminderSync(): null {
  useNotificationTaps();
  usePlanReminderSync();
  return null;
}

/** The summary for a week starting today, or null until it's needed (`enabled`). */
export function usePlanSummary(enabled: boolean): PlanSummary | null {
  const { ready, items, planningProfile, tasteRatings, allRecipes, bankVersions } = useAppData();
  const saved = useSavedPlan();
  return useMemo(() => {
    if (!enabled || !ready || saved === undefined) return null;
    return planSummary(allRecipes, items, planningProfile, tasteRatings, new Date(), { saved, versions: bankVersions });
  }, [enabled, ready, saved, allRecipes, items, planningProfile, tasteRatings, bankVersions]);
}
