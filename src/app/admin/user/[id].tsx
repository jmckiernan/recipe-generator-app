// Admin → People → one account: what you need to help someone (plan and billing,
// usage, invites, household, what admins changed on the account) and the
// fixes: give paid time, end it, reset their limits, make them a tester, block them
// from AI. Every change goes through an admin-only database function that also writes
// the activity log (0016_admin_controls.sql, 0019_admin_accounts.sql). The Payments
// card reads their recent payments from Stripe (GET /api/admin/payments). Deleting the
// account goes through the server (POST /api/admin/delete-account), which also
// cancels their Stripe subscription; nothing else here changes Stripe.

import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { endGift, endInviteTime, giftPaid, loadPlanLimits, resetUsage, userDetail } from '../../../sync/adminControls';
import { day, describeActivity, kindLabel, planLine, type UserDetail, usageToday } from '../../../domain/adminUsers';
import { checkWhole } from '../../../domain/adminSettings';
import { formatMinor, type PaymentRow, shortDay } from '../../../domain/adminBilling';
import { loadUserPayments } from '../../../sync/adminBilling';
import { accountFlags, deleteAccount, setAccountFlags } from '../../../sync/adminAccounts';
import { type AdminAccountFlags, deletedText, deleteEffects, type DeleteResult } from '../../../domain/adminAccounts';
import { useAppData } from '../../../state';
import { confirm } from '../../../components/confirm';
import { AdminPage, Field, Loading, NoteLine, useAction } from '../../../components/admin/AdminPage';
import { useLoad } from '../../../components/admin/hooks';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from '../../../components/ui';

const GIFT_DAYS = [7, 30, 90, 365];
const GIFT_RANGE = { min: 1, max: 3650 };

const when = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
};

export default function AdminUser() {
  return (
    <AdminPage title="Account">
      <Account />
    </AdminPage>
  );
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function Account() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useLoad(() => userDetail(String(id)), String(id));

  return (
    <>
      {data === undefined || error ? (
        <Card>
          <Loading error={error} />
        </Card>
      ) : data === null ? (
        <Card>
          <H2>No such account</H2>
          <Muted>It may have been deleted. Go back to People and search again.</Muted>
        </Card>
      ) : (
        <Detail key={data.id} d={data} reload={reload} />
      )}
    </>
  );
}

function Detail({ d, reload }: { d: UserDetail; reload: () => void }) {
  // "Now" for what's still running, taken when the page opens (reading the clock while
  // drawing would differ between draws).
  const [now] = useState(() => Date.now());
  const [deleted, setDeleted] = useState<DeleteResult>();
  if (deleted) return <DeletedCard email={d.email ?? d.id} r={deleted} />;
  return (
    <>
      <AccountCard d={d} />
      <PlanCard d={d} now={now} />
      {d.billing ? <PaymentsCard userId={d.id} /> : null}
      <GiftCard d={d} reload={reload} now={now} />
      <UsageCard d={d} reload={reload} />
      <AccessCard d={d} reload={reload} />
      <InviteCard d={d} reload={reload} now={now} />
      <HouseholdCard d={d} />
      <HistoryCard d={d} />
      <DeleteCard d={d} onDeleted={setDeleted} />
    </>
  );
}

const PAYMENT_STATUS: Record<string, string> = { succeeded: '✓ Paid', failed: '✕ Failed', pending: '… Pending' };

