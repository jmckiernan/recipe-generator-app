// Signing in with the email code, households (create, join, leave, share), and two
// devices seeing each other's changes live.

import { expect, test } from '../support/fixtures';

const EMAIL = 'cook@example.com';

test.describe('signing in', () => {
  test('email code sign-in works, survives a reload, and signing out ends it @es @desktop', async ({ app, page, t }) => {
    await app.start();
    await app.signIn(EMAIL);
    await app.reload();
    const signOut = app.button(t('account.household.signOut', { email: EMAIL }));
    await expect(signOut).toBeVisible();
    await signOut.click();
    await expect(page.getByPlaceholder(t('account.household.emailPlaceholder'))).toBeVisible();
    await app.reload();
    await expect(page.getByPlaceholder(t('account.household.emailPlaceholder'))).toBeVisible();
  });

  test('a wrong code says so and lets you try again', async ({ app, page, t, control, allow }) => {
    // GoTrue answers a wrong code with 403; the browser logs that response.
    allow(/the server responded with a status of 403/);
    await app.start('/household');
    await page.getByPlaceholder(t('account.household.emailPlaceholder')).fill(EMAIL);
    await app.button(t('account.household.emailMeCode')).click();
    const codeBox = page.getByPlaceholder('123456');
    await codeBox.fill('000000');
    await app.button(t('account.household.signIn')).click();
    await expect(page.getByText(/expired|invalid|wrong|incorrect/i).first()).toBeVisible();
    const code = await control.otp(EMAIL);
    await codeBox.fill(code!);
    await app.button(t('account.household.signIn')).click();
    await expect(app.button(t('account.household.signOut', { email: EMAIL }))).toBeVisible();
  });

  test('asking for a second code right away explains the wait instead of failing silently', async ({ app, page, t, allow }) => {
    allow(/the server responded with a status of 429/);
    await app.start('/household');
    await page.getByPlaceholder(t('account.household.emailPlaceholder')).fill(EMAIL);
    await app.button(t('account.household.emailMeCode')).click();
    await app.button(t('account.household.sendAgain')).click();
    await expect(page.getByText(/seconds|wait|try again/i).first()).toBeVisible();
  });

  test('a malformed email can\'t be sent', async ({ app, page, t }) => {
    await app.start('/household');
    const box = page.getByPlaceholder(t('account.household.emailPlaceholder'));
    const send = app.button(t('account.household.emailMeCode'));
    for (const bad of ['not-an-email', '  ', '@', 'a@', '@b.c', 'a b@c.d']) {
      await box.fill(bad);
      await expect(send).toBeDisabled();
    }
    await box.fill(' Cook@Example.com ');
    await expect(send).toBeEnabled();
  });

  test('"Use a different email" goes back to the email box', async ({ app, page, t }) => {
    await app.start('/household');
    await page.getByPlaceholder(t('account.household.emailPlaceholder')).fill(EMAIL);
    await app.button(t('account.household.emailMeCode')).click();
    await expect(page.getByPlaceholder('123456')).toBeVisible();
    await app.button(t('account.household.differentEmail')).click();
    await expect(page.getByPlaceholder(t('account.household.emailPlaceholder'))).toBeVisible();
  });
});

