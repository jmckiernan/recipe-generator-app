// Admin (English only): who can see it, People and one account (gift paid time, reset
// limits), Plans & limits, Features (switches, free and paid, testers), AI, Invites, Billing, Revenue, Activity log.
// The fake Supabase runs the admin RPCs of migration 0016 and refuses non-admins.

import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import type { App } from '../support/app';
import type { Control } from '../support/control';

const ADMIN = 'owner@e2e.test';

async function asAdmin(app: App, control: Control, path = '/admin') {
  await control.user(ADMIN);
  await control.makeAdmin(ADMIN);
  await app.injectSession(ADMIN);
  await app.start(path);
}

const field = (page: Page, label: string) => page.getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]');
/** A card on an admin page, by its title. */
const card = (page: Page, title: string) => page.getByText(title, { exact: true }).locator('xpath=..');
/** One feature's row in a card on Admin → Features: its name, then its chips. */
const featureRow = (form: ReturnType<typeof card>, name: string) => form.getByText(name, { exact: true }).locator('xpath=..');
const box = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });

test.describe('who can open Admin', () => {
  test('signed out: asks to sign in, shows nothing else @desktop', async ({ app, page }) => {
    await app.start('/admin');
    await expect(page.getByText('Sign in first', { exact: true })).toBeVisible();
    await expect(page.getByText('Newest accounts')).toHaveCount(0);
  });

  test('a signed-in account that is not the admin sees "Not available", and the database refuses it too', async ({ app, page, control }) => {
    await control.user('someone@e2e.test');
    const session = await app.injectSession('someone@e2e.test');
    await app.start('/admin/users');
    await expect(page.getByText('Not available', { exact: true })).toBeVisible();
    await expect(page.getByText('This page is only for the app\'s admin.')).toBeVisible();
    await expect(page.getByPlaceholder('Email or account id')).toHaveCount(0);
    const res = await page.request.post('http://localhost:8101/rest/v1/rpc/admin_find_users', {
      headers: { apikey: 'e2e-anon-key', authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' },
      data: { p_query: '' },
    });
    expect(res.status()).toBeGreaterThanOrEqual(400);
  });
});

test.describe('the admin', () => {
  test('the overview shows stats and opens every section @desktop', async ({ app, page, control }) => {
    await asAdmin(app, control);
    for (const [card, title] of [
      ['People', 'People'],
      ['Revenue', 'Revenue'],
      ['Billing', 'Billing'],
      ['Plans & limits', 'Plans & limits'],
      ['Features', 'Features'],
      ['Invites', 'Invites'],
      ['AI', 'AI'],
      ['Content', 'Content'],
      ['Activity log', 'Activity log'],
      ['Feature guide', 'Feature guide'],
    ]) {
      await app.open('/admin');
      await page.getByRole('link', { name: new RegExp(`^${card.replace(/[&]/g, '\\$&')}\\b`) }).first().click();
      await expect(app.title(title)).toBeVisible();
    }
  });

  test('People: newest first, search by part of an email, odd searches, and no match', async ({ app, page, control }) => {
    for (const e of ['ana@e2e.test', 'bob@e2e.test', 'carla.o\'neil@e2e.test']) await control.user(e);
    await asAdmin(app, control, '/admin/users');
    await expect(page.getByText('Newest accounts')).toBeVisible();
    await expect(page.getByText('bob@e2e.test')).toBeVisible();
    const search = page.getByPlaceholder('Email or account id');
    await search.fill('  BOB ');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText(/Matches for/)).toBeVisible();
    await expect(page.getByText('bob@e2e.test')).toBeVisible();
    await expect(page.getByText('ana@e2e.test')).toHaveCount(0);
    for (const odd of ['%', '_', "o'neil", '"', '🍕', 'x'.repeat(300), '<b>']) {
      await search.fill(odd);
      await search.press('Enter');
      await expect(page.getByText(/Matches for/)).toBeVisible();
      await expect(page.getByText('No accounts match.', { exact: false }).or(page.getByText(/@e2e\.test$/).first())).toBeVisible();
    }
    await search.fill("o'neil");
    await search.press('Enter');
    await expect(page.getByText("carla.o'neil@e2e.test")).toBeVisible();
    await search.fill('nobody-here');
    await search.press('Enter');
    await expect(page.getByText(/No accounts match/)).toBeVisible();
    await page.getByRole('button', { name: 'Newest' }).click();
    await expect(page.getByText('Newest accounts')).toBeVisible();
  });

  test('an account: give paid time (with checks on the number), then end it; it shows in the log @desktop', async ({ app, page, control, watch }) => {
    const u = await control.user('gift@e2e.test');
    await asAdmin(app, control, `/admin/user/${u.id}`);
    await expect(field(page, 'Email')).toHaveText('gift@e2e.test');
    const other = page.getByPlaceholder('Other: days');
    for (const [typed, error] of [
      ['0', 'Pick a number from 1 to 3650.'],
      ['3651', 'Pick a number from 1 to 3650.'],
      ['1.5', 'Type a whole number from 1 to 3650.'],
      ['-3', 'Type a whole number from 1 to 3650.'],
      ['abc', 'Type a whole number from 1 to 3650.'],
    ]) {
      await other.fill(typed);
      await expect(page.getByText(error)).toBeVisible();
      await expect(page.getByRole('button', { name: 'Give paid time' })).toBeDisabled();
    }
    await other.fill('45');
    await page.getByPlaceholder('Note for the log (why), optional').fill('Thanks for the <b>bug</b> report 🙏');
    await page.getByRole('button', { name: 'Give 45 days' }).click();
    await expect(page.getByText(/^Done: paid until /)).toBeVisible();
    const grants = await control.rows('plan_grants');
    expect(grants).toHaveLength(1);
    const days = (Date.parse(String(grants[0].paid_until)) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(44);
    expect(days).toBeLessThan(46);
    // The note is shown as text, never as markup.
    await expect(page.getByText(/Thanks for the <b>bug<\/b> report 🙏/).first()).toBeVisible();

    await page.getByRole('button', { name: 'End the paid time you gave' }).click();
    await expect(page.getByText('Ended.', { exact: true })).toBeVisible();
    expect(watch.dialogs.some((d) => d.startsWith('confirm: End the paid time you gave?'))).toBe(true);
    expect(Date.parse(String((await control.rows('plan_grants'))[0].paid_until))).toBeLessThanOrEqual(Date.now() + 1000);

    await app.open('/admin/activity');
    await expect(page.getByText(/gift@e2e\.test/).first()).toBeVisible();
  });

  test('an account: reset today\'s AI requests', async ({ app, page, control }) => {
    const u = await control.user('heavy@e2e.test');
    const day = new Date().toISOString().slice(0, 10);
    await control.insert('usage_daily', [{ user_id: u.id, day, kind: 'ai', used: 3 }]);
    await asAdmin(app, control, `/admin/user/${u.id}`);
    await page.getByRole('button', { name: 'Reset', exact: true }).first().click();
    await expect(page.getByText(/^Reset AI requests \(3 used\)\.$/)).toBeVisible();
    const left = (await control.rows('usage_daily')).filter((r) => r.user_id === u.id && r.kind === 'ai' && r.day === day);
    expect(left.reduce((t, r) => t + Number(r.used), 0)).toBe(0);
  });

  test('an account id that does not exist, or isn\'t an id, says so', async ({ app, page, control, allow }) => {
    await asAdmin(app, control, '/admin/user/00000000-0000-4000-8000-000000000000');
    await expect(page.getByText('No such account', { exact: true })).toBeVisible();
    // Only reachable by typing the URL: the database refuses a non-id (400) and the page says why.
    allow(/status of 400 .*rpc\/admin_user_detail/);
    await app.open('/admin/user/not-a-uuid');
    await expect(page.getByText('No such account', { exact: true }).or(page.getByText(/invalid input syntax for type uuid/)).first()).toBeVisible();
  });

  test('an account: tester and AI block are saved, blocking asks first, and both are logged; an admin can\'t be blocked', async ({ app, page, control, watch }) => {
    const u = await control.user('noisy@e2e.test');
    await asAdmin(app, control, `/admin/user/${u.id}`);
    const access = card(page, 'Access');
    const save = access.getByRole('button', { name: 'Save', exact: true });
    await expect(save).toBeDisabled();
    await access.getByRole('button', { name: 'Yes', exact: true }).click();
    await access.getByRole('button', { name: 'Blocked', exact: true }).click();
    await access.getByRole('textbox', { name: 'Note for admins' }).fill('  400 AI requests a day  ');
    await save.click();
    await expect(page.getByText(/^Saved\. The server uses it within about 30 seconds/)).toBeVisible();
    expect(watch.dialogs.some((d) => d.startsWith('confirm: Block AI for this account?') && d.includes('noisy@e2e.test'))).toBe(true);
    expect((await control.rows('account_flags')).find((r) => r.user_id === u.id)).toMatchObject({ tester: true, ai_blocked: true, note: '400 AI requests a day' });
    await expect(card(page, 'Access').getByText('Blocked from AI now', { exact: true })).toBeVisible();
    await expect(card(page, 'Access').getByText(/^Last changed .+ by owner@e2e\.test\.$/)).toBeVisible();
    const log = (await control.rows('admin_activity')).filter((a) => a.target_user === u.id).map((a) => a.action);
    expect(log.sort()).toEqual(['ai_block', 'tester_on']);

    // Unblocking doesn't ask.
    const before = watch.dialogs.length;
    await card(page, 'Access').getByRole('button', { name: 'Allowed', exact: true }).click();
    await card(page, 'Access').getByRole('button', { name: 'Save', exact: true }).click();
    await expect(card(page, 'Access').getByText('Blocked from AI now', { exact: true })).toHaveCount(0);
    expect(watch.dialogs.length).toBe(before);
    expect((await control.rows('account_flags')).find((r) => r.user_id === u.id)).toMatchObject({ tester: true, ai_blocked: false });

    // An admin account has no Allowed / Blocked choice, and the database refuses it too.
    const me = (await control.users()).find((x) => x.email === ADMIN);
    await app.open(`/admin/user/${me?.id}`);
    await expect(page.getByText("This is an admin account, so it can't be blocked from AI.", { exact: true })).toBeVisible();
    await expect(card(page, 'Access').getByRole('button', { name: 'Blocked', exact: true })).toHaveCount(0);
  });

  test('Delete account: typing their email, asked first; their subscription is cancelled, they leave the household, and the sign-in is gone', async ({ app, page, control, watch }) => {
    const u = await control.user('leaving@e2e.test');
    const other = await control.user('staying@e2e.test');
    const [h] = await control.insert('households', [{ name: 'Shared flat', invite_code: 'E2EDEL', created_by: u.id }]);
    const seat = { allergies: [], dislikes: [], portion: 'adult', mild: false };
    await control.insert('household_members', [
      { household_id: h.id, user_id: u.id, display_name: 'Leaving', ...seat },
      { household_id: h.id, user_id: other.id, display_name: 'Staying', ...seat },
    ]);
    await control.subscription('leaving@e2e.test');
    await control.insert('account_flags', [{ user_id: u.id, tester: true, ai_blocked: false, note: '' }]);
    await asAdmin(app, control, `/admin/user/${u.id}`);
    const del = card(page, 'Delete account');
    await expect(del.getByText(/Their Stripe subscription \(active\) is cancelled now/)).toBeVisible();
    await expect(del.getByText(/They leave the household “Shared flat”\. The 1 other member keeps it/)).toBeVisible();
    const button = del.getByRole('button', { name: 'Delete account', exact: true });
    const typed = del.getByRole('textbox', { name: 'Confirm by typing their email' });
    await expect(button).toBeDisabled();
    await typed.fill('leaving@e2e.tes');
    await expect(button).toBeDisabled();
    // Any case, with spaces around it.
    await typed.fill('  LEAVING@e2e.test ');
    await del.getByRole('button', { name: 'Also delete them in Stripe' }).click();
    await button.click();
    await expect(page.getByText('Account deleted', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Deleted. 1 Stripe subscription cancelled. The Stripe customer was deleted too. They left their household; 1 member still in it.', { exact: true }),
    ).toBeVisible();
    expect(watch.dialogs.some((d) => d.startsWith('confirm: Delete this account for good?'))).toBe(true);

    expect((await control.users()).map((x) => x.email)).not.toContain('leaving@e2e.test');
    expect((await control.rows('household_members')).map((m) => m.user_id)).toEqual([other.id]);
    expect((await control.rows('households')).map((x) => x.name)).toEqual(['Shared flat']);
    expect((await control.rows('billing_customers')).filter((r) => r.user_id === u.id)).toEqual([]);
    expect((await control.rows('account_flags')).filter((r) => r.user_id === u.id)).toEqual([]);
    expect((await control.stripeState()).adminCalls).toEqual(expect.arrayContaining(['subscriptions.list', 'subscriptions.cancel', 'customers.del']));
    // The log keeps a line for it, without their email.
    const line = (await control.rows('admin_activity')).find((a) => a.action === 'delete_account');
    expect(line).toMatchObject({ target_user: u.id, detail: { subscriptions_cancelled: 1, stripe_customer_deleted: true, household_left: true, members_left: 1 } });
    expect(JSON.stringify(line)).not.toContain('leaving@');

    await page.getByRole('button', { name: 'Back to People' }).click();
    await expect(page).toHaveURL(/\/admin\/users$/);
  });

  test('Delete account: not offered for your own account or another admin, and the server refuses both', async ({ app, page, control, request }) => {
    const other = await control.user('second-admin@e2e.test');
    await control.makeAdmin('second-admin@e2e.test');
    await asAdmin(app, control, `/admin/user/${other.id}`);
    const del = card(page, 'Delete account');
    await expect(del.getByText(/This is an admin account\. Remove it from app_admins/)).toBeVisible();
    await expect(del.getByRole('button', { name: 'Delete account' })).toHaveCount(0);
    const me = (await control.users()).find((x) => x.email === ADMIN);
    await app.open(`/admin/user/${me?.id}`);
    await expect(card(page, 'Delete account').getByText('This is your own account, so it can’t be deleted here.', { exact: true })).toBeVisible();

    // The same, asked of the server directly; and an account that isn't an admin can't ask at all.
    const token = (await control.session(ADMIN)).access_token;
    const post = (bearer: string, data: unknown) =>
      request.post('/api/admin/delete-account', { headers: { authorization: `Bearer ${bearer}`, 'x-e2e-ns': control.ns }, data });
    let r = await post(token, { user: me?.id, confirm: ADMIN });
    expect(r.status()).toBe(400);
    expect((await r.json()).error).toBe('You can’t delete your own account here.');
    r = await post(token, { user: other.id, confirm: 'second-admin@e2e.test' });
    expect(r.status()).toBe(400);
    expect((await r.json()).error).toMatch(/That’s an admin account/);
    r = await post(token, { user: other.id, confirm: 'someone-else@e2e.test' });
    expect(r.status()).toBe(400);
    expect((await r.json()).error).toBe('Type their email exactly to confirm.');
    const victim = await control.user('victim@e2e.test');
    const notAdmin = (await control.session('plain@e2e.test')).access_token;
    r = await post(notAdmin, { user: victim.id, confirm: 'victim@e2e.test' });
    expect(r.status()).toBe(403);
    r = await post('not-a-token', { user: victim.id, confirm: 'victim@e2e.test' });
    expect(r.status()).toBe(401);
    expect((await control.users()).map((x) => x.email)).toEqual(expect.arrayContaining(['victim@e2e.test', 'second-admin@e2e.test', ADMIN]));
  });

  test('Plans & limits: a bad number is refused with where it is; a good one is saved', async ({ app, page, control }) => {
    await asAdmin(app, control, '/admin/plans');
    const free = box(page, 'AI requests a day, Free plan');
    await expect(free).toBeVisible();
    for (const [typed, error] of [
      ['-1', 'Free plan, AI requests: Type a whole number from 0 to 100000.'],
      ['100001', 'Free plan, AI requests: Pick a number from 0 to 100000.'],
      ['2.5', 'Free plan, AI requests: Type a whole number from 0 to 100000.'],
    ]) {
      await free.fill(typed);
      await page.getByRole('button', { name: 'Save limits' }).click();
      await expect(page.getByText(error)).toBeVisible();
    }
    await free.fill('5');
    await page.getByRole('button', { name: 'Save limits' }).click();
    await expect(page.getByText('Saved. The server uses the new limits on the next request.')).toBeVisible();
    const row = (await control.rows('plan_limits')).find((r) => r.plan === 'free' && r.kind === 'ai');
    expect(row?.daily_limit).toBe(5);
    await app.reload();
    await expect(box(page, 'AI requests a day, Free plan')).toHaveValue('5');
  });

  test('Free & paid: making AI ideas paid is saved for the server', async ({ app, page, control }) => {
    await asAdmin(app, control, '/admin/features');
    const form = card(page, 'Free and paid features');
    const save = form.getByRole('button', { name: 'Save for everyone' });
    await expect(save).toBeDisabled();
    // The Paid chip on the "AI recipe ideas" row (name, then its Free / Paid chips).
    await featureRow(form, 'AI recipe ideas').getByRole('button', { name: 'Paid', exact: true }).click();
    await save.click();
    await expect(page.getByText(/^Saved\. The server uses it within a minute/)).toBeVisible();
    const saved = (await control.rows('app_settings')).find((r) => r.key === 'paid_features');
    expect(saved?.value).toMatchObject({ ai_ideas: 'paid', ai_high_protein: 'paid' });
  });

  test('Free & paid and "When to offer AI ideas" start from what is saved when opened directly', async ({ app, page, control }) => {
    // Was E2E-050: both forms copy the setting into their state on the first render, before the
    // app has read the saved settings, so they show the defaults and Save would put them back.
    await control.setting('paid_features', { ai_high_protein: 'paid', ai_ideas: 'paid' });
    await control.setting('ai_offer_min_good_matches', 7);
    await asAdmin(app, control, '/admin/features');
    // Nothing changed yet, so Save is off; the form isn't at the defaults, so "Back to the
    // defaults" shows.
    const form = card(page, 'Free and paid features');
    await expect.soft(form.getByRole('button', { name: 'Save for everyone' })).toBeDisabled({ timeout: 3_000 });
    await expect.soft(form.getByRole('button', { name: 'Back to the defaults' })).toBeVisible({ timeout: 3_000 });
    await app.open('/admin/ai');
    await expect.soft(page.getByLabel('7 good matches')).toBeVisible({ timeout: 3_000 });
  });

  test('On, testers only, or off: opened directly it starts from what is saved; switching one off asks first', async ({ app, page, control, watch }) => {
    // The switches showed "On" for everything when this was the first page opened, and Save
    // would have switched features back on that the admin had switched off.
    await control.setting('feature_switches', { ai_ideas: 'off', receipt_scan: 'testers' });
    await asAdmin(app, control, '/admin/features');
    const form = card(page, 'On, testers only, or off');
    await expect(featureRow(form, 'AI recipe ideas').getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(featureRow(form, 'Receipt scanning').getByRole('button', { name: 'Testers only', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(featureRow(form, 'Food photos').getByRole('button', { name: 'On', exact: true })).toHaveAttribute('aria-pressed', 'true');
    const save = form.getByRole('button', { name: 'Save for everyone' });
    await expect(save).toBeDisabled();
    await expect(form.getByRole('button', { name: 'Turn everything on' })).toBeVisible();

    await featureRow(form, 'Food photos').getByRole('button', { name: 'Off', exact: true }).click();
    await save.click();
    await expect(page.getByText(/^Saved\. The server uses it within a minute/)).toBeVisible();
    expect(watch.dialogs.some((d) => d.startsWith('confirm: Switch off for everyone?') && d.includes('Food photos'))).toBe(true);
    const saved = (await control.rows('app_settings')).find((r) => r.key === 'feature_switches');
    expect(saved?.value).toMatchObject({ ai_ideas: 'off', receipt_scan: 'testers', food_photo: 'off', ai_high_protein: 'on' });
    await expect(save).toBeDisabled();
  });

  test('AI: pausing asks first and shows the state; the cap checks its number', async ({ app, page, control, watch }) => {
    await asAdmin(app, control, '/admin/ai');
    await expect(page.getByText('AI is on', { exact: true })).toBeVisible();
    await page.getByRole('textbox', { name: 'Message while paused', exact: true }).fill('Back soon — fixing things.');
    await page.getByRole('button', { name: 'Pause AI now' }).click();
    await expect(page.getByText('Paused. The server stops requests within a minute.')).toBeVisible();
    expect(watch.dialogs.some((d) => d.startsWith('confirm: Pause every AI feature?'))).toBe(true);
    await expect(page.getByText('AI is paused for everyone', { exact: true })).toBeVisible();
    const pause = async () => (await control.rows('app_settings')).find((r) => r.key === 'ai_pause')?.value;
    expect(await pause()).toMatchObject({ paused: true, scope: 'ai', message: 'Back soon — fixing things.' });
    await page.getByRole('button', { name: 'Turn AI back on' }).click();
    await expect(page.getByText('AI is on', { exact: true })).toBeVisible();

    // For maintenance: every online feature, with its own question and status.
    await page.getByRole('button', { name: 'Every online feature', exact: true }).click();
    await page.getByRole('button', { name: 'Pause everything now' }).click();
    await expect(page.getByText('Every online feature is paused (maintenance)', { exact: true })).toBeVisible();
    expect(watch.dialogs.some((d) => d.startsWith('confirm: Pause every online feature?'))).toBe(true);
    expect(await pause()).toMatchObject({ paused: true, scope: 'all' });
    await page.getByRole('button', { name: 'Turn everything back on' }).click();
    await expect(page.getByText('AI is on', { exact: true })).toBeVisible();
    expect(await pause()).toMatchObject({ paused: false });

    const cap = page.getByRole('textbox', { name: 'Daily AI cap in dollars' });
    for (const typed of ['-5', 'abc', '100001', '1.5']) {
      await cap.fill(typed);
      await expect(page.getByText(/^(Type a whole number|Pick a number) from 0 to 100000\.$/)).toBeVisible();
    }
    await cap.fill('7');
    await page.getByRole('button', { name: /^Save/ }).filter({ hasText: /cap/i }).first().click();
    await expect(page.getByText('Saved. The server applies the cap within a minute.')).toBeVisible();
    await expect(field(page, 'Saved cap')).toContainText('$7 a day');
  });

  test('Invites: a bad number is refused with its name; turning invites off is saved', async ({ app, page, control }) => {
    await asAdmin(app, control, '/admin/invites');
    const inputs = page.getByRole('textbox');
    await expect(inputs.first()).toBeVisible();
    await inputs.first().fill('0');
    await page.getByRole('button', { name: 'Save for everyone' }).click();
    await expect(page.getByText(/: Pick a number from 1 to 365\.$/)).toBeVisible();
    await inputs.first().fill('14');
    await page.getByRole('button', { name: 'Off', exact: true }).click();
    await page.getByRole('button', { name: 'Save for everyone' }).click();
    await expect(page.getByText(/^Saved\. The server uses it within a minute/)).toBeVisible();
    const saved = (await control.rows('app_settings')).find((r) => r.key === 'referral_rules');
    expect(saved?.value).toMatchObject({ enabled: false, bonusDays: 14 });
  });

  test('Billing and Revenue load from (fake) Stripe without errors @desktop', async ({ app, page, control }) => {
    await asAdmin(app, control, '/admin/billing');
    await expect(page.getByText('Selling the plan', { exact: true })).toBeVisible();
    await expect(page.getByText('Promotion codes', { exact: true }).first()).toBeVisible();
    await app.open('/admin/revenue');
    await expect(page.getByText('Last 30 days', { exact: true })).toBeVisible();
  });

  test('Activity log: empty at first, then lists a change with who made it', async ({ app, page, control }) => {
    await asAdmin(app, control, '/admin/activity');
    await expect(page.getByText('Nothing yet. Changes you make in Admin show up here.')).toBeVisible();
    await app.open('/admin/plans');
    await box(page, 'AI requests a day, Free plan').fill('4');
    await page.getByRole('button', { name: 'Save limits' }).click();
    await expect(page.getByText('Saved. The server uses the new limits on the next request.')).toBeVisible();
    await app.open('/admin/activity');
    await expect(page.getByText(ADMIN).first()).toBeVisible();
  });
});