/** Their last 20 payments in Stripe: what was charged, what failed and why, refunds. */
function PaymentsCard({ userId }: { userId: string }) {
  const C = useColors();
  const { data, error } = useLoad(() => loadUserPayments(userId), userId);
  return (
    <Card>
      <H2>Payments</H2>
      {!data ? (
        <Loading error={error} />
      ) : data.payments.length === 0 ? (
        <Muted>No payments in Stripe yet{data.mode === 'test' ? ' (test mode)' : ''}.</Muted>
      ) : (
        <>
          {data.mode === 'test' ? <Muted>Test mode: these are test payments.</Muted> : null}
          {data.payments.map((p: PaymentRow) => (
            <View key={p.id} style={{ gap: 4, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 8 }}>
              <Text style={{ color: p.status === 'failed' ? C.danger : C.text, fontSize: 15, fontWeight: '600' }}>
                {shortDay(p.at)} · {formatMinor(p.amount, p.currency)} · {PAYMENT_STATUS[p.status] ?? p.status}
                {p.refunded > 0 ? ` · ${formatMinor(p.refunded, p.currency)} refunded` : ''}
              </Text>
              {p.failure ? <Muted>Why it failed: {p.failure}</Muted> : null}
              <Row style={{ flexWrap: 'wrap' }}>
                <Button label="Open in Stripe" kind="secondary" onPress={() => Linking.openURL(p.link)} />
                {p.receiptUrl ? <Button label="Receipt" kind="secondary" onPress={() => Linking.openURL(p.receiptUrl!)} /> : null}
              </Row>
            </View>
          ))}
        </>
      )}
      {data?.customerLink ? <Button label="All of it in Stripe" kind="secondary" onPress={() => Linking.openURL(data.customerLink!)} /> : null}
      <Muted>Refunds and cancelling are done in Stripe. A receipt link can be sent to them as it is.</Muted>
    </Card>
  );
}

function CopyButton({ label, text }: { label: string; text: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      label={done ? 'Copied' : label}
      kind="secondary"
      onPress={async () => {
        const ok = await Clipboard.setStringAsync(text).catch(() => false);
        setDone(ok !== false);
        setTimeout(() => setDone(false), 1500);
      }}
    />
  );
}

function AccountCard({ d }: { d: UserDetail }) {
  return (
    <Card>
      <H2>Account</H2>
      <Field label="Email">{d.email ?? '—'}</Field>
      <Field label="Account id">{d.id}</Field>
      <Field label="Joined">{when(d.created_at)}</Field>
      <Field label="Last sign-in">{when(d.last_sign_in_at)}</Field>
      <Field label="Email confirmed">{d.email_confirmed_at ? when(d.email_confirmed_at) : 'Not yet'}</Field>
      <Field label="Last used the server">{d.last_active_day ? day(d.last_active_day) : 'Never'}</Field>
      {d.is_admin && <Field label="Admin">Yes</Field>}
      <Row style={{ flexWrap: 'wrap' }}>
        {d.email ? <Button label="Email them" onPress={() => Linking.openURL(`mailto:${d.email}`)} /> : null}
        {d.email ? <CopyButton label="Copy email" text={d.email} /> : null}
        <CopyButton label="Copy account id" text={d.id} />
      </Row>
    </Card>
  );
}

const OVER = ['canceled', 'unpaid', 'incomplete_expired'];

/** What the end of the billing period means for this subscription. */
function periodLabel(b: NonNullable<UserDetail['billing']>): string {
  if (b.subscription_status && OVER.includes(b.subscription_status)) return 'Ended';
  if (b.subscription_status === 'trialing') return b.cancel_at_period_end ? 'Trial ends (cancelled)' : 'Trial ends, first payment';
  return b.cancel_at_period_end ? 'Ends' : 'Renews';
}

