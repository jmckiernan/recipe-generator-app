// Re-reads of unchanged data keep their objects, so screens don't redo their work.

import { keepUnchanged, sameData } from '../src/lib/keepUnchanged';

describe('keepUnchanged', () => {
  const first = { items: [{ id: 'a' }], counts: new Map([['a', 1]]), note: 'x' };

  it('keeps the previous read when nothing changed', () => {
    const again = { items: [{ id: 'a' }], counts: new Map([['a', 1]]), note: 'x' };
    expect(keepUnchanged(first, again)).toBe(first);
  });

  it('keeps unchanged parts and takes changed ones', () => {
    const next = { items: [{ id: 'a' }, { id: 'b' }], counts: new Map([['a', 1]]), note: 'x' };
    const kept = keepUnchanged(first, next);
    expect(kept).not.toBe(first);
    expect(kept.items).toBe(next.items);
    expect(kept.counts).toBe(first.counts);
    expect(kept.note).toBe('x');
  });

  it('compares maps by what is in them', () => {
    expect(sameData(new Map([['a', 1]]), new Map([['a', 2]]))).toBe(false);
    expect(sameData(new Map([['a', 1]]), new Map([['a', 1]]))).toBe(true);
  });

  it('takes the first read as is', () => {
    expect(keepUnchanged(null, first)).toBe(first);
  });
});
