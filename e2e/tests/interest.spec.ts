// "What people look for" (migration 0025): a recipe search that finds nothing is counted for
// a signed-in person, without their account; the admin sees a term once 3 people asked for
// it; before the migration runs the app stays quiet and Admin → Stats says to run it.
// The fake Supabase runs count_interest() and interest_counts() as the migration does.

import { expect, test } from '../support/fixtures';
import type { App } from '../support/app';
import type { Control } from '../support/control';

const ADMIN = 'owner@e2e.test';
const PERSON = 'cook@e2e.test';
// Letters only, and no recipe has these words.
const WORDS = 'zanzibar quokka stew';

async function searchFor(app: App, words: string) {
  await app.page.getByPlaceholder(app.t('library.search.placeholder')).filter({ visible: true }).fill(words);
  await expect(app.page.getByText(app.t('library.search.emptyTitle', { what: `“${words}”` }), { exact: true }).filter({ visible: true })).toBeVisible();
}

const countCalls = async (control: Control) => (await control.log()).filter((l) => l.path.endsWith('rpc/count_interest')).length;

test.describe('what people look for', () => {
  test('a search that finds nothing is counted once, cleaned, without the account; the admin sees it at 3 people', async ({ app, page, control, newDevice }) => {
    const me = await control.user(PERSON);
    await app.injectSession(PERSON);
    await app.start('/collections');

    // Words typed on the way aren't counted: only what stays on screen.
    await page.getByPlaceholder(app.t('library.search.placeholder')).filter({ visible: true }).pressSequentially('zanz', { delay: 40 });
    await searchFor(app, WORDS);
    await expect.poll(() => countCalls(control), { timeout: 10_000 }).toBe(1);
    // Anything with a number is never sent.
    await searchFor(app, 'quokka for 4');
    await page.waitForTimeout(2_000);
    expect(await countCalls(control)).toBe(1);

    const rows = await control.rows('interest_terms');
    expect(rows).toEqual([expect.objectContaining({ kind: 'search', term: WORDS, asks: 1 })]);
    expect(JSON.stringify(rows)).not.toContain(me.id);
    expect(JSON.stringify(rows)).not.toContain(PERSON);

    // Two more people asked for it, and two people for something else.
    const day = { first_day: rows[0].first_day, last_day: rows[0].last_day };
    await control.insert('interest_terms', [
      { kind: 'search', term: WORDS, asker: 'a'.repeat(64), ...day, asks: 2 },
      { kind: 'search', term: WORDS, asker: 'b'.repeat(64), ...day, asks: 1 },
      { kind: 'restaurant', term: 'okapi diner', asker: 'c'.repeat(64), ...day, asks: 1 },
      { kind: 'restaurant', term: 'okapi diner', asker: 'd'.repeat(64), ...day, asks: 1 },
    ]);
    await control.user(ADMIN);
    await control.makeAdmin(ADMIN);
    const admin = await newDevice();
    await admin.injectSession(ADMIN);
    await admin.start('/admin');
    // Three people: shown. Two: not.
    await expect(admin.page.getByText('What people look for', { exact: true })).toBeVisible();
    await expect(admin.page.getByText('Searches that found nothing', { exact: true })).toBeVisible();
    await expect(admin.page.getByLabel(`${WORDS}: 3 people, 4 times`)).toBeVisible();
    await expect(admin.page.getByText('okapi diner')).toHaveCount(0);
    await expect(admin.page.getByText('Restaurants asked about for copycat ideas', { exact: true })).toHaveCount(0);
  });

  test('before the migration runs: the app stays quiet, and Admin → Stats says to run it', async ({ app, page, control, allow, newDevice }) => {
    // The browser logs the one 404 the app gets for count_interest() (the function isn't there yet).
    allow(/Failed to load resource: the server responded with a status of 404/);
    await control.missing({ functions: ['count_interest', 'interest_counts'] });
    await control.user(PERSON);
    await app.injectSession(PERSON);
    await app.start('/collections');
    await searchFor(app, WORDS);
    // Asked once, told it isn't there, then never again this session.
    await expect.poll(() => countCalls(control), { timeout: 10_000 }).toBe(1);
    await searchFor(app, 'okapi pie');
    await page.waitForTimeout(2_000);
    expect(await countCalls(control)).toBe(1);

    await control.user(ADMIN);
    await control.makeAdmin(ADMIN);
    const admin = await newDevice();
    await admin.injectSession(ADMIN);
    await admin.start('/admin');
    await expect(admin.page.getByText("interest_counts isn't there yet (run its migration).", { exact: true })).toBeVisible();
  });
});
