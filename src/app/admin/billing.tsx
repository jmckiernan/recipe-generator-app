// Admin → Billing: how the paid plan is sold.
// - Which plans are on sale, which one the Plan screen picks first, promotion codes at
//   checkout and the grace period after a failed payment (app_settings 'billing_options';
//   netlify/functions/billing.mts reads it within a minute).
// - Promotion codes: make them and turn them on or off (in Stripe, through
//   POST /api/admin/promo; each change goes in the activity log).
// - The Stripe setup: whether each key is set (never the key), the prices and the webhook.
// Prices stay in Stripe: this page shows them, it doesn't change them.

import { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import {
  type BillingSetup,
  EMPTY_PROMO_FORM,
  formatMinor,
  type PriceCheck,
  type PromoCodeRow,
  promoLimits,
  promoOffer,
  type PromoForm,
  promoRequest,
  type StripeMode,
  toMinor,
} from '../../domain/adminBilling';
import { ADMIN_SETTING_KEYS, type BillingSettings, checkWhole, GRACE_DAYS_RANGE, offeredPlans } from '../../domain/adminSettings';
import type { PriceInfo } from '../../domain/plan';
import { createPromoCode, loadBillingSetup, setPromoCodeActive } from '../../sync/adminBilling';
import { saveSetting } from '../../sync/adminControls';
import { AdminPage, Field, Loading, NoteLine, useAction } from '../../components/admin/AdminPage';
import { useAdminSettings, useLoad } from '../../components/admin/hooks';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from '../../components/ui';

type Action = ReturnType<typeof useAction>;

export default function AdminBilling() {
  return (
    <AdminPage title="Billing" intro="How the paid plan is sold. Prices stay as they are in Stripe; the money itself is under Revenue.">
      <BillingSections />
    </AdminPage>
  );
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function BillingSections() {
  const s = useAdminSettings();
  const setup = useLoad(loadBillingSetup);
  // Here, not in the form: it starts again after each save, and its result line stays.
  const sellAct = useAction();
  const yearlyPriceSet = setup.data ? Boolean(setup.data.setup.yearlyPrice.id) : null;
  return (
    <>
      {!s.settings || s.error ? (
        <Card>
          <Loading error={s.error} />
        </Card>
      ) : (
        // Keyed by what's saved, so the form starts from it again after each save.
        <SellingCard key={JSON.stringify(s.settings.billing)} saved={s.settings.billing} yearlyPriceSet={yearlyPriceSet} reload={s.reload} act={sellAct} />
      )}
      {!setup.data ? (
        <Card>
          <H2>Promotion codes</H2>
          <Loading error={setup.error} />
        </Card>
      ) : (
        <>
          <PromoCodesCard data={setup.data} promoOn={s.settings?.billing.promoCodes ?? false} reload={setup.reload} />
          <SetupCard data={setup.data} />
        </>
      )}
    </>
  );
}

// ---------- Selling the plan ----------

function SellingCard({ saved, yearlyPriceSet, reload, act }: { saved: BillingSettings; yearlyPriceSet: boolean | null; reload: () => void; act: Action }) {
  const C = useColors();
  const [monthly, setMonthly] = useState(saved.monthly);
  const [yearly, setYearly] = useState(saved.yearly);
  const [preferred, setPreferred] = useState(saved.preferred);
  const [promoCodes, setPromoCodes] = useState(saved.promoCodes);
  const [grace, setGrace] = useState(String(saved.graceDays));

  const graceOk = checkWhole(grace, GRACE_DAYS_RANGE);
  const next: BillingSettings = { monthly, yearly, preferred, promoCodes, graceDays: graceOk.ok ? graceOk.value : saved.graceDays };
  const changed = JSON.stringify(next) !== JSON.stringify(saved) || !graceOk.ok;
  const offer = offeredPlans(next, yearlyPriceSet ?? false);
  const offerWords =
    yearlyPriceSet === null
      ? '…'
      : offer.monthly && offer.yearly
        ? `monthly and yearly, with ${offer.preferred} picked first`
        : offer.yearly
          ? 'yearly only'
          : 'monthly only';

  const save = () =>
    act.run(async () => {
      if (!graceOk.ok) throw new Error(`Grace period: ${graceOk.error}`);
      await saveSetting(ADMIN_SETTING_KEYS.billing, next);
      reload();
      return 'Saved. Checkout and the Plan screen follow it within a minute.';
    });

  return (
    <Card>
      <H2>Selling the plan</H2>
      <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Plans on sale</Text>
      <Row style={{ flexWrap: 'wrap' }}>
        <Chip label={monthly ? '✓ Monthly' : 'Monthly: off'} active={monthly} onPress={() => setMonthly(!monthly)} />
        <Chip label={yearly ? '✓ Yearly' : 'Yearly: off'} active={yearly} onPress={() => setYearly(!yearly)} />
      </Row>
      {yearlyPriceSet === false ? (
        <Muted>Yearly needs STRIPE_PRICE_ID_YEARLY on Netlify (a yearly price in Stripe), so only monthly is sold for now.</Muted>
      ) : null}
      {monthly && yearly && yearlyPriceSet ? (
        <>
          <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Picked first on the Plan screen</Text>
          <Row style={{ flexWrap: 'wrap' }}>
            <Chip label="Monthly" active={preferred === 'monthly'} onPress={() => setPreferred('monthly')} />
            <Chip label="Yearly" active={preferred === 'yearly'} onPress={() => setPreferred('yearly')} />
          </Row>
        </>
      ) : null}
      <Muted>The Plan screen will offer: {offerWords}. If both are off, monthly stays on so there&apos;s always something to buy.</Muted>

      <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Promotion codes at checkout</Text>
      <Row style={{ flexWrap: 'wrap' }}>
        <Chip label="On" active={promoCodes} onPress={() => setPromoCodes(true)} />
        <Chip label="Off" active={!promoCodes} onPress={() => setPromoCodes(false)} />
      </Row>
      <Muted>On: Stripe&apos;s checkout page shows an &ldquo;Add promotion code&rdquo; box. Make the codes below.</Muted>

      <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Grace after a failed payment</Text>
      <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Input value={grace} onChangeText={setGrace} keyboardType="number-pad" style={{ width: 90 }} accessibilityLabel="Grace period in days" />
        <Muted>{graceOk.ok ? `day${graceOk.value === 1 ? '' : 's'} (0 to ${GRACE_DAYS_RANGE.max})` : graceOk.error}</Muted>
      </Row>
      <Muted>
        How long people keep the paid plan when a renewal payment fails, while Stripe retries the card. 0 = back to free straight away. It applies to
        payments that fail from now on. When Stripe gives up depends on its retry settings (Stripe → Billing → Revenue recovery).
      </Muted>
      <Button label={act.busy ? 'Saving…' : 'Save'} onPress={save} disabled={act.busy || !changed} />
      <NoteLine note={act.note} />
    </Card>
  );
}

// ---------- Promotion codes ----------

function PromoCodesCard({ data, promoOn, reload }: { data: BillingSetup; promoOn: boolean; reload: () => void }) {
  const C = useColors();
  const [now] = useState(() => Date.now());
  const toggle = useAction();
  const rows = data.promoCodes.value;
  const flip = (p: PromoCodeRow) =>
    toggle.run(async () => {
      await setPromoCodeActive(p.id, !p.active);
      reload();
      return `${p.code} is ${p.active ? 'off' : 'on'}.`;
    });

  return (
    <Card>
      <H2>Promotion codes</H2>
      <Muted>
        Discounts people type at checkout. They&apos;re made in Stripe, so they also show there. Turning a code off stops new people using it; anyone
        who already used it keeps their discount.
      </Muted>
      {!promoOn ? <Text style={{ color: C.danger }}>Promotion codes at checkout are off, so nobody can use these until you turn that on above.</Text> : null}
      {!rows ? (
        <Muted>{data.promoCodes.note ?? 'Not available right now.'}</Muted>
      ) : rows.length === 0 ? (
        <Muted>No codes yet.</Muted>
      ) : (
        rows.map((p) => (
          <View key={p.id} style={{ gap: 4, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
            <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }} selectable>
                {p.code}
              </Text>
              <Text style={{ color: p.active ? C.primary : C.muted, fontSize: 14 }}>{p.active ? '✓ On' : '✕ Off'}</Text>
            </Row>
            <Text style={{ color: C.text, fontSize: 14 }}>{promoOffer(p)}</Text>
            <Muted>{promoLimits(p, now)}</Muted>
            <Row style={{ flexWrap: 'wrap' }}>
              <Button label={p.active ? 'Turn off' : 'Turn on'} kind={p.active ? 'danger' : 'secondary'} onPress={() => flip(p)} disabled={toggle.busy} />
              <Button label="Open in Stripe" kind="secondary" onPress={() => Linking.openURL(p.link)} />
            </Row>
          </View>
        ))
      )}
      <NoteLine note={toggle.note} />
      <NewPromoForm currency={data.setup.monthlyPrice.price?.currency ?? null} onMade={reload} />
    </Card>
  );
}

function NewPromoForm({ currency, onMade }: { currency: string | null; onMade: () => void }) {
  const C = useColors();
  const [f, setF] = useState<PromoForm>(EMPTY_PROMO_FORM);
  const act = useAction();
  const set = (patch: Partial<PromoForm>) => setF((old) => ({ ...old, ...patch }));
  const req = promoRequest(f);
  const unit = f.kind === 'percent' ? '%' : (currency?.toUpperCase() ?? '');

  const make = () =>
    act.run(async () => {
      if (!req.ok) throw new Error(req.error);
      const made = await createPromoCode(req.body);
      setF(EMPTY_PROMO_FORM);
      onMade();
      return `Made ${made.code}: ${promoOffer(made)}.`;
    });

  return (
    <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 12 }}>
      <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>New code</Text>
      <Input
        value={f.code}
        onChangeText={(code) => set({ code })}
        placeholder="Code, e.g. WELCOME20"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={40}
        accessibilityLabel="Promotion code"
      />
      <Row style={{ flexWrap: 'wrap' }}>
        <Chip label="% off" active={f.kind === 'percent'} onPress={() => set({ kind: 'percent' })} />
        <Chip label={`Amount off${currency ? ` (${currency.toUpperCase()})` : ''}`} active={f.kind === 'amount'} onPress={() => set({ kind: 'amount' })} />
      </Row>
      <Row style={{ alignItems: 'center' }}>
        <Input
          value={f.value}
          onChangeText={(value) => set({ value })}
          keyboardType="decimal-pad"
          placeholder={f.kind === 'percent' ? '20' : '5'}
          style={{ width: 110 }}
          accessibilityLabel={f.kind === 'percent' ? 'Percent off' : 'Amount off'}
        />
        <Muted>{unit}</Muted>
      </Row>
      <Row style={{ flexWrap: 'wrap' }}>
        <Chip label="First payment only" active={f.duration === 'once'} onPress={() => set({ duration: 'once' })} />
        <Chip label="For some months" active={f.duration === 'repeating'} onPress={() => set({ duration: 'repeating' })} />
        <Chip label="Every payment" active={f.duration === 'forever'} onPress={() => set({ duration: 'forever' })} />
      </Row>
      {f.duration === 'repeating' ? (
        <Row style={{ alignItems: 'center' }}>
          <Input value={f.months} onChangeText={(months) => set({ months })} keyboardType="number-pad" style={{ width: 90 }} accessibilityLabel="Months" />
          <Muted>months (1 to 36)</Muted>
        </Row>
      ) : null}
      <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Input
          value={f.maxUses}
          onChangeText={(maxUses) => set({ maxUses })}
          keyboardType="number-pad"
          placeholder="No limit"
          style={{ width: 110 }}
          accessibilityLabel="Most uses"
        />
        <Muted>uses at most</Muted>
        <Input
          value={f.expiresInDays}
          onChangeText={(expiresInDays) => set({ expiresInDays })}
          keyboardType="number-pad"
          placeholder="Never"
          style={{ width: 110 }}
          accessibilityLabel="Expires in days"
        />
        <Muted>days until it expires</Muted>
      </Row>
      <Row style={{ flexWrap: 'wrap' }}>
        <Chip label={f.firstTimeOnly ? '✓ First-time customers only' : 'Anyone can use it'} active={f.firstTimeOnly} onPress={() => set({ firstTimeOnly: !f.firstTimeOnly })} />
      </Row>
      {f.code.trim() || f.value.trim() ? <Muted>{req.ok ? `Makes ${String(req.body.code)}: ${previewOffer(f, currency)}.` : req.error}</Muted> : null}
      <Button label={act.busy ? 'Making…' : 'Make code'} onPress={make} disabled={act.busy || !req.ok} />
      <NoteLine note={act.note} />
    </View>
  );
}

