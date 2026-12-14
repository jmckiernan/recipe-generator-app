// Your plan: free or paid, today's use against the daily limits, what paid adds,
// and Upgrade (Stripe Checkout) or Manage subscription (Stripe Customer Portal).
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
  formatPrice,
  paidPerks,
  priceLabel,
  savingsFor,
  summarizePlan,
  upgradeLabel,
  type UsageLine,
} from '../domain/plan';
import { Button, useColors, Card, Chip, H2, Muted, Row } from '../components/ui';
import { Page } from '../components/layout';
import { bonusLine, type InviteInfo } from '../domain/referral';
import { latestRedeemOutcome, loadInvite, onRedeemOutcome } from '../sync/referral';
import { InviteFriendCard } from '../components/InviteFriendCard';

const PRICE = priceLabel(process.env.EXPO_PUBLIC_PAID_PLAN_PRICE);
const PRICE_YEARLY = priceLabel(process.env.EXPO_PUBLIC_PAID_PLAN_PRICE_YEARLY);
const WEB = Platform.OS === 'web';

export default function PlanScreen() {
  const C = useColors();
  const { household: hh } = useAppData();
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
        if (!live) return;
        setData(d);
        setLoadError(undefined);
      })
      .catch((e: unknown) => live && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [userId, tick]);

  // Back from Checkout: the webhook may land a few seconds after us, so check again.
  useEffect(() => {
    if (params.checkout !== 'success' || !userId) return;
    const timers = [3_000, 8_000, 20_000].map((ms) => setTimeout(() => setTick((t) => t + 1), ms));
    return () => timers.forEach(clearTimeout);
  }, [params.checkout, userId]);

  return (
    <Page title="Your plan" subtitle="Daily limits, and what the paid plan adds" maxWidth={720}>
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
          <H2>Not set up yet</H2>
          <Muted>Plans need Supabase. See the README.</Muted>
        </Card>
      ) : !userId ? (
        <Card>
          <H2>Sign in to see your plan</H2>
          <Muted>Daily limits and the paid plan belong to your account.</Muted>
          <Link href="/household" asChild>
            <Pressable accessibilityRole="link">
              <Text style={{ color: C.primary, fontWeight: '600' }}>Sign in (Household) ›</Text>
            </Pressable>
          </Link>
        </Card>
      ) : !data ? (
        <Card>{loadError ? <Text style={{ color: C.danger }}>Couldn&apos;t load your plan: {loadError}</Text> : <ActivityIndicator color={C.primary} />}</Card>
      ) : (
        <PlanDetails data={data} bonusUntil={invite?.bonusUntil ?? null} />
      )}
      {userId && invite && <InviteFriendCard info={invite} />}
    </Page>
  );
}

function PlanDetails({ data, bonusUntil }: { data: PlanData; bonusUntil: string | null }) {
  const C = useColors();
  const now = new Date();
  const summary = summarizePlan({ ...data, now, bonusUntil });
  const paid = summary.plan === 'paid';
  const bonus = bonusLine(bonusUntil, now);
  return (
    <>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <H2>{paid ? 'Paid plan' : 'Free plan'}</H2>
          {paid && <Text style={{ color: C.primary, fontWeight: '700' }}>{summary.trialing ? '✓ Free trial' : summary.onBonus ? '✓ Free week' : '✓ Active'}</Text>}
        </Row>
        {summary.billingNote && <Muted>{summary.billingNote}</Muted>}
        {bonus && <Muted>{bonus}</Muted>}
        <Muted>Today&apos;s use. Limits reset at midnight UTC.</Muted>
        {summary.usage.map((u) => (
          <UsageBar key={u.kind} line={u} />
        ))}
      </Card>
      {paid && !(summary.onBonus && !summary.canManage) ? <ManageCard canManage={summary.canManage} /> : <UpgradeCard perks={paidPerks(data.limits)} />}
    </>
  );
}

