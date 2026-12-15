// How long a bake keeps, as the copy says it: on the recipe page's leftovers card and
// on meal prep's make-ahead treat.

import { keepTime, type Keeping } from '../domain/bakeKeeping';
import { t } from '../i18n';

/** "5 days", or "3 months" from 30 days up. */
export function keepTimeText(days: number): string {
  const k = keepTime(days);
  return k.unit === 'months' ? t('plan.keep.months', { count: k.count }) : t('plan.keep.days', { count: k.count });
}

/** "These keep 5 days on the counter in a sealed container, or 3 months in the freezer." */
export function keepLine(k: Keeping): string {
  const time = keepTimeText(k.days);
  const where = t(`plan.keep.where.${k.where}` as const);
  if (k.where === 'freezer') return t('plan.keep.keeps', { time, where });
  if (k.freezerDays > 0) return t('plan.keep.keepsFrozen', { time, where, frozen: keepTimeText(k.freezerDays) });
  return t('plan.keep.noFreeze', { time, where });
}
