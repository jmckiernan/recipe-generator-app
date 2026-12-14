// Caches for pure functions the matcher calls many thousands of times per screen.
// Tonight, the week plan, collections and the shopping list compare every ingredient of
// every recipe in the bank with your food, and the same few thousand names ("onion",
// "garlic", a recipe's step text) come up over and over. Working each one out once
// made those screens many times faster on a big bank.

/** Past this many entries a cache starts over, so memory stays bounded. */
const MAX_ENTRIES = 20_000;

/**
 * Remembers `fn(key)` for each key. Only for pure functions of a string: the same key
 * must always give the same answer. Answers are shared, so callers must not change them.
 */
export function memoByString<T>(fn: (key: string) => T, maxEntries = MAX_ENTRIES): (key: string) => T {
  const cache = new Map<string, T>();
  return (key: string): T => {
    const hit = cache.get(key);
    if (hit !== undefined || cache.has(key)) return hit as T;
    const value = fn(key);
    if (cache.size >= maxEntries) cache.clear();
    cache.set(key, value);
    return value;
  };
}
