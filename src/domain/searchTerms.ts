import type { InventoryItem, Location } from './types';

// Food names as search words: tap a food to add it to a search box, tap again to take it out.
// Foods can be several words ("raw argentine red shrimp"), so they are matched as whole
// phrases, not word by word.

const squash = (s: string) => s.trim().replace(/\s+/g, ' ');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phrase = (term: string) => new RegExp(`(^|\\s)${escape(squash(term)).replace(/ /g, '\\s+')}(?=\\s|$)`, 'i');

/** Is this food (as a whole phrase) in the search text? */
export function hasTerm(query: string, term: string): boolean {
  return !!squash(term) && phrase(term).test(query);
}

/** Add the food to the end of the search text, or take it out if it's there. */
export function toggleTerm(query: string, term: string): string {
  const t = squash(term);
  if (!t) return query;
  if (hasTerm(query, t)) return squash(query.replace(phrase(t), ' '));
  return squash(`${query} ${t}`);
}

const PLACES: Location[] = ['fridge', 'freezer', 'pantry'];

/** One name per food, grouped by where it's kept. Leftovers lose their "leftover" prefix. */
export function kitchenFoods(items: InventoryItem[]): { place: Location; names: string[] }[] {
  const seen = new Set<string>();
  return PLACES.map((place) => {
    const names = items
      .filter((i) => i.location === place)
      .map((i) => i.name.replace(/^leftover\s+/i, '').trim())
      .filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()))
      .sort((a, b) => a.localeCompare(b));
    return { place, names };
  }).filter((g) => g.names.length > 0);
}
