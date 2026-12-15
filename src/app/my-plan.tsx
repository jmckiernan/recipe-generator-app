// Your plan: Free, Individual or Family, this period's use against your
// allowances (shared by the household on Family), what Individual and Family
// add, and Upgrade (Stripe Checkout) or Manage subscription (Stripe Customer Portal).
//
// Upgrade and Manage are on the web only. The App Store and Google Play don't
// allow selling a digital subscription in the app through another payment
// system, so phones just show the plan and usage.

import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { Link, useLocalSearchParams } from 'expo-router';
import { useAppData } from '../state';
import { getSupabase } from '../sync/supabase';
import { billingLink, loadBillingOptions, loadPlanData, type PlanData } from '../sync/billing';
import {
  type BillingOptions,
  type BillingPeriod,
  checkoutReturnMessage,
  chosenPeriod,
  currentPlan,
  FAMILY_MAX_PEOPLE,
  type FamilyInfo,
  formatPrice,
  isPaidPlan,
  paidPerks,
  type PlanLimitRow,
  priceLabel,
  pricesFor,
  savingsFor,
  summarizePlan,
  type Tier,
  upgradeLabel,
  type UsageLine,
} from '../domain/plan';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../components/ui';
import { Page } from '../components/layout';
import { bonusLine, longDate, type InviteInfo } from '../domain/referral';
import { latestRedeemOutcome, loadInvite, onRedeemOutcome } from '../sync/referral';
import { InviteFriendCard } from '../components/InviteFriendCard';
import { featureName, paidFeatures } from '../domain/features';
import { upgradeNoteText } from '../domain/content';
import { notePlan } from '../sync/usePlan';
import { useT } from '../i18n/LanguageProvider';

const PRICE = priceLabel(process.env.EXPO_PUBLIC_PAID_PLAN_PRICE);
const PRICE_YEARLY = priceLabel(process.env.EXPO_PUBLIC_PAID_PLAN_PRICE_YEARLY);
// Fallback labels for the Family plan, if Stripe's prices can't be read.
const FAMILY_PRICE = priceLabel(process.env.EXPO_PUBLIC_FAMILY_PLAN_PRICE);
const FAMILY_PRICE_YEARLY = priceLabel(process.env.EXPO_PUBLIC_FAMILY_PLAN_PRICE_YEARLY);
const LABELS: Record<Tier, { monthly?: string; yearly?: string }> = {
  individual: { monthly: PRICE, yearly: PRICE_YEARLY },
  family: { monthly: FAMILY_PRICE, yearly: FAMILY_PRICE_YEARLY },
};
const WEB = Platform.OS === 'web';

