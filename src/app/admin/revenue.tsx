// Admin → Revenue: money and subscriptions, straight from Stripe (GET /api/admin/revenue,
// server/adminBilling.ts). Monthly recurring revenue, who is paying, trials, churn,
// money collected by month, payments that failed and who is set to cancel.
// Read only: refunds, cancelling and card changes happen in Stripe.

import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import {
  type Cancelling,
  churnLine,
  type Collected,
  type FailedPayment,
  failedLine,
  formatMoney,
  mainCurrency,
  monthLabel,
  type Revenue,
  type RevenueNumbers,
  scaleMoney,
  shortDay,
  trialLine,
} from '../../domain/adminBilling';
import { loadRevenue } from '../../sync/adminBilling';
import { Tile } from '../../components/AdminStats';
import { AdminPage, Loading } from '../../components/admin/AdminPage';
import { useLoad } from '../../components/admin/hooks';
import { Button, Card, H2, Muted, Row, useColors } from '../../components/ui';

export default function AdminRevenue() {
  return (
    <AdminPage title="Revenue" intro="Straight from Stripe. Prices, refunds and cancelling are done in Stripe; what's sold and promotion codes are under Billing.">
      <RevenueSections />
    </AdminPage>
  );
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function RevenueSections() {
  // After "Refresh", ask the server to skip its 2-minute copy.
  const [fresh, setFresh] = useState(false);
  const { data, error, loading, reload } = useLoad(() => loadRevenue(fresh));
  const refresh = () => {
    setFresh(true);
    reload();
  };

  if (!data) {
    return (
      <Card>
        <Loading error={error} />
      </Card>
    );
  }
  // While refreshing, the last numbers stay, dimmed.
  return (
    <View style={{ gap: 16, opacity: loading ? 0.5 : 1 }}>
      {error ? <Loading error={error} /> : null}
      <Headline r={data} refresh={refresh} busy={loading} />
      {data.numbers.value ? <Last30 n={data.numbers.value} collected={data.collected} /> : null}
      {data.collected.value ? <ByMonth c={data.collected.value} /> : <NoteCard title="Collected by month" note={data.collected.note} />}
      <FailedCard m={data.failed} />
      <CancellingCard m={data.cancelling} />
      {data.truncated ? <Muted>Stripe had more records than this page reads at once, so the oldest ones aren&apos;t counted.</Muted> : null}
    </View>
  );
}

function NoteCard({ title, note }: { title: string; note?: string }) {
  return (
    <Card>
      <H2>{title}</H2>
      <Muted>{note ?? 'Not available right now.'}</Muted>
    </Card>
  );
}

function Headline({ r, refresh, busy }: { r: Revenue; refresh: () => void; busy: boolean }) {
  const C = useColors();
  const n = r.numbers.value;
  const asOf = new Date(r.generatedAt).toLocaleTimeString('en-US', { timeStyle: 'short' });
  return (
    <Card>
      {r.mode === 'test' ? (
        <Text style={{ color: C.danger, fontWeight: '700' }}>Test mode: Stripe is using a test key, so these are test payments, not real money.</Text>
      ) : null}
      <Text style={{ color: C.muted, fontSize: 14 }}>Monthly recurring revenue</Text>
      {n ? (
        <>
          <Text style={{ color: C.text, fontSize: 44, fontWeight: '600' }} accessibilityLabel={`Monthly recurring revenue ${formatMoney(n.mrr)}`}>
            {formatMoney(n.mrr, true)}
          </Text>
          <Muted>
            ≈ {formatMoney(scaleMoney(n.mrr, 12), true)} a year. Active and past-due subscriptions after discounts; yearly plans count as a twelfth a month;
            free trials count once they pay.
          </Muted>
          <Row style={{ flexWrap: 'wrap', alignItems: 'stretch' }}>
            <Tile label="Paying" value={String(n.paying)} sub="active subscriptions" />
            <Tile label="On a free trial" value={String(n.trialing)} sub="not paying yet" />
            <Tile label="Payment trouble" value={String(n.pastDue + n.unpaid)} sub={`${n.pastDue} retrying · ${n.unpaid} unpaid`} />
            <Tile label="Set to cancel" value={String(n.cancelling)} sub="still running until their date" />
          </Row>
          <Muted>
            By plan, counting trials and payment trouble: {n.plans.monthly} monthly, {n.plans.yearly} yearly
            {n.plans.other ? `, ${n.plans.other} other` : ''}
            {n.family ? ` (${n.family} of them on the Family plan)` : ''}.
          </Muted>
        </>
      ) : (
        <Muted>{r.numbers.note ?? 'Not available right now.'}</Muted>
      )}
      <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Muted>As of {asOf} (kept for {Math.round(r.cacheSeconds / 60)} minutes).</Muted>
        <Button label={busy ? 'Refreshing…' : 'Refresh'} kind="secondary" onPress={refresh} disabled={busy} />
      </Row>
    </Card>
  );
}

function Last30({ n, collected }: { n: RevenueNumbers; collected: Revenue['collected'] }) {
  const c = collected.value;
  return (
    <Card>
      <H2>Last 30 days</H2>
      <Row style={{ flexWrap: 'wrap', alignItems: 'stretch' }}>
        <Tile label="Collected" value={c ? formatMoney(c.last30, true) : undefined} sub={c ? `${formatMoney(c.refunded30)} refunded` : collected.note} />
        <Tile label="New subscriptions" value={String(n.last30.started)} sub={`${n.last30.trialsStarted} started a free trial`} />
        <Tile label="Ended" value={String(n.last30.ended)} sub="subscriptions that stopped" />
      </Row>
      <Muted>{churnLine(n.churn)}</Muted>
      <Muted>{trialLine(n.trials90)}</Muted>
    </Card>
  );
}

/** Money collected each month: a table, with a thin bar per month for the main currency. */
function ByMonth({ c }: { c: Collected }) {
  const C = useColors();
  const main = mainCurrency(c.byMonth.map((m) => m.amount));
  const top = Math.max(1, ...c.byMonth.map((m) => (main ? (m.amount[main] ?? 0) : 0)));
  const otherCurrencies = c.byMonth.some((m) => Object.keys(m.amount).some((k) => k !== main && m.amount[k]));
  return (
    <Card>
      <H2>Collected by month</H2>
      <Muted>Paid invoices, by the month they were paid (UTC). Refunds aren&apos;t taken off.</Muted>
      <View style={{ gap: 6 }}>
        {c.byMonth.map((m) => {
          const v = main ? (m.amount[main] ?? 0) : 0;
          return (
            <View
              key={m.month}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
              accessible
              accessibilityLabel={`${monthLabel(m.month)}: ${formatMoney(m.amount)}`}
            >
              <Text style={{ color: C.muted, fontSize: 14, width: 76 }}>{monthLabel(m.month)}</Text>
              <View style={{ flex: 1, height: 8, justifyContent: 'center' }}>
                {v > 0 ? <View style={{ width: `${Math.max(1, (v / top) * 100)}%`, height: 8, borderRadius: 4, backgroundColor: C.primary }} /> : null}
              </View>
              <Text style={{ color: C.text, fontSize: 14, minWidth: 96, textAlign: 'right', fontVariant: ['tabular-nums'] }}>{formatMoney(m.amount)}</Text>
            </View>
          );
        })}
      </View>
      {otherCurrencies && main ? <Muted>Bars show {main.toUpperCase()} only; the amounts include every currency.</Muted> : null}
    </Card>
  );
}

/** Who a row is about: their email, linked to their page in Admin when we know the account. */
function Who({ userId, label }: { userId: string | null; label: string }) {
  const C = useColors();
  if (!userId) return <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{label}</Text>;
  return (
    <Pressable
      onPress={() => router.navigate({ pathname: '/admin/user/[id]', params: { id: userId } })}
      accessibilityRole="link"
      accessibilityLabel={`Open ${label} in Admin`}
    >
      <Text style={{ color: C.primary, fontSize: 15, fontWeight: '600', textDecorationLine: 'underline' }}>{label}</Text>
    </Pressable>
  );
}

function FailedCard({ m }: { m: Revenue['failed'] }) {
  const C = useColors();
  const rows = m.value;
  return (
    <Card>
      <H2>Payments that failed</H2>
      <Muted>
        Renewals Stripe couldn&apos;t charge and is still owed for. Stripe retries the card on its own schedule (Stripe → Billing → Revenue recovery);
        people keep the paid plan for the grace period set under Billing. Reach out if a card keeps failing.
      </Muted>
      {!rows ? (
        <Muted>{m.note ?? 'Not available right now.'}</Muted>
      ) : rows.length === 0 ? (
        <Text style={{ color: C.primary }}>✓ None right now.</Text>
      ) : (
        rows.map((f: FailedPayment) => (
          <View key={f.invoiceId} style={{ gap: 4, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
            <Who userId={f.userId} label={f.email ?? f.name ?? f.customerId ?? 'Unknown customer'} />
            <Text style={{ color: C.text, fontSize: 14 }}>{failedLine(f)}</Text>
            <Row style={{ flexWrap: 'wrap' }}>
              <Button label="Open invoice in Stripe" kind="secondary" onPress={() => Linking.openURL(f.link)} />
              {f.email ? <Button label="Email them" kind="secondary" onPress={() => Linking.openURL(`mailto:${f.email}`)} /> : null}
            </Row>
          </View>
        ))
      )}
    </Card>
  );
}

function CancellingCard({ m }: { m: Revenue['cancelling'] }) {
  const C = useColors();
  const rows = m.value;
  return (
    <Card>
      <H2>Set to cancel</H2>
      <Muted>Subscriptions that will stop at the end of what they paid for. They keep the paid plan until then.</Muted>
      {!rows ? (
        <Muted>{m.note ?? 'Not available right now.'}</Muted>
      ) : rows.length === 0 ? (
        <Muted>Nobody right now.</Muted>
      ) : (
        rows.map((c: Cancelling) => (
          <View key={c.subscriptionId} style={{ gap: 4, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
            <Who userId={c.userId} label={c.email ?? c.customerId ?? 'Unknown customer'} />
            <Text style={{ color: C.text, fontSize: 14 }}>
              Ends {shortDay(c.endsAt)}
              {c.period !== 'other' ? ` · ${c.period}` : ''}
            </Text>
            <Button label="Open in Stripe" kind="secondary" onPress={() => Linking.openURL(c.link)} />
          </View>
        ))
      )}
    </Card>
  );
}