/** The new code's offer in words, before Stripe has it. */
function previewOffer(f: PromoForm, currency: string | null): string {
  const value = Number(f.value.trim().replace(',', '.'));
  return promoOffer({
    percentOff: f.kind === 'percent' ? value : null,
    amountOff: f.kind === 'amount' && currency ? toMinor(value, currency) : null,
    currency,
    duration: f.duration,
    months: f.duration === 'repeating' ? Number(f.months) : null,
  });
}

// ---------- The Stripe setup ----------

const INTERVAL_WORDS: Record<PriceInfo['interval'], string> = { day: 'day', week: 'week', month: 'month', year: 'year' };

function priceWords(c: PriceCheck): string {
  if (!c.id) return 'Not set';
  if (!c.price) return `${c.id}${c.note ? ` · ${c.note}` : ''}`;
  const p = c.price;
  const every = p.intervalCount > 1 ? `every ${p.intervalCount} ${INTERVAL_WORDS[p.interval]}s` : `a ${INTERVAL_WORDS[p.interval]}`;
  return `${formatMinor(p.amount, p.currency)} ${every} · ${c.id}${c.active === false ? ' · ARCHIVED in Stripe, so checkout will fail' : ''}`;
}

const dashboard = (mode: StripeMode | null) => `https://dashboard.stripe.com/${mode === 'test' ? 'test/' : ''}dashboard`;

