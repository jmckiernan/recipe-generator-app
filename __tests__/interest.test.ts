// "What people look for": terms are cleaned on the phone and dropped if they could say who
// someone is, links are counted by site only, each term goes once a session, the counter goes
// quiet before 0025 runs, and the dashboard only ever shows terms 3+ people asked for.

jest.mock('../src/sync/supabase', () => ({ getSupabase: () => null }));

import { cleanTerm, INTEREST_KINDS, interestTerm, siteOf } from '../src/domain/interest';
import { makeInterestCounter } from '../src/sync/searchInterest';
import { INTEREST_KINDS as SERVER_KINDS, INTEREST_MIN_PEOPLE, interestFromRows } from '../server/adminStats';

describe('cleaning a term', () => {
  it('lowercases, trims, collapses spaces and keeps 40 characters', () => {
    expect(cleanTerm('  Gluten   Free\tBrownies ')).toBe('gluten free brownies');
    expect(cleanTerm('Olive Garden')).toBe('olive garden');
    expect(cleanTerm('a'.repeat(50))).toBe('a'.repeat(40));
    // Cut at 40 without a trailing space.
    expect(cleanTerm(`${'a'.repeat(39)} bcd`)).toBe('a'.repeat(39));
  });

  it('keeps names with accents and name punctuation', () => {
    expect(cleanTerm('Crème Brûlée')).toBe('crème brûlée');
    expect(cleanTerm("P.F. Chang's")).toBe("p.f. chang's");
    expect(cleanTerm('Mac & Cheese')).toBe('mac & cheese');
    expect(cleanTerm('Chick-fil-A')).toBe('chick-fil-a');
    expect(cleanTerm('St. Louis ribs')).toBe('st. louis ribs');
    expect(cleanTerm('Tous les Jours')).toBe('tous les jours');
  });

  it('drops anything with a digit, an @, a link, an email or a phone number', () => {
    for (const bad of [
      'chili for 4',
      '7 layer dip',
      'jane@example.com',
      'jane at example dot com @home',
      '555-123-4567',
      '(555) 123 4567',
      '+1 555 123 4567',
      'https://allrecipes.com/recipe/1',
      'allrecipes.com',
      'www.allrecipes',
      'see bit.ly link',
      'recipe #2',
      'c:/recipes',
      'a/b',
      'x',
      '',
      '   ',
      '🍕🍕',
    ]) {
      expect([bad, cleanTerm(bad)]).toEqual([bad, null]);
    }
  });
});

describe('the site of a link', () => {
  it('is the domain, without www, a subdomain or anything after it', () => {
    expect(siteOf('https://www.allrecipes.com/recipe/12345/secret/?utm=1#x')).toBe('allrecipes.com');
    expect(siteOf('https://m.youtube.com/watch?v=abc')).toBe('youtube.com');
    expect(siteOf('https://youtu.be/abc')).toBe('youtu.be');
    expect(siteOf('https://jane-doe.blogspot.com/2024/01/pie.html')).toBe('blogspot.com');
    expect(siteOf('https://www.bbcgoodfood.co.uk/recipes/x')).toBe('bbcgoodfood.co.uk');
    expect(siteOf('http://Example.ORG.')).toBe('example.org');
  });

  it("is nothing for what isn't a web site, or breaks the term rules", () => {
    expect(siteOf('not a link')).toBeNull();
    expect(siteOf('mailto:jane@example.com')).toBeNull();
    expect(siteOf('http://192.168.1.10/recipe')).toBeNull();
    expect(siteOf('http://localhost:8080/')).toBeNull();
    // A digit in the site name is dropped like any other term with one.
    expect(siteOf('https://food52.com/recipes/1')).toBeNull();
  });

  it('is what imports and videos send; searches and restaurants are cleaned', () => {
    expect(interestTerm('import_site', 'https://www.seriouseats.com/x')).toBe('seriouseats.com');
    expect(interestTerm('video_site', 'https://www.tiktok.com/@jane/video/1')).toBe('tiktok.com');
    expect(interestTerm('search', 'Okapi Pie')).toBe('okapi pie');
    expect(interestTerm('restaurant', 'Olive Garden')).toBe('olive garden');
  });

  it('the app and the server count the same kinds', () => {
    expect([...SERVER_KINDS]).toEqual([...INTEREST_KINDS]);
  });
});

describe('the counter', () => {
  it('sends each clean term once a session, and nothing it had to drop', async () => {
    const sent: [string, string][] = [];
    const count = makeInterestCounter({ send: async (k, t) => (sent.push([k, t]), { error: null }) });
    await count('search', 'Okapi Pie');
    await count('search', '  okapi   pie ');
    await count('search', 'okapi pie for 4');
    await count('restaurant', 'Olive Garden');
    await count('import_site', 'https://www.allrecipes.com/recipe/1');
    await count('import_site', 'https://allrecipes.com/recipe/2');
    expect(sent).toEqual([
      ['search', 'okapi pie'],
      ['restaurant', 'olive garden'],
      ['import_site', 'allrecipes.com'],
    ]);
  });

  it("goes quiet for the session once the server doesn't have count_interest yet", async () => {
    let calls = 0;
    const count = makeInterestCounter({
      send: async () => {
        calls++;
        return { error: { code: 'PGRST202', message: 'Could not find the function public.count_interest' } };
      },
    });
    await count('search', 'okapi pie');
    await count('search', 'quokka stew');
    expect(calls).toBe(1);
  });

  it('never throws, offline or signed out', async () => {
    const offline = makeInterestCounter({ send: async () => Promise.reject(new Error('offline')) });
    await expect(offline('search', 'okapi pie')).resolves.toBeUndefined();
    const signedOut = makeInterestCounter({ send: async () => undefined });
    await expect(signedOut('search', 'okapi pie')).resolves.toBeUndefined();
  });
});

describe('the dashboard', () => {
  it('groups by kind, most asked first, and never shows a term fewer than 3 people asked for', () => {
    expect(INTEREST_MIN_PEOPLE).toBe(3);
    const out = interestFromRows([
      { kind: 'search', term: 'okapi pie', people: 3, asks: 4 },
      { kind: 'search', term: 'quokka stew', people: 5, asks: 5 },
      { kind: 'search', term: 'two people', people: 2, asks: 9 },
      { kind: 'restaurant', term: 'olive garden', people: 4, asks: 6 },
      { kind: 'video_site', term: 'youtube.com', people: 3, asks: 3 },
      { kind: 'passwords', term: 'hunter', people: 9, asks: 9 },
    ]);
    expect(out).toEqual({
      search: [
        { term: 'quokka stew', people: 5, asks: 5 },
        { term: 'okapi pie', people: 3, asks: 4 },
      ],
      restaurant: [{ term: 'olive garden', people: 4, asks: 6 }],
      import_site: [],
      video_site: [{ term: 'youtube.com', people: 3, asks: 3 }],
    });
  });
});