function PlanCard({ d, now }: { d: UserDetail; now: number }) {
  const C = useColors();
  const { paid, line } = planLine(d, new Date(now));
  const b = d.billing;
  return (
    <Card>
      <H2>Plan and billing</H2>
      <Text style={{ color: paid ? C.primary : C.text, fontSize: 16, fontWeight: '600' }}>{line}</Text>
      <FamilyLine d={d} />
      {b ? (
        <>
          <Field label="Stripe customer">{b.stripe_customer_id}</Field>
          <Field label="Subscription">{b.stripe_subscription_id ?? 'None'}</Field>
          <Field label="Status">{b.subscription_status ? b.subscription_status.replace(/_/g, ' ') : '—'}</Field>
          {b.current_period_end ? <Field label={periodLabel(b)}>{day(b.current_period_end)}</Field> : null}
          <Field label="Last update from Stripe">{when(b.updated_at)}</Field>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button label="Open in Stripe" kind="secondary" onPress={() => Linking.openURL(`https://dashboard.stripe.com/customers/${b.stripe_customer_id}`)} />
            <CopyButton label="Copy Stripe customer id" text={b.stripe_customer_id} />
          </Row>
          <Muted>Refunds, cancelling and card changes happen in Stripe. (In test mode, use &ldquo;All of it in Stripe&rdquo; under Payments.)</Muted>
        </>
      ) : (
        <Muted>Never started a checkout, so there&apos;s nothing in Stripe.</Muted>
      )}
      {d.plan && d.plan.plan !== 'free' && !b ? (
        <Muted>
          Set to {d.plan.plan} in user_plans by hand{d.plan.paid_until ? ` until ${day(d.plan.paid_until)}` : ''}.
        </Muted>
      ) : null}
    </Card>
  );
}

/** On a Family plan: who pays, and a way to open the payer's account. */
function FamilyLine({ d }: { d: UserDetail }) {
  const st = d.plan_status;
  if (!st || st.plan !== 'family') return null;
  if (st.source === 'own') {
    return <Muted>They pay for a Family plan: up to {st.max_people} people in their household share its features and allowances.</Muted>;
  }
  const payer = st.payer;
  return (
    <>
      <Muted>
        Covered by a Family plan that {st.payer_email ?? 'someone else in their household'} pays for. Billing, refunds and cancelling are on the payer&apos;s
        account.
      </Muted>
      {payer ? (
        <Button label="Open the payer's account" kind="secondary" onPress={() => router.navigate({ pathname: '/admin/user/[id]', params: { id: payer } })} />
      ) : null}
    </>
  );
}

function GiftCard({ d, reload, now }: { d: UserDetail; reload: () => void; now: number }) {
  const [days, setDays] = useState(30);
  const [custom, setCustom] = useState('');
  const [note, setNote] = useState('');
  const act = useAction();
  const active = !!d.gift && Date.parse(d.gift.paid_until) > now;
  const typed = custom.trim() ? checkWhole(custom, GIFT_RANGE) : null;
  const n = typed ? (typed.ok ? typed.value : null) : days;

  const give = () =>
    act.run(async () => {
      if (n === null) throw new Error(typed && !typed.ok ? typed.error : 'Pick how many days.');
      const r = await giftPaid(d.id, n, note);
      setNote('');
      setCustom('');
      reload();
      return `Done: paid until ${day(r.paid_until)}.`;
    });

  const end = async () => {
    if (!(await confirm('End the paid time you gave?', `${d.email ?? 'They'} go back to free now, unless they pay or have invite time.`, 'End it'))) return;
    await act.run(async () => {
      const r = await endGift(d.id);
      reload();
      return r.ended ? 'Ended.' : 'There was no paid time to end.';
    });
  };

  return (
    <Card>
      <H2>Give paid time</H2>
      <Muted>
        Unlocks the paid plan (features and the paid daily limits) for free, on top of any time you already gave. It doesn&apos;t touch Stripe:
        if they also pay, they&apos;re still charged.
      </Muted>
      {d.gift ? (
        <Field label={active ? 'Paid time you gave' : 'Last gift'}>
          {active ? 'until' : 'ended'} {day(d.gift.paid_until)}
          {d.gift.note ? ` · “${d.gift.note}”` : ''}
          {d.gift.granted_by_email ? ` · by ${d.gift.granted_by_email}` : ''}
        </Field>
      ) : null}
      <Row style={{ flexWrap: 'wrap', alignItems: 'center' }}>
        {GIFT_DAYS.map((g) => (
          <Chip
            key={g}
            label={g === 365 ? '1 year' : `${g} days`}
            active={!custom.trim() && days === g}
            onPress={() => {
              setCustom('');
              setDays(g);
            }}
          />
        ))}
        <Input value={custom} onChangeText={setCustom} placeholder="Other: days" keyboardType="number-pad" style={{ width: 130 }} />
      </Row>
      {typed && !typed.ok ? <Muted>{typed.error}</Muted> : null}
      <Input value={note} onChangeText={setNote} placeholder="Note for the log (why), optional" maxLength={200} />
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={act.busy ? 'Working…' : n ? `Give ${n} days` : 'Give paid time'} onPress={give} disabled={act.busy || n === null} />
        {active && <Button label="End the paid time you gave" kind="danger" onPress={end} disabled={act.busy} />}
      </Row>
      <NoteLine note={act.note} />
    </Card>
  );
}