function SetupCard({ data }: { data: BillingSetup }) {
  const C = useColors();
  const s = data.setup;
  const w = s.webhook;
  const webhookWords = w.value
    ? `${w.value.enabled ? '✓ On' : '✕ Turned off in Stripe'} · ${w.value.url}`
    : (w.note ?? `✕ Not found: add an endpoint in Stripe → Developers → Webhooks for ${s.webhookUrl ?? 'https://<your site>/api/billing/webhook'}`);
  const missing = w.value?.missingEvents ?? [];
  const problems = [
    !s.secretKey.set && 'STRIPE_SECRET_KEY isn’t set',
    !s.webhookSecret && 'STRIPE_WEBHOOK_SECRET isn’t set',
    !s.monthlyPrice.id && 'STRIPE_PRICE_ID isn’t set',
    s.monthlyPrice.active === false && 'the monthly price is archived',
    s.yearlyPrice.active === false && 'the yearly price is archived',
    s.secretKey.set && w.value === null && !w.note && 'no webhook sends to this site',
    w.value && !w.value.enabled && 'the webhook is turned off in Stripe',
    missing.length > 0 && `the webhook doesn’t send ${missing.join(', ')}`,
  ].filter(Boolean) as string[];

  return (
    <Card>
      <H2>Stripe setup</H2>
      <Text style={{ color: problems.length ? C.danger : C.primary, fontWeight: '700' }}>
        {problems.length ? `Needs attention: ${problems.join('; ')}.` : '✓ Everything payments need is set.'}
      </Text>
      <Field label="Stripe key">{s.secretKey.set ? `✓ Set · ${s.secretKey.mode === 'test' ? 'test mode' : s.secretKey.mode === 'live' ? 'live mode' : 'mode unknown'}` : '✕ Not set'}</Field>
      <Field label="Webhook signing secret">{s.webhookSecret ? '✓ Set' : '✕ Not set'}</Field>
      <Field label="Monthly price">{priceWords(s.monthlyPrice)}</Field>
      <Field label="Yearly price">{priceWords(s.yearlyPrice)}</Field>
      <Field label="Webhook">{webhookWords}</Field>
      {w.value ? <Field label="Webhook events">{missing.length ? `✕ Missing: ${missing.join(', ')}` : '✓ Every event the app needs'}</Field> : null}
      <Field label="Trial on Netlify">
        {s.trialEnvDays ? `${s.trialEnvDays} days` : 'none'} (STRIPE_TRIAL_DAYS; a trial saved under Plans & limits wins)
      </Field>
      <Muted>
        Keys live in Netlify → Project configuration → Environment variables. This page only says whether each one is set; it never shows a key. To
        change a price, make a new price in Stripe and put its id in STRIPE_PRICE_ID (or STRIPE_PRICE_ID_YEARLY), then redeploy.
      </Muted>
      <Button label="Open the Stripe dashboard" kind="secondary" onPress={() => Linking.openURL(dashboard(data.mode))} />
    </Card>
  );
}
