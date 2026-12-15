// Helpers that drive the app the way a person does. Text is looked up by i18n key,
// so the same steps run in English and Spanish.

import { expect, type Locator, type Page } from '@playwright/test';
import type { Lang, TKey, TParams } from '../../src/i18n/core';
import type { Control } from './control';
import type { Watch } from './fixtures';

type T = (key: TKey, params?: TParams) => string;
export type Area = 'tonight' | 'plan' | 'food' | 'list' | 'taste';

/** Browsers (contexts) whose first-run setup was already skipped. */
const setupDone = new WeakSet<object>();

export const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Matches the whole accessible name, ignoring an emoji or icon before it. */
export const named = (text: string) => new RegExp(`^(?:\\W+\\s)?${escape(text)}$`);

export class App {
  constructor(
    readonly page: Page,
    readonly t: T,
    readonly control: Control,
    readonly lang: Lang,
    readonly wide: boolean,
    readonly watch: Watch,
  ) {}

  /** Load a path and wait for a screen to render. */
  async open(path = '/') {
    await this.page.goto(path);
    await this.ready();
  }

  /**
   * The app has drawn a screen. Phones: the header's title (an h1). Wide screens have
   * no header, and screen titles there aren't headings (E2E-021): wait for the sidebar.
   */
  async ready() {
    const h1 = this.page.getByRole('heading', { level: 1 }).first();
    const sidebar = this.page.getByRole('link', { name: /FridgeChef$/ });
    await expect(this.wide ? sidebar : h1).toBeVisible({ timeout: 30_000 });
  }

  /** A screen's title: the header (phones) or the title text in the page (wide screens). */
  title(name: string) {
    return this.wide ? this.page.getByText(name, { exact: true }).filter({ visible: true }).first() : this.page.getByRole('heading', { name, level: 1 });
  }

  /**
   * First launch: open the app and skip the setup it offers. A fresh browser that isn't
   * signed in always gets the setup (pushed a moment after Tonight draws, so wait for
   * the URL rather than racing it); signed in, or once skipped in this browser, it never
   * comes.
   */
  async start(path = '/') {
    await this.page.goto('/');
    if (!this.signedIn && !setupDone.has(this.page.context())) {
      await expect(this.page).toHaveURL(/\/setup$/, { timeout: 30_000 });
      await this.button(this.t('account.setup.skipSetup')).click();
      await expect(this.page).toHaveURL(/\/$/);
    }
    setupDone.add(this.page.context());
    await this.ready();
    if (path !== '/') await this.open(path);
    // E2E-045: food saved while the first launch is still storing the recipe bank can be
    // lost on the next reload. Let that finish; data-safety.spec.ts tests the bug itself.
    await this.page.waitForLoadState('networkidle');
  }

  /** Set by injectSession / signIn: no first-run setup for this browser. */
  signedIn = false;

  async skipSetupIfShown() {
    const skip = this.button(this.t('account.setup.skipSetup'));
    const tonight = this.title(this.t('nav.tabs.tonight'));
    await expect(skip.or(tonight).first()).toBeVisible({ timeout: 30_000 });
    if (await skip.isVisible()) {
      await skip.click();
      await expect(tonight).toBeVisible();
    }
  }

  heading(name: string | RegExp, level = 1) {
    return this.page.getByRole('heading', { name, level });
  }

  button(name: string | RegExp, exact = true): Locator {
    return this.page.getByRole('button', { name: typeof name === 'string' && exact ? named(name) : name });
  }

  link(name: string | RegExp): Locator {
    return this.page.getByRole('link', { name });
  }

  /** Go to a main area with the tab bar (phone) or the sidebar (wide screens). */
  async nav(area: Area) {
    const tab: Record<Area, TKey> = { tonight: 'nav.tabs.tonight', plan: 'nav.tabs.plan', food: 'nav.tabs.myFood', list: 'nav.tabs.list', taste: 'nav.tabs.taste' };
    const side: Record<Area, TKey> = {
      tonight: 'nav.sidebar.tonight',
      plan: 'nav.sidebar.weekPlan',
      food: 'nav.sidebar.myFood',
      list: 'nav.sidebar.shoppingList',
      taste: 'nav.sidebar.tasteSettings',
    };
    const path: Record<Area, string> = { tonight: '/', plan: '/plan', food: '/fridge', list: '/list', taste: '/profile' };
    // Sidebar links can end in a count: Tonight's food to use up, the list's items to buy.
    const target = this.wide
      ? this.page.getByRole('link', { name: new RegExp(`^(?:\\W+\\s)?${escape(this.t(side[area]))}(?: \\d+)?$`) })
      : this.page.getByRole('tab', { name: new RegExp(`${escape(this.t(tab[area]))}$`) });
    // A screen opened by URL on a phone has no tab bar (E2E-005): go by URL then.
    if (await target.isVisible()) await target.click();
    else await this.page.goto(path[area]);
    // Going back to a tab can step back through the browser history (React Navigation calls
    // history.go(-1)), which lands a moment after the screen draws. A page.goto started
    // before then gets cancelled (net::ERR_ABORTED), so wait for the address to arrive.
    await expect.poll(() => new URL(this.page.url()).pathname).toBe(path[area]);
    await this.ready();
  }

