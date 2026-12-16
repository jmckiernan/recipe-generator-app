// Tonight: "Trip Fri 12/19: 6 foods to use or freeze", while a saved trip is coming up
// or underway. Without one, Tonight's shortcuts carry the "Going away?" link instead.

import { useMemo } from 'react';
import { useAppData } from '../state';
import { atRiskCount, tripCurrent } from '../domain/trip';
import { LinkCard } from './layout';
import { tripDay, useSavedTrip } from './useTrip';
import { useT } from '../i18n/LanguageProvider';

export function TripCard() {
  const { t } = useT();
  const trip = useSavedTrip();
  const { items } = useAppData();
  const current = tripCurrent(trip) ? trip : null;
  const count = useMemo(() => (current ? atRiskCount(items, current) : 0), [current, items]);
  if (!current) return null;
  const date = tripDay(current.leave);
  return (
    <LinkCard
      href="/trip"
      title={count ? t('trip.upcoming', { date, count }) : t('trip.upcomingNone', { date })}
      body={t('trip.linkBody')}
    />
  );
}