test.describe('households', () => {
  test('create with a blank name uses "Our kitchen", shows a 6-character code, and survives a reload @es', async ({ app, page, t, control }) => {
    await app.injectSession(EMAIL);
    await app.start('/household');
    // Your name starts as the email's first part, and Create needs one.
    const yourName = page.getByPlaceholder(t('account.household.namePlaceholder'));
    await expect(yourName).toHaveValue('cook');
    const create = app.button(t('account.household.create'));
    await yourName.fill('   ');
    await expect(create).toBeDisabled();
    await yourName.fill('Sam');
    await page.waitForLoadState('networkidle'); // E2E-037 is tested on its own below
    await create.click();
    await expect(page.getByText(t('account.household.inviteCode'), { exact: true })).toBeVisible();
    const rows = await control.rows('households');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe(t('account.household.defaultName'));
    const code = String(rows[0].invite_code);
    await expect(page.getByText(`${code.slice(0, 3)}-${code.slice(3)}`)).toBeVisible();
    await app.reload();
    await expect(page.getByText(t('account.household.inviteCode'), { exact: true })).toBeVisible();
  });

  test('names are capped at what the database allows (40 for you, 60 for the household)', async ({ app, page, t, control }) => {
    await app.injectSession(EMAIL);
    await app.start('/household');
    await page.getByPlaceholder(t('account.household.namePlaceholder')).fill('N'.repeat(60));
    await page.getByPlaceholder(t('account.household.housePlaceholder')).fill(`🏠${'H'.repeat(80)}`);
    await page.waitForLoadState('networkidle'); // E2E-037 is tested on its own below
    await app.button(t('account.household.create')).click();
    await expect(page.getByText(t('account.household.inviteCode'), { exact: true })).toBeVisible();
    const [m] = await control.rows('household_members');
    expect([...String(m.display_name)].length).toBeLessThanOrEqual(40);
    const [h] = await control.rows('households');
    expect([...String(h.name)].length).toBeLessThanOrEqual(60);
  });

  test('joining with a wrong code says so; the right code works in any case and with a dash', async ({ app, newDevice, page, t, allow }) => {
    allow(/status of 400/);
    await app.injectSession('owner@example.com');
    await app.start();
    await app.createHousehold('Maple St');
    const code = await app.inviteCode();

    const other = await newDevice();
    await other.injectSession(EMAIL);
    await other.start('/household');
    const box = other.page.getByPlaceholder(/K7Q|ABC|code/i).first();
    await box.fill('ZZZ-ZZZ');
    await other.button(t('account.household.join')).click();
    await expect(other.page.getByText(/No household with that code|code/i).first()).toBeVisible();
    await box.fill(`${code.slice(0, 3).toLowerCase()}-${code.slice(3).toLowerCase()}`);
    await other.page.waitForLoadState('networkidle'); // E2E-037 is tested on its own below
    await other.button(t('account.household.join')).click();
    await expect(other.page.getByText('Maple St')).toBeVisible();
    await expect(page.getByText(t('account.household.membersTitle', { count: 2 }))).toBeVisible();
  });

  test('food added on one device shows up on the other without a reload', async ({ app, newDevice }) => {
    await app.injectSession('owner@example.com');
    await app.start();
    await app.createHousehold('Maple St');
    const code = await app.inviteCode();
    const other = await newDevice();
    await other.injectSession(EMAIL);
    await other.start();
    await other.joinHousehold(code);

    await app.addFood('2 onions');
    await other.nav('food');
    await expect(other.page.getByRole('button', { name: /^onion · 2/ })).toBeVisible({ timeout: 20_000 });
    await other.addFood('milk');
    await expect(app.page.getByRole('button', { name: /^milk · / })).toBeVisible({ timeout: 20_000 });
  });

  test('creating a household right after the first launch works while the recipe bank is still saving', async ({ app, page, t, control }) => {
    // Was E2E-037: the first launch saves the whole recipe bank in one SQLite transaction; Create
    // household starts its own transaction meanwhile and fails with "Error code 1: cannot
    // start a transaction within a transaction".
    const [row] = (await control.rows('recipe_bank')).filter((r) => r.status === 'published');
    const recipe = row.recipe as Record<string, unknown>;
    await control.insert(
      'recipe_bank',
      Array.from({ length: 1500 }, (_, i) => ({
        ...row,
        id: `bank-bulk-${i}`,
        updated_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
        recipe: { ...recipe, id: `bank-bulk-${i}`, title: `Bulk dish ${i}` },
      })),
    );
    // Line the two up: the bank download is answered when Create reaches the server, and
    // Create's answer comes 40 ms later, while the first 500 bank rows are being saved.
    await control.gate('^recipe_bank', '^rpc/create_household', 40);
    await app.injectSession(EMAIL);
    await page.goto('/household');
    await app.button(t('account.household.create')).click();
    await expect(page.getByText(/cannot start a transaction/)).toBeHidden();
    await expect(page.getByText(t('account.household.inviteCode'), { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/cannot start a transaction/)).toBeHidden();
  });

  test('leaving asks first on the web too (the last one out deletes everything shared)', async ({ app, page, t, watch }) => {
    // Was E2E-035: on the web, Leave household acts on one tap: no confirm, and as the last
    // member the household and everything shared in it is deleted.
    watch.dialogAnswer = 'dismiss';
    await app.injectSession(EMAIL);
    await app.start();
    await app.createHousehold('Maple St');
    await app.button(t('account.household.leaveHousehold')).click();
    await expect.poll(() => watch.dialogs.length).toBeGreaterThan(0);
    await expect(page.getByText(t('account.household.inviteCode'), { exact: true })).toBeVisible();
  });

  test('Share invite opens the share menu with the invite, even without the Web Share API', async ({ app, page, t }) => {
    // Was E2E-036: RN-web's Share.share rejects when navigator.share is missing (most desktop
    // browsers): nothing happened. Now it opens Already Dinner's own share menu.
    await app.injectSession(EMAIL);
    await app.start();
    await app.createHousehold('Maple St');
    await app.button(t('account.household.shareInvite')).click();
    await expect(page.getByTestId('share-menu')).toBeVisible();
    // The invite code stays out of session replays.
    await expect(page.getByTestId(/replay-private-share-menu-preview/)).toContainText(/\w{3}-\w{3}/);
    await expect(page.getByTestId('share-email')).toBeVisible();
  });
});

test.describe('portion sizes', () => {
  test('adults come in sizes: a very large adult and a smaller one need 2.3 servings, and the other member sees both', async ({ app, newDevice, page, t }) => {
    test.slow();
    const smaller = t('account.household.portions.small_adult');
    const veryLarge = t('account.household.portions.xl_adult');
    await app.injectSession('owner@example.com');
    await app.start();
    await app.createHousehold('Maple St', 'Sam');
    const code = await app.inviteCode();

    // Kim has no account and eats like a smaller adult (about 1,500 calories a day).
    await app.button(t('account.people.addPerson')).click();
    await page.getByPlaceholder(t('account.people.namePlaceholder')).fill('Kim');
    await app.button(smaller).click();
    await app.button(t('common.add')).click();
    await expect(page.getByText(`Kim · ${smaller}`, { exact: true })).toBeVisible();

    // You're a very large adult (3,000 or more), on Taste → Your portion.
    await app.nav('taste');
    await expect(page.getByText(t('account.profile.portionSizesHint'))).toBeVisible();
    const big = app.button(veryLarge);
    await big.scrollIntoViewIfNeeded();
    await big.click();
    await expect(big).toHaveAttribute('aria-pressed', 'true');
    await expect(app.button(t('account.household.portions.adult'))).toHaveAttribute('aria-pressed', 'false');

    // 1.5 + 0.75 servings: a 2-serving recipe isn't enough.
    await app.open('/recipe/roasted-broccoli-parm');
    await expect(page.getByText(/eats about 2\.3 servings/)).toBeVisible();

    // Another member sees Kim's size and yours.
    const other = await newDevice();
    await other.injectSession(EMAIL);
    await other.start();
    await other.joinHousehold(code);
    await expect(other.page.getByText(`Kim · ${smaller}`, { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(other.page.getByText(t('account.household.portionOf', { portion: veryLarge }), { exact: false })).toBeVisible({ timeout: 20_000 });
  });
});
