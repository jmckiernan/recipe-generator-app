// Payment errors in the app's language: the billing server refuses with a code
// (server/billing.ts BILLING_ERRORS) and the app shows that reason in English or Spanish
// (src/domain/plan.ts refusalMessage, account.billingErrors).

import { BILLING_ERRORS as SERVER_ERRORS, createCheckout, parsePeriod, parseTier, refusal } from '../server/billing';
import { BILLING_ERRORS, refusalMessage } from '../src/domain/plan';
import { en, es } from '../src/i18n/dictionary';
import { setLanguage } from '../src/i18n';

afterEach(() => setLanguage('en'));

describe('billing refusals', () => {
  test('carry a code the app knows, with the English for older apps', () => {
    expect(Object.keys(SERVER_ERRORS).sort()).toEqual([...BILLING_ERRORS].sort());
    for (const code of BILLING_ERRORS) {
      expect(en.account.billingErrors[code]).toBeTruthy();
      expect(es.account.billingErrors[code]).toBeTruthy();
      expect(refusal(400, code)).toEqual({ status: 400, body: { error: SERVER_ERRORS[code], code } });
    }
  });

  test('checkout refuses an unknown period or plan with a code', async () => {
    const deps = {} as Parameters<typeof createCheckout>[0];
    const user = { id: 'u1', email: 'cook@example.com' };
    expect((await createCheckout(deps, user, parsePeriod({ plan: 'weekly' }))).body.code).toBe('choose_period');
    expect((await createCheckout(deps, user, 'monthly', parseTier({ tier: 'everyone' }))).body.code).toBe('choose_tier');
  });

  test('are shown in the app\'s language', () => {
    const failed = { error: 'Something went wrong with payments. Try again in a minute.', code: 'failed' };
    expect(refusalMessage(500, failed)).toBe(en.account.billingErrors.failed);
    setLanguage('es');
    expect(refusalMessage(500, failed)).toBe('Algo salió mal con los pagos. Inténtalo de nuevo en un minuto.');
    expect(refusalMessage(409, { error: 'You already have the paid plan.', code: 'already_paid' })).toMatch(/^Ya tienes el plan de pago/);
  });

  test('a reason the app doesn\'t know: the server\'s English words in English, "not available" in Spanish', () => {
    const later = { error: 'Payments are paused for maintenance.', code: 'paused' };
    expect(refusalMessage(503, later)).toBe('Payments are paused for maintenance.');
    setLanguage('es');
    expect(refusalMessage(503, later)).toBe('Los pagos no están disponibles en este momento (503).');
    // An older server (no code), or no answer the app can read.
    expect(refusalMessage(500, { error: 'Something went wrong with payments. Try again in a minute.' })).toBe('Los pagos no están disponibles en este momento (500).');
    setLanguage('en');
    expect(refusalMessage(502, {})).toBe("Payments aren't available right now (502).");
  });
});
