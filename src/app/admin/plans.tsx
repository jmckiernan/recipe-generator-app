// Admin → Plans & limits: how many AI requests, YouTube searches and recipe-site
// searches each plan gets (plan_limits: a day, or a month for site searches since
// 0014; the database lets only the admin change them, 0016), and how
// long the free trial at checkout is (app_settings trial_days, read by the billing
// function). Prices stay in Stripe.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { DAILY_LIMIT_RANGE, loadPlanLimits, type PlanLimit, savePlanLimit, saveSetting } from '../../sync/adminControls';
import { ADMIN_SETTING_KEYS, checkWhole, TRIAL_DAYS_RANGE } from '../../domain/adminSettings';
import { KIND_LABELS } from '../../domain/adminUsers';
import { AdminPage, Loading, NoteLine, useAction } from '../../components/admin/AdminPage';
import { useAdminSettings, useAdminStats, useLoad } from '../../components/admin/hooks';
import { Button, Card, H2, Input, Muted, Row, useColors } from '../../components/ui';

const PLAN_NAMES: Record<PlanLimit['plan'], string> = { free: 'Free plan', paid: 'Paid plan', family: 'Family plan' };
const cell = (plan: string, kind: string) => `${plan}:${kind}`;

/** The plans to show: Family once 0014_family_plan.sql has added its rows. */
const plansIn = (data: PlanLimit[]): PlanLimit['plan'][] => (data.some((l) => l.plan === 'family') ? ['free', 'paid', 'family'] : ['free', 'paid']);
/** The counted kinds to show: the usual two, plus any other kind with a row (site searches since 0014). */
const kindsIn = (data: PlanLimit[]) => Object.keys(KIND_LABELS).filter((k) => k === 'ai' || k === 'youtube_search' || data.some((l) => l.kind === k));
/** Monthly if any plan's row for it is monthly (0014 makes site searches monthly on every plan). */
const isMonthly = (data: PlanLimit[], kind: string) => data.some((l) => l.kind === kind && l.period === 'month');

type Action = ReturnType<typeof useAction>;

export default function AdminPlans() {
  return (
    <AdminPage title="Plans & limits">
      <LimitsCard />
      <TrialCard />
      <Card>
        <H2>Prices</H2>
        <Muted>
          Prices live in Stripe (STRIPE_PRICE_ID, and STRIPE_PRICE_ID_YEARLY for yearly, in Netlify). The Plan screen reads the amount from Stripe, so
          a new price shows within the hour. Billing shows the current prices, which plans are sold, and promotion codes.
        </Muted>
        <Button label="Open Billing" kind="secondary" onPress={() => router.navigate('/admin/billing')} />
      </Card>
    </AdminPage>
  );
}

// Each form is keyed by what's saved, so its boxes start from that again after a
// save; the result line lives in the card around it so it survives that.

function LimitsCard() {
  const { data, error, reload } = useLoad(loadPlanLimits);
  const act = useAction();
  return (
    <Card>
      <H2>Limits</H2>
      <Muted>
        How many of each someone can use: a day (counts reset at midnight UTC), or a month where it says so (reset on the 1st). 0 means none on that
        plan. Paid covers subscriptions, trials, time you gave and invite weeks. On the Family plan the household shares
        one allowance.
      </Muted>
      {!data || error ? <Loading error={error} /> : <LimitsForm key={JSON.stringify(data)} data={data} reload={reload} act={act} />}
      <NoteLine note={act.note} />
    </Card>
  );
}

