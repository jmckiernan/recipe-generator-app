// The frame every Admin page shares: the sign-in and admin check, then the section
// links. Pages render their content only for the admin, so nothing loads for anyone
// else. Hiding is for tidiness: the database and server refuse non-admins anyway.
// The Admin screens stay in English (scripts/i18n-scan.ts skips this folder).

import { useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { type Href, router, usePathname } from 'expo-router';
import { useAppData } from '../../state';
import { useIsAdmin } from '../../sync/useIsAdmin';
import { Card, Chip, H2, Muted, Row, useColors } from '../ui';
import { LinkCard, Page } from '../layout';

export const ADMIN_SECTIONS: { href: Href; path: string; label: string; what: string }[] = [
  { href: '/admin', path: '/admin', label: 'Overview', what: 'Stats and a way into every section.' },
  { href: '/admin/users', path: '/admin/users', label: 'People', what: 'Find someone, see their plan and usage, give paid time, reset limits.' },
  { href: '/admin/revenue', path: '/admin/revenue', label: 'Revenue', what: 'Monthly revenue, trials, churn, money collected, failed payments and who is cancelling.' },
  { href: '/admin/billing', path: '/admin/billing', label: 'Billing', what: 'Which plans are sold, promotion codes, the grace after a failed payment, and the Stripe setup.' },
  { href: '/admin/plans', path: '/admin/plans', label: 'Plans & limits', what: 'Limits on each plan (Family too) and the free-trial length.' },
  { href: '/admin/features', path: '/admin/features', label: 'Features', what: 'Switch a feature on, to testers only, or off; which features need the paid plan; who the testers are.' },
  { href: '/admin/invites', path: '/admin/invites', label: 'Invites', what: 'Turn invites on or off and set the free time and caps.' },
  { href: '/admin/ai', path: '/admin/ai', label: 'AI', what: 'Pause AI features (or everything, for maintenance), cap daily AI spending, and when Tonight offers AI ideas.' },
  { href: '/admin/content', path: '/admin/content', label: 'Content', what: 'A banner for everyone, a note on the Upgrade card, and the shop links and their affiliate ids.' },
  { href: '/admin/bank', path: '/admin/bank', label: 'Recipe bank', what: 'Review drafts, publish, retire or bring back recipes, and fix a recipe’s details.' },
  { href: '/admin/activity', path: '/admin/activity', label: 'Activity log', what: 'Every admin change, who made it and when.' },
  { href: '/admin/guide', path: '/admin/guide', label: 'Feature guide', what: 'Every feature, how it works, and how to check it.' },
];

function activeSection(path: string): string {
  if (path.startsWith('/admin/user/')) return '/admin/users';
  return ADMIN_SECTIONS.find((s) => s.path !== '/admin' && (path === s.path || path.startsWith(s.path + '/')))?.path ?? '/admin';
}

function AdminNav() {
  const path = usePathname();
  const active = activeSection(path);
  return (
    <Row style={{ flexWrap: 'wrap' }}>
      {ADMIN_SECTIONS.map((s) => (
        <Chip key={s.path} label={s.label} active={s.path === active} onPress={() => s.path !== active && router.navigate(s.href)} />
      ))}
    </Row>
  );
}

export function AdminPage({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  const C = useColors();
  const { household } = useAppData();
  const admin = useIsAdmin();

  return (
    <Page title={title} maxWidth={860}>
      {!household.session ? (
        <LinkCard href="/household" title="Sign in first" body="Sign in with your admin account under Household." />
      ) : admin === undefined ? (
        <ActivityIndicator color={C.primary} />
      ) : !admin ? (
        <Card>
          <H2>Not available</H2>
          <Muted>This page is only for the app&apos;s admin.</Muted>
          <Muted>
            Signed in as {household.email ?? 'this account'}. If you run Already Dinner, add this account to app_admins in the Supabase SQL Editor
            (README, &quot;Admin&quot;), then come back here.
          </Muted>
        </Card>
      ) : (
        <>
          <AdminNav />
          {intro ? <Muted>{intro}</Muted> : null}
          {children}
        </>
      )}
    </Page>
  );
}

export type Note = { ok: boolean; text: string } | undefined;

/** A result line under a form: green when it worked, red when it didn't. */
export function NoteLine({ note }: { note: Note }) {
  const C = useColors();
  if (!note) return null;
  return <Text style={{ color: note.ok ? C.primary : C.danger }}>{note.text}</Text>;
}

/** Busy flag and result line for one form; `run` shows the error if it throws. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>();
  async function run(fn: () => Promise<string | void>): Promise<boolean> {
    setBusy(true);
    setNote(undefined);
    try {
      const text = await fn();
      if (text) setNote({ ok: true, text });
      return true;
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, note, setNote, run };
}

/** A label and a value on one line, for detail cards. */
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  const C = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <Text style={{ color: C.muted, fontSize: 14, minWidth: 170 }}>{label}</Text>
      <Text style={{ color: C.text, fontSize: 14, flexShrink: 1 }} selectable>
        {children}
      </Text>
    </View>
  );
}

/** A loading spinner, or the error that stopped the load. */
export function Loading({ error }: { error?: string }) {
  const C = useColors();
  return error ? <Text style={{ color: C.danger }}>{error}</Text> : <ActivityIndicator color={C.primary} />;
}
