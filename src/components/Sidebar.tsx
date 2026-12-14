// Desktop navigation: a fixed sidebar shown on wide screens instead of the bottom tabs.

import { Pressable, Text, View } from 'react-native';
import { router, usePathname, type Href } from 'expo-router';
import { useAppData } from '../state';
import { useIsAdmin } from '../sync/useIsAdmin';
import { expiringItems } from '../domain/matcher';
import { makeStyles } from './useTheme';
import { FridgeIcon } from './FridgeIcon';
import type { PressState } from './layout';

const MAIN: { href: Href; path: string; label: string; icon: string }[] = [
  { href: '/', path: '/', label: 'Tonight', icon: '🍳' },
  { href: '/plan', path: '/plan', label: 'Week plan', icon: '📅' },
  { href: '/fridge', path: '/fridge', label: 'My food', icon: 'fridge' },
  { href: '/list', path: '/list', label: 'Shopping list', icon: '🛒' },
  { href: '/recipes', path: '/recipes', label: 'My recipes', icon: '📖' },
  { href: '/collections', path: '/collections', label: 'Collections', icon: '📚' },
];

const MORE: { href: Href; path: string; label: string }[] = [
  { href: '/import-list', path: '/import-list', label: 'Import a list' },
  { href: '/report', path: '/report', label: 'Food report' },
  { href: '/import', path: '/import', label: 'Web recipes' },
  { href: '/videos', path: '/videos', label: 'Recipe videos' },
  { href: '/meal-prep', path: '/meal-prep', label: 'Meal prep' },
  { href: '/store-meals', path: '/store-meals', label: 'Store meals' },
  { href: '/scan', path: '/scan', label: 'Scan groceries' },
  { href: '/profile', path: '/profile', label: 'Taste & settings' },
  { href: '/household', path: '/household', label: 'Household' },
];

function NavItem({ label, icon, active, badge, onPress }: { label: string; icon?: string; active: boolean; badge?: number; onPress: () => void }) {
  const n = useNavStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      accessibilityState={{ selected: active }}
      style={({ hovered }: PressState) => [n.item, active ? n.itemActive : hovered ? n.itemHover : null]}
    >
      {icon === 'fridge' ? (
        <View style={{ width: 22, alignItems: 'center' }}>
          <FridgeIcon size={20} />
        </View>
      ) : icon ? (
        <Text style={n.icon}>{icon}</Text>
      ) : null}
      <Text style={[n.label, active && n.labelActive, !icon && n.labelSmall]}>{label}</Text>
      {badge ? (
        <View style={n.badge}>
          <Text style={n.badgeText}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function Sidebar() {
  const n = useNavStyles();
  const path = usePathname();
  const { items, profile, shopping, household: hh } = useAppData();
  // Only admins (app_admins in Supabase) see the Admin link.
  const admin = useIsAdmin();
  const more = admin ? [...MORE, { href: '/admin' as Href, path: '/admin', label: 'Admin' }] : MORE;
  const expiring = expiringItems(items, profile.expiryWarnDays).length;
  const toBuy = shopping.filter((s) => !s.checked).length;
  const isActive = (p: string) => (p === '/' ? path === '/' : path === p || path.startsWith(p + '/'));
  const badge = (p: string) => (p === '/' ? expiring : p === '/list' ? toBuy : 0);

  return (
    <View style={n.bar}>
      <Pressable onPress={() => router.navigate('/')} style={n.brand} accessibilityRole="link">
        <Text style={n.logo}>🥕</Text>
        <Text style={n.brandText}>FridgeChef</Text>
      </Pressable>

      <View style={{ gap: 2 }}>
        {MAIN.map((m) => (
          <NavItem key={m.path} label={m.label} icon={m.icon} active={isActive(m.path)} badge={badge(m.path)} onPress={() => router.navigate(m.href)} />
        ))}
      </View>

      <Text style={n.section}>More</Text>
      <View style={{ gap: 2 }}>
        {more.map((m) => (
          <NavItem key={m.path} label={m.label} active={isActive(m.path)} onPress={() => router.navigate(m.href)} />
        ))}
      </View>

      <View style={{ flex: 1 }} />
      <Pressable onPress={() => router.navigate('/household')} style={n.footer}>
        {hh.household ? (
          <>
            <Text style={n.footerTitle}>{hh.household.name}</Text>
            <Text style={n.footerText}>
              {hh.sync.state === 'syncing' ? 'Syncing…' : hh.sync.state === 'error' ? 'Offline: changes saved here' : 'Synced'}
              {' · '}
              {hh.members.length} {hh.members.length === 1 ? 'member' : 'members'}
            </Text>
          </>
        ) : hh.configured ? (
          <>
            <Text style={n.footerTitle}>{hh.session ? 'Signed in' : 'Not signed in'}</Text>
            <Text style={n.footerText}>{hh.session ? 'Create or join a household' : 'Sign in to sync and use AI'}</Text>
          </>
        ) : (
          <Text style={n.footerText}>Saved on this device</Text>
        )}
      </Pressable>
    </View>
  );
}

const useNavStyles = makeStyles((C) => ({
  bar: {
    width: 232,
    backgroundColor: C.sidebar,
    borderRightWidth: 1,
    borderRightColor: C.border,
    paddingHorizontal: 12,
    paddingTop: 20,
    paddingBottom: 16,
    gap: 6,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, paddingBottom: 18 },
  logo: { fontSize: 22 },
  brandText: { fontSize: 19, fontWeight: '800', color: C.text, letterSpacing: -0.3 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8 },
  itemHover: { backgroundColor: C.hover },
  itemActive: { backgroundColor: C.primarySoft },
  icon: { fontSize: 16, width: 22, textAlign: 'center' },
  label: { fontSize: 15, color: C.text, flex: 1 },
  labelSmall: { fontSize: 14, color: C.textSoft },
  labelActive: { color: C.primary, fontWeight: '700' },
  section: { fontSize: 11, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.8, paddingHorizontal: 10, marginTop: 18, marginBottom: 2 },
  badge: { backgroundColor: C.warn, borderRadius: 999, minWidth: 20, paddingHorizontal: 6, paddingVertical: 1, alignItems: 'center' },
  badgeText: { color: C.onWarn, fontSize: 12, fontWeight: '700' },
  footer: { borderTopWidth: 1, borderTopColor: C.border, paddingTop: 12, paddingHorizontal: 10, gap: 2 },
  footerTitle: { fontSize: 14, fontWeight: '600', color: C.text },
  footerText: { fontSize: 12, color: C.muted },
}));