function UsageCard({ d, reload }: { d: UserDetail; reload: () => void }) {
  const C = useColors();
  const { data: limits } = useLoad(loadPlanLimits);
  const rows = usageToday(d, limits ?? []);
  const act = useAction();
  const any = rows.some((r) => r.used > 0);

  const shared = rows.some((r) => r.shared);
  const monthly = rows.some((r) => r.period === 'month');

  const reset = async (kind: string | null, label: string) => {
    const what = shared
      ? "The household's shared count goes back to 0 for everyone on the Family plan."
      : 'The count goes back to 0 for this account.';
    if (!(await confirm(`Reset ${label}?`, `${what} Stats keep counting what they used.`, 'Reset'))) return;
    await act.run(async () => {
      const r = await resetUsage(d.id, kind);
      reload();
      return r.cleared.length ? `Reset ${r.cleared.map((c) => `${kindLabel(c.kind)} (${c.used} used)`).join(', ')}.` : 'Nothing was used yet.';
    });
  };

  return (
    <Card>
      <H2>Usage</H2>
      <Muted>
        {monthly
          ? 'Daily counts reset at midnight UTC; monthly ones on the 1st. '
          : 'Counts reset at midnight UTC. '}
        {shared ? 'On a Family plan the household shares one allowance, so these are everyone’s together. ' : ''}
        Resetting helps someone who hit a limit because of a problem on our side.
      </Muted>
      {rows.map((r) => (
        <View key={r.kind} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={{ color: C.text, fontSize: 15 }}>
            {r.label} {r.period === 'month' ? 'this month' : 'today'}: <Text style={{ fontWeight: '700' }}>{r.used}</Text>
            {r.limit !== null ? ` of ${r.limit}` : ''}
            {r.reset ? <Text style={{ color: C.muted }}> (+{r.reset} before a reset)</Text> : null}
          </Text>
          {r.used > 0 && <Chip label="Reset" onPress={() => reset(r.kind, r.label.toLowerCase())} />}
        </View>
      ))}
      <Field label="AI requests, 30 days">{String(d.ai_last_30_days)}</Field>
      {any && <Button label="Reset all limits" kind="secondary" onPress={() => reset(null, 'all limits')} disabled={act.busy} />}
      <NoteLine note={act.note} />
    </Card>
  );
}

function InviteCard({ d, reload, now }: { d: UserDetail; reload: () => void; now: number }) {
  const act = useAction();
  const inv = d.invite;
  const active = !!inv.bonus_until && Date.parse(inv.bonus_until) > now;

  const end = async () => {
    if (!(await confirm('End their free time from invites?', 'They go back to free now, unless they pay or you gave them time.', 'End it'))) return;
    await act.run(async () => {
      const r = await endInviteTime(d.id);
      reload();
      return r.ended ? 'Ended.' : 'There was no invite time to end.';
    });
  };

  return (
    <Card>
      <H2>Invites</H2>
      <Field label="Their invite code">{inv.code ?? 'Not made yet'}</Field>
      <Field label="Friends who joined">{String(inv.friends_joined)}</Field>
      <Field label="Free weeks earned">{String(inv.weeks)}</Field>
      <Field label="Free time until">{inv.bonus_until ? `${day(inv.bonus_until)}${active ? '' : ' (over)'}` : '—'}</Field>
      <Field label="Invited by">{inv.invited_by ? `${inv.invited_by.email ?? 'a deleted account'} · ${day(inv.invited_by.redeemed_at)}` : '—'}</Field>
      {active && <Button label="End their invite time" kind="danger" onPress={end} disabled={act.busy} />}
      <NoteLine note={act.note} />
    </Card>
  );
}

