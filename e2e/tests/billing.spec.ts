// My plan: upgrading through (fake) Stripe Checkout, coming back from it, managing the
// subscription in the (fake) customer portal, and Stripe being down. The fake's Pay and
// Cancel send their webhook events through the real billing code (e2e/server/stripe.ts).

import { escape } from '../support/app';
import { expect, test } from '../support/fixtures';

/** What netlify/functions/billing.mts answers when Stripe fails. */
const SERVER_ERROR = 'Something went wrong with payments. Try again in a minute.';

const yearlyChip = (t: (k: 'account.plan.yearly') => string) => new RegExp(`^${escape(t('account.plan.yearly'))}( · .*)?$`);

test.describe('my plan', () => {
  test('signed out, My plan asks you to sign in and links to Household', async ({ app, page, t }) => {
    await app.start('/my-plan');
    await expect(page.getByText(t('account.plan.signInTitle'))).toBeVisible();
    await page.getByRole('link', { name: t('account.plan.signInLink') }).click();
    await expect(page).toHaveURL(/\/household$/);
  });

  test('upgrade: Back from checkout changes nothing, Pay starts the trial, cancelling in the portal ends it, and there is no second trial @desktop', async ({ app, page, t, control }) => {
    await app.injectSession('payer@example.com');
    await app.start('/my-plan');
    await expect(page.getByText(t('account.plan.freePlan'), { exact: true })).toBeVisible();
    const upgrade = app.button(t('account.plan.startTrial', { days: 7 }));
    await expect(upgrade).toBeVisible();

    await page.getByRole('button', { name: yearlyChip(t) }).click();
    await upgrade.click();
    await expect(page.getByRole('heading', { name: 'Fake Stripe Checkout' })).toBeVisible();
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(page).toHaveURL(/\/my-plan\?checkout=cancelled$/);
    await expect(page.getByText(t('account.plan.checkoutCancelled'))).toBeVisible();
    await expect(page.getByText(t('account.plan.freePlan'), { exact: true })).toBeVisible();
    expect((await control.stripeState()).subscriptions).toHaveLength(0);

    await page.getByRole('button', { name: yearlyChip(t) }).click();
    await upgrade.click();
    await page.getByRole('link', { name: 'Pay' }).click();
    await expect(page).toHaveURL(/\/my-plan\?checkout=success$/);
    await expect(page.getByText(t('account.plan.checkoutSuccess'))).toBeVisible();
    await expect(page.getByText(t('account.plan.paidPlan'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('account.plan.badgeTrial'), { exact: true })).toBeVisible();
    const subs = (await control.stripeState()).subscriptions as { items: { data: { price: { id: string } }[] } }[];
    expect(subs.map((s) => s.items.data[0].price.id)).toEqual(['price_e2e_yearly']);

    await app.button(t('account.plan.manage')).click();
    await expect(page.getByRole('heading', { name: 'Fake Stripe customer portal' })).toBeVisible();
    await page.getByRole('link', { name: 'Cancel subscription' }).click();
    await expect(page).toHaveURL(/\/my-plan$/);
    await expect(page.getByText(t('account.plan.freePlan'), { exact: true })).toBeVisible();
    // A trial is for people who never had a subscription.
    await expect(app.button(t('account.plan.upgrade'))).toBeVisible();
    await expect(upgrade).toHaveCount(0);
  });

  test('with Stripe down, Upgrade says payments aren\'t available (in your language) and stays usable @es', async ({ app, page, control, lang, allow }) => {
    // The billing function's 5xx answer is logged by the browser.
    allow(/Failed to load resource: the server responded with a status of 50\d/);
    await app.injectSession('payer@example.com');
    await app.start('/my-plan');
    const upgrade = app.button(/^(Start \d+-day free trial|Upgrade|Empezar prueba gratis de \d+ días|Mejorar plan)$/, false);
    await expect(upgrade).toBeVisible();
    await control.stripeDown(true);
    await upgrade.click();
    await expect(page).toHaveURL(/\/my-plan$/);
    const english = page.getByText(SERVER_ERROR, { exact: true });
    const spanish = page.getByText(/pago/i).filter({ visible: true });
    await expect(english.or(spanish).first()).toBeVisible();
    const inEnglish = await english.isVisible();
    await control.stripeDown(false);
    await upgrade.click();
    await expect(page.getByRole('heading', { name: 'Fake Stripe Checkout' })).toBeVisible();
    // Was E2E-055: the billing server's messages are English only, and the app shows them as they are.
    expect(inEnglish, 'the error is in the app\'s language').toBe(lang === 'en');
  });
});

test.describe('invite a friend', () => {
  test('a friend who signs up from your link gets a free week, and so do you; your own link and a second use are refused @es', async ({ app, page, newDevice, t, allow }) => {
    // "That's your own invite link" is a 400 from the server, which the browser logs.
    allow(/Failed to load resource: the server responded with a status of 400 \(Bad Request\) \(http:\/\/localhost:8100\/api\/referral\/redeem\)/);
    await app.injectSession('host@example.com');
    await app.start('/my-plan');
    await expect(page.getByText(t('account.inviteCard.title'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('account.invite.noneYet'))).toBeVisible();
    const link = await page.getByText(/\/i\/[A-Za-z0-9-]+$/).first().innerText();
    const path = new URL(link).pathname;

    // The friend opens the link on a new phone, signed out: it's kept until they sign up.
    const friend = await newDevice();
    await friend.page.goto(path);
    await expect(friend.page.getByText(t('account.invitePage.invited'))).toBeVisible();
    await expect(friend.page.getByText(t('account.invitePage.saved'))).toBeVisible();
    await friend.button(t('account.invitePage.signUp')).click();
    await expect(friend.page).toHaveURL(/\/household$/);
    await friend.signIn('friend@example.com');
    await friend.open('/my-plan');
    await expect(friend.page.getByText(t('account.plan.badgeFreeWeek'), { exact: true })).toBeVisible({ timeout: 20_000 });

    // The friend can't use it again, or use the host's link twice.
    await friend.open(path);
    await expect(friend.page.getByText(t('account.redeem.already_redeemed'))).toBeVisible();

    // The host gets a week too, and opening their own link says it's theirs.
    await app.reload();
    await expect(page.getByText(t('account.plan.badgeFreeWeek'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('account.invite.weeksEarned', { count: 1 }))).toBeVisible();
    await app.open(path);
    await expect(page.getByText(t('account.redeem.own_code'))).toBeVisible();
  });

  test('an invite applied after My plan has loaded shows its free week there @es', async ({ app, page, newDevice, t, control }) => {
    // Was: My plan read the plan once, so an invite applied a moment later showed its
    // free-week line under "Free plan", with the free allowances, until you came back.
    // Opening My plan cuts off the app's first try; the server still applies it, and the
    // second try is told it's already applied.
    await app.injectSession('host@example.com');
    await app.start('/my-plan');
    const link = await page.getByText(/\/i\/[A-Za-z0-9-]+$/).first().innerText();

    const friend = await newDevice();
    await friend.page.goto(new URL(link).pathname);
    await expect(friend.page.getByText(t('account.invitePage.saved'))).toBeVisible();
    await friend.button(t('account.invitePage.signUp')).click();
    await expect(friend.page).toHaveURL(/\/household$/);
    // The database takes 3.5 seconds to apply each try, so My plan loads first.
    await control.gate('^rpc/redeem_referral', '^(?!)', 0, 3_500);
    await friend.signIn('friend@example.com');
    await friend.open('/my-plan');
    await expect(friend.page.getByText(t('account.plan.freePlan'), { exact: true })).toBeVisible();
    await expect(friend.page.getByText(t('account.plan.badgeFreeWeek'), { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(friend.page.getByText(t('account.plan.freePlan'), { exact: true })).toHaveCount(0);
  });

  test('a broken invite link says so and still opens the app', async ({ app, page, t }) => {
    await app.start('/i/%20');
    await expect(page.getByText(t('account.invitePage.badTitle'))).toBeVisible();
    await app.button(t('account.invitePage.open')).click();
    await expect(page).toHaveURL(/\/$/);
  });
});
