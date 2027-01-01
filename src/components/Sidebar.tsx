// Desktop navigation: a fixed sidebar shown on wide screens instead of the bottom tabs.

import { Pressable, Text, View } from 'react-native';
import { router, usePathname, type Href } from 'expo-router';
import { useAppData } from '../state';
import { useIsAdmin } from '../sync/useIsAdmin';
import { useFeatureHidden } from '../sync/usePlan';
import { expiringItems } from '../domain/matcher';
import { makeStyles } from './useTheme';
import { FridgeIcon } from './FridgeIcon';
import type { PressState } from './layout';
import type { TKey } from '../i18n';
import { useT } from '../i18n/LanguageProvider';
import { currentPageState } from './a11yState';

// Labels are dictionary keys, looked up when rendering (the language can change).
const MAIN: { href: Href; path: string; label: TKey; icon: string }[] = [
  { href: '/', path: '/', label: 'nav.sidebar.tonight', icon: '🍳' },
  { href: '/plan', path: '/plan', label: 'nav.sidebar.weekPlan', icon: '📅' },
  { href: '/fridge', path: '/fridge', label: 'nav.sidebar.myFood', icon: 'fridge' },
  { href: '/list', path: '/list', label: 'nav.sidebar.shoppingList', icon: '🛒' },
  { href: '/recipes', path: '/recipes', label: 'nav.sidebar.myRecipes', icon: '📖' },
  { href: '/collections', path: '/collections', label: 'nav.sidebar.collections', icon: '📚' },
  { href: '/simple-meals', path: '/simple-meals', label: 'nav.sidebar.simpleMeals', icon: '🥄' },
];

const MORE: { href: Href; path: string; label: TKey }[] = [
  { href: '/import-list', path: '/import-list', label: 'nav.sidebar.importList' },
  { href: '/report', path: '/report', label: 'nav.sidebar.foodReport' },
  { href: '/spending', path: '/spending', label: 'nav.sidebar.spending' },
  { href: '/import', path: '/import', label: 'nav.sidebar.webRecipes' },
  { href: '/videos', path: '/videos', label: 'nav.sidebar.recipeVideos' },
  { href: '/meal-prep', path: '/meal-prep', label: 'nav.sidebar.mealPrep' },
  { href: '/trip', path: '/trip', label: 'nav.sidebar.trip' },
  { href: '/store-meals', path: '/store-meals', label: 'nav.sidebar.storeMeals' },
  { href: '/scan', path: '/scan', label: 'nav.sidebar.scanGroceries' },
  { href: '/profile', path: '/profile', label: 'nav.sidebar.tasteSettings' },
  { href: '/household', path: '/household', label: 'nav.sidebar.household' },
];

function NavItem({ label, icon, active, badge, onPress }: { label: string; icon?: string; active: boolean; badge?: number; onPress: () => void }) {
  const n = useNavStyles();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      {...currentPageState(active)}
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
  const { t } = useT();
  const { items, profile, shopping, household: hh, drinksSetting } = useAppData();
  // Only admins (app_admins in Supabase) see the Admin link.
  const admin = useIsAdmin();
  // Spending shows for everyone (free accounts see its lock there) unless it's switched off for you.
  const spendingHidden = useFeatureHidden('spending');
  const more: { href: Href; path: string; label: string }[] = [
    // Drinks only once it's turned on in Taste & settings.
    ...(drinksSetting !== 'off' ? [{ href: '/drinks' as Href, path: '/drinks', label: t('nav.sidebar.drinks') }] : []),
    ...MORE.filter((m) => !(spendingHidden && m.path === '/spending')).map((m) => ({ ...m, label: t(m.label) })),
    ...(admin
 ? [{ href: '/admin' as Href, path: '/admin', label: 'Admin' }] : []),
  ];
  const expiring = expiringItems(items, profile.expiryWarnDays).length;
  const toBuy = shopping.filter((s) => !s.checked).length;
  const isActive = (p: string) => (p === '/' ? path === '/' : path === p || path.startsWith(p + '/'));
  const badge = (p: string) => (p === '/' ? expiring : p === '/list' ? toBuy : 0);

  return (
    <View style={n.bar}>
      <Pressable onPress={() => router.navigate('/')} style={n.brand} accessibilityRole="link">
        <Text style={n.logo}>🥕</Text>
        <Text style={n.brandText}>Already Dinner</Text>
      </Pressable>

      <View style={{ gap: 2 }}>
        {MAIN.map((m) => (
          <NavItem key={m.path} label={t(m.label)} icon={m.icon} active={isActive(m.path)} badge={badge(m.path)} onPress={() => router.navigate(m.href)} />
        ))}
      </View>

      <Text style={n.section}>{t('nav.sidebar.more')}</Text>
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
              {hh.sync.state === 'syncing' ? t('nav.sidebar.syncing') : hh.sync.state === 'error' ? t('nav.sidebar.offlineSaved') : t('nav.sidebar.synced')}
              {' · '}
              {t('nav.sidebar.members', { count: hh.members.length })}
            </Text>
          </>
        ) : hh.configured ? (
          <>
            <Text style={n.footerTitle}>{hh.session ? t('nav.sidebar.signedIn') : t('nav.sidebar.notSignedIn')}</Text>
            <Text style={n.footerText}>{hh.session ? t('nav.sidebar.createOrJoin') : t('nav.sidebar.signInToSync')}</Text>
          </>
        ) : (
          <Text style={n.footerText}>{t('nav.sidebar.savedOnDevice')}</Text>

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
