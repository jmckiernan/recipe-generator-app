// "N left today" for the daily AI limit (supabase/migrations/0004_usage_limits.sql).

import { t } from '../i18n';

export interface QuotaInfo {
  used: number;
  limit: number;
}

/** Plain words for what's left, or undefined when the server isn't counting (limit 0). */
export function aiRequestsLeft(q: QuotaInfo | undefined): string | undefined {
  if (!q || q.limit <= 0) return undefined;
  const left = Math.max(0, q.limit - q.used);
  if (left === 0) return t('account.quota.none');
  return t('account.quota.left', { left, limit: q.limit });

}