function UsageBar({ line }: { line: UsageLine }) {
  const C = useColors();
  const pct = line.limit > 0 ? Math.min(1, line.used / line.limit) : 0;
  const full = line.limit > 0 && line.used >= line.limit;
  return (
    <View style={{ gap: 4, paddingVertical: 4 }} accessibilityLabel={`${line.label}: ${line.used} of ${line.limit} used today`}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ color: C.text, fontSize: 15 }}>{line.label}</Text>
        <Text style={{ color: full ? C.danger : C.muted, fontSize: 15 }}>
          {line.used} of {line.limit}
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
  async function go(action: 'checkout' | 'portal', period?: BillingPeriod) {
    setBusy(true);
    setError(undefined);
    try {
      const url = await billingLink(action, period);
      // Leave the app for Stripe's page; it sends you back to /my-plan.
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }
  return { busy, error, go };
}

function UpgradeCard({ perks }: { perks: string[] }) {
  const C = useColors();
  const { busy, error, go } = usePaymentLink();
  // Which periods exist and whether a trial applies come from the server (its env
  // vars and your billing history). Until it answers, offer monthly with no trial.
  const [opts, setOpts] = useState<BillingOptions>();
  const [period, setPeriod] = useState<BillingPeriod>('monthly');
  useEffect(() => {
    if (!WEB) return;
    let live = true;
    loadBillingOptions().then((o) => live && o && setOpts(o));
    return () => {
      live = false;
    };
  }, []);

  const yearly = Boolean(opts?.yearly.available);
  const chosen: BillingPeriod = yearly ? period : 'monthly';
  const trialDays = opts?.trialDays ?? 0;
  const savings = yearly ? savingsFor(opts, PRICE, PRICE_YEARLY) : null;
  const priceText =
    chosen === 'yearly'
      ? (opts?.yearly.price ? formatPrice(opts.yearly.price) : PRICE_YEARLY)
      : (opts?.monthly.price ? formatPrice(opts.monthly.price) : PRICE);

  return (
    <Card>
      <H2>Go paid{priceText ? ` · ${priceText}` : ''}</H2>
      {WEB && yearly && (
        <Row style={{ flexWrap: 'wrap' }}>
          <Chip label="Monthly" active={chosen === 'monthly'} onPress={() => setPeriod('monthly')} />
          <Chip label={savings ? `Yearly · ${savings}` : 'Yearly'} active={chosen === 'yearly'} onPress={() => setPeriod('yearly')} />
        </Row>
      )}
      <Muted>More room for AI ideas, receipt reading, and recipe-video searches:</Muted>
      {perks.map((p) => (
        <Text key={p} style={{ color: C.text, fontSize: 15 }}>
          • {p}
        </Text>
      ))}
      {WEB ? (
        <>
          <Button label={busy ? 'Opening checkout…' : upgradeLabel(trialDays, chosen)} disabled={busy} onPress={() => go('checkout', chosen)} />
          <Muted>
            {trialDays > 0
              ? `Free for ${trialDays} days, then ${priceText ?? 'the plan price'}. Card needed; cancel before the trial ends and you won't be charged.`
              : 'Secure checkout by Stripe. Cancel anytime.'}
          </Muted>
        </>
      ) : (
        <Muted>Upgrading isn&apos;t available in the app yet.</Muted>
      )}
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
    </Card>
  );
}

function ManageCard({ canManage }: { canManage: boolean }) {
  const C = useColors();
  const { busy, error, go } = usePaymentLink();
  if (!canManage) {
    return (
      <Card>
        <Muted>Your paid plan was set up for you, so there&apos;s nothing to manage.</Muted>
      </Card>
    );
  }
  return (
    <Card>
      <H2>Subscription</H2>
      {WEB ? (
        <>
          <Muted>Cancel, or update your card, on Stripe&apos;s secure page.</Muted>
          <Button label={busy ? 'Opening…' : 'Manage subscription'} kind="secondary" disabled={busy} onPress={() => go('portal')} />
        </>
      ) : (
        <Muted>Manage your subscription on the FridgeChef website: Taste &amp; settings → Your plan.</Muted>
      )}
      {error && <Text style={{ color: C.danger }}>{error}</Text>}
    </Card>
  );
}