function LimitsForm({ data, reload, act }: { data: PlanLimit[]; reload: () => void; act: Action }) {
  const C = useColors();
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(data.map((l) => [cell(l.plan, l.kind), String(l.daily_limit)])));
  const PLANS = plansIn(data);
  const KINDS = kindsIn(data);
  const saved = (plan: string, kind: string) => data.find((l) => l.plan === plan && l.kind === kind)?.daily_limit;
  const changed = PLANS.flatMap((plan) =>
    KINDS.filter((kind) => (typed[cell(plan, kind)] ?? '').trim() !== String(saved(plan, kind) ?? '')).map((kind) => ({ plan, kind })),
  );

  const save = () =>
    act.run(async () => {
      for (const { plan, kind } of changed) {
        const v = checkWhole(typed[cell(plan, kind)] ?? '', DAILY_LIMIT_RANGE);
        if (!v.ok) throw new Error(`${PLAN_NAMES[plan]}, ${KIND_LABELS[kind]}: ${v.error}`);
      }
      for (const { plan, kind } of changed) {
        await savePlanLimit({ plan, kind, daily_limit: Number(typed[cell(plan, kind)].trim()) });
      }
      reload();
      return 'Saved. The server uses the new limits on the next request.';
    });

  return (
    <>
      <Row style={{ alignItems: 'center' }}>
        <Text style={{ flex: 1.4, color: C.muted, fontSize: 13 }} />
        {PLANS.map((p) => (
          <Text key={p} style={{ flex: 1, color: C.muted, fontSize: 13, fontWeight: '600' }}>
            {PLAN_NAMES[p]}
          </Text>
        ))}
      </Row>
      {KINDS.map((kind) => (
        <Row key={kind} style={{ alignItems: 'center' }}>
          <Text style={{ flex: 1.4, color: C.text, fontSize: 15 }}>
            {KIND_LABELS[kind]}
            {isMonthly(data, kind) ? <Text style={{ color: C.muted }}> a month</Text> : <Text style={{ color: C.muted }}> a day</Text>}
          </Text>
          {PLANS.map((plan) => (
            <View key={plan} style={{ flex: 1 }}>
              <Input
                value={typed[cell(plan, kind)] ?? ''}
                onChangeText={(t) => setTyped((v) => ({ ...v, [cell(plan, kind)]: t }))}
                keyboardType="number-pad"
                placeholder="not set"
                accessibilityLabel={`${KIND_LABELS[kind]} ${isMonthly(data, kind) ? 'a month' : 'a day'}, ${PLAN_NAMES[plan]}`}
              />
            </View>
          ))}
        </Row>
      ))}
      <Button label={act.busy ? 'Saving…' : 'Save limits'} onPress={save} disabled={act.busy || changed.length === 0} />
    </>
  );
}

function TrialCard() {
  const { settings, error, reload } = useAdminSettings();
  const { stats } = useAdminStats();
  const act = useAction();
  return (
    <Card>
      <H2>Free trial</H2>
      <Muted>
        Days free before the first payment, for people who&apos;ve never subscribed. Stripe asks for a card up front and charges when the trial ends
        unless they cancel. Changing it only affects new checkouts. 0 = no trial; Stripe allows up to {TRIAL_DAYS_RANGE.max}.
      </Muted>
      {!settings || error ? (
        <Loading error={error} />
      ) : (
        <TrialForm key={String(settings.trialDays)} saved={settings.trialDays} envDays={stats?.serverConfig?.stripeTrialDays} reload={reload} act={act} />
      )}
      <NoteLine note={act.note} />
    </Card>
  );
}

function TrialForm({ saved, envDays, reload, act }: { saved: number | null; envDays?: number; reload: () => void; act: Action }) {
  const C = useColors();
  const [typed, setTyped] = useState(saved === null ? '' : String(saved));

  const envLine =
    envDays === undefined ? 'the STRIPE_TRIAL_DAYS setting in Netlify' : envDays ? `${envDays} days (STRIPE_TRIAL_DAYS in Netlify)` : 'no trial (STRIPE_TRIAL_DAYS isn’t set in Netlify)';
  const now = saved === null ? `Following Netlify: ${envLine}.` : saved === 0 ? 'No free trial (saved here).' : `${saved} days (saved here).`;

  const save = () =>
    act.run(async () => {
      const v = checkWhole(typed, TRIAL_DAYS_RANGE);
      if (!v.ok) throw new Error(v.error);
      await saveSetting(ADMIN_SETTING_KEYS.trialDays, v.value);
      reload();
      return 'Saved. New checkouts use it within a minute.';
    });

  const useNetlify = () =>
    act.run(async () => {
      // Any value that isn't a number of days means "use the Netlify setting" (server/settings.ts).
      await saveSetting(ADMIN_SETTING_KEYS.trialDays, 'netlify');
      reload();
      return 'Saved. Checkout follows the Netlify setting again within a minute.';
    });

  return (
    <>
      <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{now}</Text>
      <Row style={{ alignItems: 'center' }}>
        <Input value={typed} onChangeText={setTyped} keyboardType="number-pad" placeholder="Days" style={{ width: 120 }} accessibilityLabel="Free trial days" />
        <Button label={act.busy ? 'Saving…' : 'Save trial'} onPress={save} disabled={act.busy || typed.trim() === (saved === null ? '' : String(saved))} />
        {saved !== null && <Button label="Use the Netlify setting" kind="secondary" onPress={useNetlify} disabled={act.busy} />}
      </Row>
    </>
  );
}