export default function PlanScreen() {
  const C = useColors();
  const { household: hh } = useAppData();
  const { t } = useT();
  const params = useLocalSearchParams<{ checkout?: string }>();
  const returned = checkoutReturnMessage(params.checkout);
  const userId = hh.session?.user.id;
  const [data, setData] = useState<PlanData>();
  const [loadError, setLoadError] = useState<string>();
  const [tick, setTick] = useState(0);
  // Invite a friend (null until migration 0012 has been run: the card stays hidden).
  const [invite, setInvite] = useState<InviteInfo | null>(null);
  const [inviteNote, setInviteNote] = useState(latestRedeemOutcome());
  useEffect(() => onRedeemOutcome(setInviteNote), []);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    loadInvite().then((i) => live && setInvite(i));
    return () => {
      live = false;
    };
  }, [userId, inviteNote]);

  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !userId) return;
    let live = true;
    loadPlanData(sb, userId)
      .then((d) => {
        // Just upgraded (or joined a Family plan): unlock paid features everywhere now, not in a few minutes.
        const plan = d.myPlan?.plan ?? currentPlan(d.plan, d.bonusUntil, new Date(), d.giftUntil);
        if (isPaidPlan(plan)) notePlan(userId, plan);
        if (!live) return;
        setData(d);
        setLoadError(undefined);
      })
      .catch((e: unknown) => live && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
    // inviteNote: an invite applied after sign-in (InviteRedeemer) can land after this
    // loaded; its free week changes the plan, so load it again.
  }, [userId, tick, inviteNote]);

  // Back from Checkout: the webhook may land a few seconds after us, so check again.
  useEffect(() => {
    if (params.checkout !== 'success' || !userId) return;
    const timers = [3_000, 8_000, 20_000].map((ms) => setTimeout(() => setTick((t) => t + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, [params.checkout, userId]);

  return (
    <Page title={t('account.plan.title')} subtitle={t('account.plan.subtitle')} maxWidth={720}>
      {returned && (
        <Card style={{ borderColor: returned.tone === 'ok' ? C.primary : C.border, borderWidth: 1 }}>
          <Text style={{ color: C.text, fontSize: 16 }}>{returned.text}</Text>
        </Card>
      )}
      {inviteNote?.message && (
        <Card style={{ borderColor: inviteNote.ok ? C.primary : C.border, borderWidth: 1 }}>
          <Text style={{ color: C.text, fontSize: 16 }}>{inviteNote.message}</Text>
        </Card>
      )}
      {!hh.configured ? (
        <Card>
          <H2>{t('account.household.notSetUp')}</H2>
          <Muted>{t('account.plan.needsSupabase')}</Muted>
        </Card>
      ) : !userId ? (
        <Card>
          <H2>{t('account.plan.signInTitle')}</H2>
          <Muted>{t('account.plan.signInHint')}</Muted>
          <Link href="/household" asChild>
            <Pressable accessibilityRole="link">
              <Text style={{ color: C.primary, fontWeight: '600' }}>{t('account.plan.signInLink')}</Text>
            </Pressable>
          </Link>
        </Card>
      ) : !data ? (
        <Card>{loadError ? <Text style={{ color: C.danger }}>{t('account.plan.loadError', { error: loadError })}</Text> : <ActivityIndicator color={C.primary} />}</Card>
      ) : (
        <PlanDetails data={data} bonusUntil={data.bonusUntil ?? invite?.bonusUntil ?? null} />
      )}
      {userId && invite && <InviteFriendCard info={invite} />}
    </Page>
  );
}

function PlanDetails({ data, bonusUntil }: { data: PlanData; bonusUntil: string | null }) {
  const { t } = useT();
  const C = useColors();
  const { appSettings } = useAppData();
  // What paid adds besides more room: the features the admin made paid-only (and hasn't switched off or kept for testers).
  const paidOnly = paidFeatures(appSettings.featureAccess)
    .filter((id) => appSettings.featureSwitches[id] === 'on')
    .map((id) => t('account.features.perkOnly', { feature: featureName(id) }));
  const now = new Date();
  const summary = summarizePlan({ ...data, now, bonusUntil });
  const paid = isPaidPlan(summary.plan);
  const bonus = bonusLine(bonusUntil, now);
  const title = summary.plan === 'family' ? t('account.plan.familyPlan') : paid ? t('account.plan.paidPlan') : t('account.plan.freePlan');
  const badge = summary.trialing
    ? t('account.plan.badgeTrial')
    : summary.onGift
      ? t('account.plan.badgeGift')
      : summary.onBonus
        ? t('account.plan.badgeFreeWeek')
        : t('account.plan.badgeActive');
  // Paid only through a gift or an invite, with nothing in Stripe: show what paying adds.
  const freeTimeOnly = (summary.onBonus || summary.onGift) && !summary.canManage;
  return (
    <>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>{title}</H2>
          {paid && <Text style={{ color: C.primary, fontWeight: '700' }}>{badge}</Text>}
        </Row>
        {summary.family && <FamilyNote family={summary.family} />}
        {summary.billingNote && <Muted>{summary.billingNote}</Muted>}
        {summary.giftUntil && <Muted>{t('account.plan.giftLine', { date: longDate(summary.giftUntil) })}</Muted>}
        {bonus && <Muted>{bonus}</Muted>}
        <Muted>{t('account.plan.todayUse')}</Muted>
        {summary.usage.map((u) => (
          <UsageBar key={u.kind} line={u} />
        ))}
      </Card>
      {/* Covered by someone else's Family plan: nothing to buy or manage here. */}
      {summary.coveredByHousehold ? null : paid && !freeTimeOnly ? (
        <ManageCard canManage={summary.canManage} />
      ) : (
        <UpgradeCard limits={data.limits} paidOnly={paidOnly} />
      )}
    </>
  );
}

/** Who pays for the Family plan, and how many people it covers. */
function FamilyNote({ family: f }: { family: FamilyInfo }) {
  const { t } = useT();
  return (
    <>
      <Muted>
        {f.isPayer
          ? t('account.plan.family.payer', { people: f.people, max: f.maxPeople })
          : f.payerName
            ? t('account.plan.family.coveredBy', { name: f.payerName })
            : t('account.plan.family.coveredBySomeone')}
      </Muted>
      {!f.isPayer && <Muted>{t('account.plan.family.shared', { people: f.people, max: f.maxPeople })}</Muted>}
      {f.isPayer && f.people < f.maxPeople && <Muted>{t('account.plan.family.inviteMore', { max: f.maxPeople })}</Muted>}
    </>
  );
}

function UsageBar({ line }: { line: UsageLine }) {
  const { t } = useT();
  const C = useColors();
  const pct = line.limit > 0 ? Math.min(1, line.used / line.limit) : 0;
  const full = line.limit > 0 && line.used >= line.limit;
  return (
    <View
      style={{ gap: 4, paddingVertical: 4 }}
      accessibilityLabel={t(line.period === 'month' ? 'account.plan.usageA11yMonth' : 'account.plan.usageA11y', { label: line.label, used: line.used, limit: line.limit })}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ color: C.text, fontSize: 15 }}>{line.label}</Text>
        <Text style={{ color: full ? C.danger : C.muted, fontSize: 15 }}>
          {t(line.period === 'month' ? 'account.plan.usageMonth' : 'account.plan.usage', { used: line.used, limit: line.limit })}
        </Text>
      </Row>
      <View style={{ height: 8, borderRadius: 4, backgroundColor: C.border, overflow: 'hidden' }}>
        <View style={{ width: `${pct * 100}%`, height: '100%', backgroundColor: full ? C.danger : C.primary }} />
      </View>
    </View>
  );
}

function usePaymentLink() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  async function go(action: 'checkout' | 'portal', period?: BillingPeriod, tier?: Tier) {
    setBusy(true);
    setError(undefined);
    try {
      const url = await billingLink(action, period, tier);
      // Leave the app for Stripe's page; it sends you back to /my-plan.
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return { busy, error, go };
}

function UpgradeCard({ limits, paidOnly }: { limits: PlanLimitRow[]; paidOnly: string[] }) {
  const { t, lang } = useT();
  const C = useColors();
  // The admin's line for this card (Admin → Content), e.g. a sale.
  const note = upgradeNoteText(useAppData().appSettings.upgradeNote, lang);
  const { busy, error, go } = usePaymentLink();
  // Which plans and periods exist and whether a trial applies come from the server
  // (its env vars and your billing history). Until it answers, offer Individual
  // monthly with no trial.
  const [opts, setOpts] = useState<BillingOptions>();
  const [period, setPeriod] = useState<BillingPeriod | null>(null);
  const [tier, setTier] = useState<Tier>('individual');
  useEffect(() => {
    if (!WEB) return;
    let live = true;
    loadBillingOptions().then((o) => live && o && setOpts(o));
    return () => {
      live = false;
    };
  }, []);

  // A plan is on offer when either of its periods is (Admin → Billing can turn Family or a period off).
  const familyOffered = Boolean(opts?.family?.monthly.available || opts?.family?.yearly.available);
  const chosenTier: Tier = familyOffered ? tier : 'individual';
  const prices = pricesFor(opts, chosenTier);
  const labels = LABELS[chosenTier];
  // Both period chips only when both are on offer for this plan.
  const both = Boolean(prices?.yearly.available) && prices?.monthly.available !== false;
  const chosen = chosenPeriod(prices, period);
  const trialDays = opts?.trialDays ?? 0;
  const savings = both ? savingsFor(prices, labels.monthly, labels.yearly) : null;
  const priceText =
    chosen === 'yearly'
      ? (prices?.yearly.price ? formatPrice(prices.yearly.price) : labels.yearly)
      : (prices?.monthly.price ? formatPrice(prices.monthly.price) : labels.monthly);
  const perks = [...paidPerks(limits, chosenTier), ...paidOnly];

  return (
    <Card>
      <H2>{t('account.plan.goPaid')}{priceText ? ` · ${priceText}` : ''}</H2>
      {WEB && familyOffered && (
        <Row style={{ flexWrap: 'wrap' }}>
          <Chip label={t('account.plan.tierIndividual')} active={chosenTier === 'individual'} onPress={() => setTier('individual')} />
          <Chip label={t('account.plan.tierFamily', { count: FAMILY_MAX_PEOPLE })} active={chosenTier === 'family'} onPress={() => setTier('family')} />
        </Row>
      )}
      {WEB && both && (
        <Row style={{ flexWrap: 'wrap' }}>
          <Chip label={t('account.plan.monthly')} active={chosen === 'monthly'} onPress={() => setPeriod('monthly')} />
          <Chip label={savings ? `${t('account.plan.yearly')} · ${savings}` : t('account.plan.yearly')} active={chosen === 'yearly'} onPress={() => setPeriod('yearly')} />
        </Row>
      )}
      <Muted>{chosenTier === 'family' ? t('account.plan.familyRoom', { count: FAMILY_MAX_PEOPLE }) : t('account.plan.moreRoom')}</Muted>
      {perks.map((p) => (
        <Text key={p} style={{ color: C.text, fontSize: 15 }}>
          • {p}
        </Text>
      ))}
      {note ? (
        <Text testID="upgrade-note" style={{ color: C.primary, fontSize: 15, fontWeight: '600' }}>
          {note}
        </Text>
      ) : null}
      {WEB ? (
        <>
          <Button
            label={busy ? t('account.plan.openingCheckout') : upgradeLabel(trialDays, chosen, chosenTier)}
            disabled={busy}
            onPress={() => go('checkout', chosen, chosenTier)}
          />
          <Muted>
            {trialDays > 0
              ? t('account.plan.trialTerms', { days: trialDays, price: priceText ?? t('account.plan.thePlanPrice') })
              : t('account.plan.secureCheckout')}
          </Muted>
        </>
      ) : (
        <Muted>{t('account.plan.notInApp')}</Muted>
      )}
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
    </Card>
  );
}

function ManageCard({ canManage }: { canManage: boolean }) {
  const { t } = useT();
  const C = useColors();
  const { busy, error, go } = usePaymentLink();
  if (!canManage) {
    return (
      <Card>
        <Muted>{t('account.plan.setUpForYou')}</Muted>
      </Card>
    );
  }
  return (
    <Card>
      <H2>{t('account.plan.subscription')}</H2>
      {WEB ? (
        <>
          <Muted>{t('account.plan.manageHint')}</Muted>
          <Button label={busy ? t('account.plan.opening') : t('account.plan.manage')} kind="secondary" disabled={busy} onPress={() => go('portal')} />
        </>
      ) : (
        <Muted>{t('account.plan.manageOnWeb')}</Muted>

      )}
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
    </Card>
  );
}
