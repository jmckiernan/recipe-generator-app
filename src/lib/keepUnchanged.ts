// Keeps object identity across re-reads of the same data. Screens work out
// suggestions in useMemo keyed by the objects they read; a fresh copy of unchanged
// data would make every one of them start over after any save.

/** Data as text, for comparing (maps as their entries). */
function asText(v: unknown): string {
  return JSON.stringify(v, (_key, x: unknown) => (x instanceof Map ? [...x] : x instanceof Set ? [...x] : x));
}

/** True when the two hold the same data. */
export function sameData(a: unknown, b: unknown): boolean {
  return a === b || asText(a) === asText(b);
}

/**
 * The fresh read, keeping the previous object for every field whose data didn't change,
 * or the previous read itself when nothing did (React then skips the re-render).
 */
export function keepUnchanged<T extends object>(prev: T | null, next: T): T {
  if (!prev) return next;
  const out = { ...next };
  let changed = false;
  for (const key of Object.keys(next) as (keyof T)[]) {
    if (sameData(prev[key], next[key])) out[key] = prev[key];
    else changed = true;
  }
  return changed || Object.keys(prev).length !== Object.keys(next).length ? out : prev;
}
