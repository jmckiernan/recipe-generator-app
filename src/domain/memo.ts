// Small caches for pure functions of strings (ingredient names and the like).
// The recipe bank repeats the same few thousand names, and normalizing one runs
// the Spanish lexicon and several regexes, so caching the answer is a big win.
// Bounded: past `limit` entries the cache starts over, so it can't grow forever.
// Only for pure functions: the same string must always give the same answer, so
// nothing cached here may read the app language (t()) or other changing state.

const LIMIT = 50_000;

/** Cache a pure string → value function. */
export function memoString<T>(fn: (s: string) => T, limit = LIMIT): (s: string) => T {
  const cache = new Map<string, T>();
  return (s: string) => {
    const hit = cache.get(s);
    if (hit !== undefined || cache.has(s)) return hit as T;
    const v = fn(s);
    if (cache.size >= limit) cache.clear();
    cache.set(s, v);
    return v;
  };
}

/** Cache a pure (string, string) → value function. */
export function memoPair<T>(fn: (a: string, b: string) => T, limit = LIMIT): (a: string, b: string) => T {
  const cache = new Map<string, Map<string, T>>();
  let size = 0;
  return (a: string, b: string) => {
    let inner = cache.get(a);
    if (inner) {
      const hit = inner.get(b);
      if (hit !== undefined || inner.has(b)) return hit as T;
    }
    const v = fn(a, b);
    if (size >= limit) {
      cache.clear();
      size = 0;
      inner = undefined;
    }
    if (!inner) cache.set(a, (inner = new Map()));
    inner.set(b, v);
    size++;
    return v;
  };
}
