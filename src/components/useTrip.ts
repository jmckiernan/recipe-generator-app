// The trip you saved in Trip mode (src/app/trip.tsx), re-read whenever it's saved or cleared.

import { useEffect, useState } from 'react';
import { useSQLiteContext } from '../db/context';
import * as repo from '../db/repo';
import type { Trip } from '../domain/trip';
import { weekdayShort } from '../domain/planReminder';
import { t } from '../i18n';

/** undefined while loading, null with no trip saved. */
export function useSavedTrip(): Trip | null | undefined {
  const db = useSQLiteContext();
  const [saved, setSaved] = useState<Trip | null | undefined>(undefined);
  useEffect(() => {
    const load = () => repo.getTrip(db).then(setSaved, () => setSaved(null));
    load();
    repo.tripListeners.add(load);
    return () => {
      repo.tripListeners.delete(load);
    };
  }, [db]);
  return saved;
}

/** "Fri 12/19", for a YYYY-MM-DD date. */
export function tripDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return t('plan.week.dayDate', { day: weekdayShort(d.getDay()), month: d.getMonth() + 1, date: d.getDate() });
}