function HouseholdCard({ d }: { d: UserDetail }) {
  const C = useColors();
  const h = d.household;
  return (
    <Card>
      <H2>Household</H2>
      {!h ? (
        <Muted>Not in a household (they use the app on their own, or haven&apos;t signed in on a phone yet).</Muted>
      ) : (
        <>
          <Field label="Name">{h.name}</Field>
          <Field label="Started">{`${day(h.created_at)}${h.created_it ? ' (by them)' : ''}`}</Field>
          {h.members.map((m) => (
            <Pressable
              key={m.user_id}
              disabled={m.user_id === d.id}
              onPress={() => router.navigate({ pathname: '/admin/user/[id]', params: { id: m.user_id } })}
              accessibilityRole="link"
            >
              <Text style={{ color: m.user_id === d.id ? C.text : C.primary, fontSize: 14 }}>
                {m.display_name || m.email || m.user_id}
                {m.email && m.display_name ? ` · ${m.email}` : ''} · joined {day(m.joined_at)}
                {m.user_id === d.id ? ' (this account)' : ''}
              </Text>
            </Pressable>
          ))}
        </>
      )}
    </Card>
  );
}

function HistoryCard({ d }: { d: UserDetail }) {
  const C = useColors();
  return (
    <Card>
      <H2>Admin changes on this account</H2>
      {d.activity.length === 0 ? (
        <Muted>None yet.</Muted>
      ) : (
        d.activity.map((a) => (
          <View key={a.id} style={{ gap: 2 }}>
            <Text style={{ color: C.text, fontSize: 14 }}>{describeActivity(a)}</Text>
            <Text style={{ color: C.muted, fontSize: 12 }}>
              {when(a.at)} · {a.actor_email ?? 'SQL Editor or server'}
            </Text>
          </View>
        ))
      )}
    </Card>
  );
}

/** Tester (sees testers-only features) and blocked from AI, with a note only admins see. */
function AccessCard({ d, reload }: { d: UserDetail; reload: () => void }) {
  const { data, error, reload: reloadFlags } = useLoad(() => accountFlags(d.id), d.id);
  // Here, not in the form: the form starts again after each save, and the result line stays.
  const act = useAction();
  return (
    <Card>
      <H2>Access</H2>
      {!data ? (
        <Loading error={error} />
      ) : (
        <AccessForm
          key={JSON.stringify(data)}
          d={d}
          saved={data}
          act={act}
          done={() => {
            reloadFlags();
            reload();
          }}
        />
      )}
      <NoteLine note={act.note} />
    </Card>
  );
}

