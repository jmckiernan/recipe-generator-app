// "N left today" for the daily AI limit (supabase/migrations/0004_usage_limits.sql).

export interface QuotaInfo {
  used: number;
  limit: number;
}

/** Plain words for what's left, or undefined when the server isn't counting (limit 0). */
export function aiRequestsLeft(q: QuotaInfo | undefined): string | undefined {
  if (!q || q.limit <= 0) return undefined;
  const left = Math.max(0, q.limit - q.used);
  if (left === 0) return 'No AI requests left today; they reset at midnight UTC.';
  return `${left} of ${q.limit} AI requests left today.`;
}
