import { hasTerm, kitchenFoods, toggleTerm } from '../src/domain/searchTerms';
import type { InventoryItem } from '../src/domain/types';

describe('food chips in a search box', () => {
  it('sees a several-word food as picked', () => {
    const q = 'blackberry banana raw argentine red shrimp';
    expect(hasTerm(q, 'raw argentine red shrimp')).toBe(true);
    expect(hasTerm(q, 'banana')).toBe(true);
    expect(hasTerm(q, 'blueberry')).toBe(false);
  });

  it('takes a several-word food back out on the second tap', () => {
    const q = toggleTerm('blackberry banana', 'raw argentine red shrimp');
    expect(q).toBe('blackberry banana raw argentine red shrimp');
    expect(toggleTerm(q, 'raw argentine red shrimp')).toBe('blackberry banana');
    expect(toggleTerm(q, 'banana')).toBe('blackberry raw argentine red shrimp');
  });

  it('matches whole words only, ignoring case and extra spaces', () => {
    expect(hasTerm('bananas', 'banana')).toBe(false);
    expect(hasTerm('Banana  Bread', 'banana bread')).toBe(true);
    expect(hasTerm('red shrimp', 'raw argentine red shrimp')).toBe(false);
    expect(toggleTerm('  ', 'egg')).toBe('egg');
  });

  it('copes with foods that have regex characters', () => {
    expect(toggleTerm('', 'mac (and) cheese+')).toBe('mac (and) cheese+');
    expect(toggleTerm('mac (and) cheese+', 'mac (and) cheese+')).toBe('');
  });
});

describe('kitchenFoods', () => {
  const item = (name: string, location: InventoryItem['location']) => ({ name, location }) as InventoryItem;
  it('lists each food once, by place, leftovers without the prefix', () => {
    const groups = kitchenFoods([
      item('milk', 'fridge'),
      item('apple', 'fridge'),
      item('milk', 'freezer'),
      item('leftover chili', 'fridge'),
      item('rice', 'pantry'),
    ]);
    expect(groups).toEqual([
      { place: 'fridge', names: ['apple', 'chili', 'milk'] },
      { place: 'pantry', names: ['rice'] },
    ]);
  });
});