function AccessForm({ d, saved, act, done }: { d: UserDetail; saved: AdminAccountFlags; act: ReturnType<typeof useAction>; done: () => void }) {
  const C = useColors();
  const [tester, setTester] = useState(saved.tester);
  const [blocked, setBlocked] = useState(saved.ai_blocked);
  const [note, setNote] = useState(saved.note);
  const changed = tester !== saved.tester || blocked !== saved.ai_blocked || note.trim() !== saved.note;

  const save = async () => {
    if (
      blocked &&
      !saved.ai_blocked &&
      !(await confirm(
        'Block AI for this account?',
        `${d.email ?? 'They'} can't use AI features or YouTube search until you unblock them. Everything else keeps working.`,
        'Block AI',
      ))
    ) {
      return;
    }
    await act.run(async () => {
      await setAccountFlags(d.id, { tester, aiBlocked: blocked, note: note.trim() });
      done();
      return 'Saved. The server uses it within about 30 seconds; their app shows it within a few minutes.';
    });
  };

  return (
    <>
      <Muted>
        A tester can use features you set to &ldquo;Testers only&rdquo; under Admin → Features, whatever their plan. Blocking stops their AI
        features and YouTube search (they see &ldquo;turned off for this account&rdquo;) and nothing else: for abuse, or a bill that&apos;s running
        away.
      </Muted>
      <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Tester</Text>
        <Chip label="No" active={!tester} onPress={() => setTester(false)} />
        <Chip label="Yes" active={tester} onPress={() => setTester(true)} />
      </Row>
      {d.is_admin ? <Muted>Admins count as testers already.</Muted> : null}
      {d.is_admin ? (
        <Muted>This is an admin account, so it can&apos;t be blocked from AI.</Muted>
      ) : (
        <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>AI</Text>
          <Chip label="Allowed" active={!blocked} onPress={() => setBlocked(false)} />
          <Chip label="Blocked" active={blocked} onPress={() => setBlocked(true)} />
        </Row>
      )}
      {saved.ai_blocked ? <Text style={{ color: C.danger, fontSize: 15, fontWeight: '600' }}>Blocked from AI now</Text> : null}
      <Input value={note} onChangeText={setNote} placeholder="Note for admins (why), optional" maxLength={200} accessibilityLabel="Note for admins" />
      {saved.updated_at ? (
        <Muted>
          Last changed {when(saved.updated_at)}
          {saved.updated_by_email ? ` by ${saved.updated_by_email}` : ''}.
        </Muted>
      ) : null}
      <Button label={act.busy ? 'Saving…' : 'Save'} onPress={save} disabled={act.busy || !changed} />
    </>
  );
}

/** Delete the account for good: typed confirmation, then the server does each step. */
function DeleteCard({ d, onDeleted }: { d: UserDetail; onDeleted: (r: DeleteResult) => void }) {
  const C = useColors();
  const { household } = useAppData();
  const [typed, setTyped] = useState('');
  const [stripeToo, setStripeToo] = useState(false);
  const act = useAction();
  const expected = d.email ?? d.id;
  const matches = typed.trim().toLowerCase() === expected.toLowerCase();

  if (d.is_admin || d.id === household.session?.user.id) {
    return (
      <Card>
        <H2>Delete account</H2>
        <Muted>
          {d.id === household.session?.user.id
            ? 'This is your own account, so it can’t be deleted here.'
            : 'This is an admin account. Remove it from app_admins in the Supabase SQL Editor first, then it can be deleted here.'}
        </Muted>
      </Card>
    );
  }

  const remove = async () => {
    if (!(await confirm('Delete this account for good?', `${expected}: this can’t be undone.`, 'Delete account'))) return;
    await act.run(async () => {
      const r = await deleteAccount(d.id, typed.trim(), stripeToo);
      onDeleted(r);
    });
  };

  return (
    <Card>
      <H2>Delete account</H2>
      <Muted>For when someone asks you to delete their account. It can&apos;t be undone. What happens:</Muted>
      {deleteEffects(d).map((line) => (
        <Text key={line} style={{ color: C.text, fontSize: 14 }}>
          • {line}
        </Text>
      ))}
      {d.billing ? (
        <>
          <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <Chip label="Also delete them in Stripe" active={stripeToo} onPress={() => setStripeToo((v) => !v)} />
          </Row>
          <Muted>
            Removes their customer record and saved card in Stripe too. Their past payments stay in your Stripe records. Use it when they ask for
            their data to be removed.
          </Muted>
        </>
      ) : null}
      <Input
        value={typed}
        onChangeText={setTyped}
        placeholder={d.email ? 'Type their email to confirm' : 'Type their account id to confirm'}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Confirm by typing their email"
      />
      <Button label={act.busy ? 'Deleting…' : 'Delete account'} kind="danger" onPress={remove} disabled={act.busy || !matches} />
      <NoteLine note={act.note} />
    </Card>
  );
}

function DeletedCard({ email, r }: { email: string; r: DeleteResult }) {
  return (
    <Card>
      <H2>Account deleted</H2>
      <Muted>{email}</Muted>
      <Muted>{deletedText(r)}</Muted>
      <Muted>The Activity log keeps a line saying it was deleted, without their email.</Muted>
      <Button label="Back to People" onPress={() => router.navigate('/admin/users')} />
    </Card>
  );
}