  /** Type into My Food's quick add and press Add. */
  async addFood(text: string, where?: 'fridge' | 'freezer' | 'pantry') {
    await this.nav('food');
    const box = this.page.getByPlaceholder(this.t('food.fridge.addPlaceholder'));
    await box.fill(text);
    if (where) await this.button(this.t(`food.places.${where}`)).first().click();
    await this.button(this.t('common.add')).first().click();
    await expect(box).toHaveValue('');
  }

  /** The rows on My Food, as their accessible names ("milk · 1 ~10 days Fridge"). */
  foodRows() {
    return this.page.getByRole('button', { name: /·/ });
  }

  /** Sign in with the email code, through the Household screen. */
  async signIn(email: string) {
    await this.open('/household');
    await this.page.getByPlaceholder(this.t('account.household.emailPlaceholder')).fill(email);
    await this.button(this.t('account.household.emailMeCode')).click();
    const codeBox = this.page.getByPlaceholder('123456');
    await expect(codeBox).toBeVisible();
    let code: string | null = null;
    await expect.poll(async () => (code = await this.control.otp(email))).not.toBeNull();
    await codeBox.fill(code!);
    await this.button(this.t('account.household.signIn')).click();
    await expect(this.button(this.t('account.household.signOut', { email: email.toLowerCase() }))).toBeVisible();
    this.signedIn = true;
  }

  /**
   * Start signed in without the email step: the session goes where supabase-js keeps
   * it (localStorage "sb-localhost-auth-token") before the app loads, once per tab.
   */
  async injectSession(email: string) {
    this.signedIn = true;
    const session = await this.control.session(email);
    await this.page.context().addInitScript(
      ({ key, value }) => {
        if (sessionStorage.getItem('e2e-session-set')) return;
        localStorage.setItem(key, value);
        sessionStorage.setItem('e2e-session-set', '1');
      },
      { key: 'sb-localhost-auth-token', value: JSON.stringify(session) },
    );
    return session;
  }

  /** Create a household from the Household screen (signed in, not in one yet). */
  async createHousehold(name: string, displayName = 'Sam') {
    await this.open('/household');
    // Your name is needed to create or join (Create / Join stay off without it).
    await this.page.getByPlaceholder(this.t('account.household.namePlaceholder')).fill(displayName);
    await this.page.getByPlaceholder(this.t('account.household.housePlaceholder')).fill(name);
    await this.householdAction(this.button(this.t('account.household.create')));
  }

  /**
   * Press Create / Join and wait until the household shows. E2E-037: if the recipe bank is
   * still being saved, the app's own transaction collides with it ("cannot start a
   * transaction within a transaction"); pressing again then works. household.spec.ts has
   * the test for that bug; other tests just need a household.
   */
  private async householdAction(button: Locator) {
    const done = this.page.getByText(this.t('account.household.inviteCode'), { exact: true });
    const collided = this.page.getByText(/Error code 1: cannot (start a transaction|commit)/);
    // Let the first launch's recipe-bank download and save finish first (see E2E-037).
    await this.page.waitForLoadState('networkidle');
    await button.click();
    await expect(done.or(collided).first()).toBeVisible();
    if (await collided.isVisible()) {
      // The household may exist on the server already; a reload shows it if so.
      await this.reload();
      if (!(await done.isVisible())) await button.click();
    }
    await expect(done).toBeVisible();
  }

  /** The household's invite code as shown (e.g. "K7Q-2MX"). */
  async inviteCode(): Promise<string> {
    const rows = await this.control.rows('households');
    return String(rows[rows.length - 1]?.invite_code ?? '');
  }

  async joinHousehold(code: string, displayName = 'Alex') {
    await this.open('/household');
    await this.page.getByPlaceholder(this.t('account.household.namePlaceholder')).fill(displayName);
    await this.page.getByPlaceholder(/K7Q|ABC|code/i).first().fill(code);
    await this.householdAction(this.button(this.t('account.household.join')));
  }

  /** Reload and wait for the app again (data must come back from the on-device database). */
  async reload() {
    await this.page.reload();
    await this.ready();
  }

  /**
   * Add to a list on Taste & settings ("shellfish, ghee" to allergies) the way a person
   * does: type in the list's box and press Enter. Waits for each entry's "✕" chip.
   */
  async addTaste(list: 'likes' | 'dislikes' | 'allergies' | 'staples', text: string) {
    const placeholder: Record<typeof list, TKey> = {
      likes: 'account.profile.likesPlaceholder',
      dislikes: 'account.profile.dislikesPlaceholder',
      allergies: 'account.profile.allergiesPlaceholder',
      staples: 'account.profile.staplesPlaceholder',
    };
    await this.nav('taste');
    const box = this.page.getByPlaceholder(this.t(placeholder[list]));
    await box.scrollIntoViewIfNeeded();
    await box.fill(text);
    await box.press('Enter');
    await expect(box).toHaveValue('');
    for (const v of text.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)) {
      await expect(this.page.getByRole('button', { name: new RegExp(`^${escape(v)}\\s+✕$`) }).first()).toBeVisible();
    }
  }

  /**
   * Press a setting chip on Taste & settings ("Metric (g, ml, °C)"). Chips don't expose
   * whether they're chosen on the web (E2E-051), so check the setting's effect instead.
   */
  async tasteChip(label: string) {
    await this.nav('taste');
    const chip = this.button(label);
    await chip.scrollIntoViewIfNeeded();
    await chip.click();
  }
}
