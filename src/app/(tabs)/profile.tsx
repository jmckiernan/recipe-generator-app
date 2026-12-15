// "Taste": likes, dislikes, allergies, your portion, staples, stores, favorite restaurants, reminder settings.

import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from '../../db/context';
import { useAppData } from '../../state';
import { useIsAdmin } from '../../sync/useIsAdmin';
import type { Goal, Profile } from '../../domain/types';
import { getProfile, saveProfile } from '../../db/repo';
import { ensurePermission } from '../../notifications';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../../components/ui';
import { LinkCard, Masonry, Page, useGridColumns } from '../../components/layout';
import { PlanLinkCard } from '../../components/PlanLinkCard';
import { FavoriteSitesEditor } from '../../components/FavoriteSitesEditor';
import { CreatorsEditor } from '../../components/CreatorsEditor';
import { RestaurantStatus } from '../../components/RestaurantStatus';
import { STORES } from '../../data/storeMeals';
import { ShareChoices } from '../../components/ShareChoices';
import { sharingSummary } from '../../domain/sharing';
import { DEFAULT_TAKEOUT } from '../../domain/cost';
import { BAKING_STAPLES } from '../../domain/firstRun';
import { isStaple } from '../../domain/matcher';
import { PlanReminderSettings } from '../../components/PlanReminderSettings';
import { CookReminderSettings } from '../../components/CookReminderSettings';
import { BudgetSettings } from '../../components/BudgetSettings';
import { unitSystemFor, unitSystemForLocale, deviceLocale, type UnitSystem } from '../../domain/units';
import { GearPicker } from '../../components/GearPicker';
import { DrinksSettings } from '../../components/DrinksSettings';
import { YourPortion } from '../../components/YourPortion';
import { useT } from '../../i18n/LanguageProvider';
import type { Lang, TKey } from '../../i18n';
import { useTheme } from '../../components/useTheme';
import type { ThemePref } from '../../domain/theme';

type ListKey = 'likes' | 'dislikes' | 'allergies' | 'staples' | 'favoriteRestaurants' | 'favoriteSites';

// Text is dictionary keys, looked up when rendering (the language can change).
const SECTIONS: {
  key: ListKey;
  title: TKey;
  hint: TKey;
  placeholder: TKey;
}[] = [
  {
    key: 'likes',
    title: 'account.profile.likesTitle',
    hint: 'account.profile.likesHint',
    placeholder: 'account.profile.likesPlaceholder',
  },
  {
    key: 'dislikes',
    title: 'account.profile.dislikesTitle',
    hint: 'account.profile.dislikesHint',
    placeholder: 'account.profile.dislikesPlaceholder',
  },
  {
    key: 'allergies',
    title: 'account.profile.allergiesTitle',
    hint: 'account.profile.allergiesHint',
    placeholder: 'account.profile.allergiesPlaceholder',
  },
  {
    key: 'staples',
    title: 'account.profile.staplesTitle',
    hint: 'account.profile.staplesHint',
    placeholder: 'account.profile.staplesPlaceholder',
  },
  {
    key: 'favoriteRestaurants',
    title: 'account.profile.restaurantsTitle',
    hint: 'account.profile.restaurantsHint',
    placeholder: 'account.profile.restaurantsPlaceholder',
  },
  {
    key: 'favoriteSites',
    title: 'account.profile.sitesTitle',
    hint: 'account.profile.sitesHint',
    placeholder: 'account.profile.sitesPlaceholder',
  },
];

export default function ProfileScreen() {
  const C = useColors();
  const theme = useTheme();
  const db = useSQLiteContext();
  const { profile: p, refresh, ratings, household: hh } = useAppData();
  const admin = useIsAdmin();
  const { t, lang, deviceLang } = useT();
  const cols = useGridColumns(1, 2);
  const [drafts, setDrafts] = useState<Record<ListKey, string>>({
    likes: '',
    dislikes: '',
    allergies: '',
    staples: '',
    favoriteRestaurants: '',
    favoriteSites: '',
  });

  // Baking basics not yet in your staples (brown sugar is covered by "sugar", and so on).
  const missingBaking = BAKING_STAPLES.filter((b) => !isStaple(b, p.staples));

  // Merge into the latest saved profile, so quick taps in a row don't overwrite each other.
  async function persist(patch: Partial<Profile>) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, ...patch });
    await refresh();
  }

  function addTo(key: ListKey, text = drafts[key]) {
    const vals = text
      .split(',')
      // Restaurant names keep their capitals ("California Fish Grill").
      .map((v) => (key === 'favoriteRestaurants' ? v.trim() : v.trim().toLowerCase()))
      .filter(Boolean);
    if (!vals.length) return;
    const merged = [...p[key]];
    for (const v of vals) if (!merged.some((m) => m.toLowerCase() === v.toLowerCase())) merged.push(v);
    setDrafts({ ...drafts, [key]: '' });
    persist({ [key]: merged });
  }

  // replayPrivate: allergies, likes and household names never show in session replays.
  return (
    <Page title={t('account.profile.title')} subtitle={t('account.profile.subtitle')} replayPrivate>
      <Masonry
        columns={cols}
        blocks={[
          {
            key: 'household',
            weight: 1.2,
            node: (
              <Link href="/household" asChild>
                <Pressable>
                  <Card>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <H2>{t('account.profile.household')}</H2>
                      <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                    </Row>
                    <Muted>
                      {hh.household
                        ? `${hh.household.name} · ${t('account.profile.members', { count: hh.members.length })} · ${sharingSummary(p.share)}`
                        : t('account.profile.householdHint')}
                    </Muted>
                  </Card>
                </Pressable>
              </Link>
            ),
          },
          ...(hh.configured ? [{ key: 'plan', weight: 1.2, node: <PlanLinkCard /> }] : []),
          ...(hh.configured ? [{ key: 'share', weight: 8, node: <ShareChoices /> }] : []),
          {
            key: 'recipes',
            weight: 1.2,
            node: (
              <Link href="/recipes" asChild>
                <Pressable>
                  <Card>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <H2>{t('account.profile.myRecipes')}</H2>
                      <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                    </Row>
                    <Muted>{t('account.profile.myRecipesHint')}</Muted>
                  </Card>
                </Pressable>
              </Link>
            ),
          },
          {
            key: 'collections',
            weight: 1.2,
            node: (
              <Link href="/collections" asChild>
                <Pressable>
                  <Card>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <H2>{t('account.profile.collections')}</H2>
                      <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                    </Row>
                    <Muted>{t('account.profile.collectionsHint')}</Muted>
                  </Card>
                </Pressable>
              </Link>
            ),
          },
          {
            key: 'setup',
            weight: 1.2,
            node: (
              <Link href="/setup" asChild>
                <Pressable accessibilityRole="link">
                  <Card>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <H2>{t('account.profile.setupAgain')}</H2>
                      <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                    </Row>
                    <Muted>{t('account.profile.setupAgainHint')}</Muted>
                  </Card>
                </Pressable>
              </Link>
            ),
          },
          {
            key: 'stores',
            weight: 3 + STORES.length,
            node: (
              <Card>
                <H2>{t('account.profile.storesTitle')}</H2>
                <Muted>{t('account.profile.storesHint')}</Muted>
                <Row>
                  {STORES.map((st) => {
                    const on = p.myStores.includes(st.id);
                    return (
                      <Chip
                        key={st.id}
                        label={on ? `✓ ${st.name}` : `+ ${st.name}`}
                        active={on}
                        onPress={() => persist({ myStores: on ? p.myStores.filter((x) => x !== st.id) : [...p.myStores, st.id] })}
                      />
                    );
                  })}
                </Row>
                <Link href="/store-meals" asChild>
                  <Pressable accessibilityRole="link">
                    <Text style={{ color: C.primary, fontWeight: '600' }}>{t('account.profile.seeStoreMeals')}</Text>
                  </Pressable>
                </Link>
              </Card>
            ),
          },
          {
            key: 'gear',
            weight: 9,
            node: (
              <Card>
                <GearPicker />
                <LinkCard href="/kitchen-basics" title={t('tonight.basics.linkTitle')} body={t('tonight.basics.linkBody')} />
              </Card>
            ),
          },
          // Only admins (app_admins in Supabase) see this.
          ...(admin
            ? [
                {
                  key: 'admin',
                  weight: 1,
                  node: (
                    <Link href="/admin" asChild>
                      <Pressable>
                        <Card>
                          <Row style={{ justifyContent: 'space-between' }}>
                            <H2>{t('account.profile.admin')}</H2>
                            <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                          </Row>
                          <Muted>{t('account.profile.adminHint')}</Muted>
                        </Card>
                      </Pressable>
                    </Link>
                  ),
                },
              ]
            : []),
          ...SECTIONS.flatMap((sec) => [{
            key: sec.key,
            // Roughly how tall the card is: title, hint, input, plus rows of chips.
            weight:
              2.5 +
              Math.ceil(p[sec.key].length / 4) +
              (sec.key === 'favoriteSites' ? 1.5 : 0) +
              (sec.key === 'favoriteRestaurants' ? 1.5 + p.favoriteRestaurants.length * 2 : 0),
            node:
              sec.key === 'favoriteSites' ? (
                <Card key={sec.key}>
                  <H2>{t(sec.title)}</H2>
                  <Muted>{t(sec.hint)}</Muted>
                  <FavoriteSitesEditor />
                </Card>
              ) : (
                <Card key={sec.key}>
                  <H2>{t(sec.title)}</H2>
                  <Muted>{t(sec.hint)}</Muted>
                  <Row>
                    {sec.key !== 'favoriteRestaurants' &&
                      p[sec.key].map((v) => (
                        <Chip
                          key={v}
                          label={`${v}  ✕`}
                          onPress={() =>
                            persist({
                              [sec.key]: p[sec.key].filter((x) => x !== v),
                            })
                          }
                        />
                      ))}
                  </Row>
                  <Row>
                    <Input
                      value={drafts[sec.key]}
                      onChangeText={(t) => setDrafts({ ...drafts, [sec.key]: t })}
                      placeholder={t(sec.placeholder)}
                      onSubmitEditing={() => addTo(sec.key)}
                      style={{ flex: 1 }}
                    />
                    <Chip label={t('common.add')} onPress={() => addTo(sec.key)} />
                  </Row>
                  {sec.key === 'staples' && missingBaking.length > 0 && (
                    <Row>
                      <Chip label={t('account.profile.addBakingBasics')} onPress={() => addTo('staples', missingBaking.join(', '))} />
                      <Muted>{missingBaking.join(', ')}</Muted>
                    </Row>
                  )}
                  {sec.key === 'favoriteRestaurants' && (
                    <RestaurantStatus
                      onAdd={(name) => addTo('favoriteRestaurants', name)}
                      onRemove={(name) => persist({ favoriteRestaurants: p.favoriteRestaurants.filter((x) => x !== name) })}
                    />
                  )}
                </Card>
              ),
          },
          // Your portion and spice sit with your allergies: they're about you too.
          ...(sec.key === 'allergies' ? [{ key: 'portion', weight: 3, node: <YourPortion /> }] : []),
          ]),
          {
            key: 'creators',
            weight: 4 + Math.ceil(p.favoriteCreators.length / 3),
            node: (
              <Card>
                <H2>{t('account.profile.creatorsTitle')}</H2>
                <Muted>{t('account.profile.creatorsHint')}</Muted>
                <CreatorsEditor />
              </Card>
            ),
          },
          {
            key: 'goal',
            weight: 5,
            node: (
              <Card>
                <H2>{t('account.profile.goalTitle')}</H2>
                <Muted>{t('account.profile.goalHint')}</Muted>
                <Row>
                  {(
                    [
                      ['cut', t('account.profile.goalCut')],
                      ['maintain', t('account.profile.goalMaintain')],
                      ['bulk', t('account.profile.goalBulk')],
                    ] as [Goal, string][]
                  ).map(([g, label]) => (
                    <Chip key={g} label={label} active={p.goal === g} onPress={() => persist({ goal: g })} />
                  ))}
                </Row>
                <Muted>{t('account.profile.proteinTarget')}</Muted>
                <Row>
                  {[undefined, 100, 130, 160, 200].map((g) => (
                    <Chip
                      key={g ?? 'none'}
                      label={g ? `${g} g` : t('common.none')}
                      active={p.proteinTarget === g}
                      onPress={() => persist({ proteinTarget: g })}
                    />
                  ))}
                </Row>
                <Muted>{t('account.profile.proteinFirst')}</Muted>
                <Row>
                  <Chip label={t('common.off')} active={!p.proteinFirst} onPress={() => persist({ proteinFirst: false })} />
                  <Chip label={t('common.on')} active={!!p.proteinFirst} onPress={() => persist({ proteinFirst: true })} />
                </Row>
                <Muted>{t('account.profile.proteinFirstHint')}</Muted>
                <Muted>{t('account.profile.takeoutCost')}</Muted>
                <Row>
                  {[10, 15, 20, 25].map((d) => (
                    <Chip
                      key={d}
                      label={`$${d}`}
                      active={(p.takeoutPerServing ?? DEFAULT_TAKEOUT) === d}
                      onPress={() => persist({ takeoutPerServing: d })}
                    />
                  ))}
                </Row>
              </Card>
            ),
          },
          {
            key: 'units',
            weight: 2.5,
            node: (
              <Card>
                <H2>{t('account.profile.unitsTitle')}</H2>
                <Muted>{t('account.profile.unitsHint')}</Muted>
                <Row>
                  {(
                    [
                      ['us', t('account.profile.unitsUs')],
                      ['metric', t('account.profile.unitsMetric')],
                    ] as [UnitSystem, string][]
                  ).map(([u, label]) => (
                    <Chip key={u} label={label} active={unitSystemFor(p.units) === u} onPress={() => persist({ units: u })} />
                  ))}
                </Row>
                {!p.units && (
                  <Muted>{t('account.profile.unitsFromDevice', { system: unitSystemForLocale(deviceLocale()) === 'metric' ? t('account.profile.metric') : t('account.profile.us') })}</Muted>
                )}
                <Row>
                  <Chip label={t('account.profile.weigh')} active={!!p.bakeByWeight} onPress={() => persist({ bakeByWeight: !p.bakeByWeight })} />
                </Row>
                <Muted>{t('account.profile.weighHint')}</Muted>
              </Card>
            ),
          },
          {
            key: 'language',
            weight: 2,
            node: (
              <Card>
                <H2>{t('lang.setting')}</H2>
                <Row>
                  {(
                    [
                      [undefined, t('lang.automatic')],
                      ['en', t('lang.english')],
                      ['es', t('lang.spanish')],
                    ] as [Lang | undefined, string][]
                  ).map(([l, label]) => (
                    <Chip key={l ?? 'auto'} label={label} active={p.language === l} onPress={() => persist({ language: l })} />
                  ))}
                </Row>
                {!p.language && <Muted>{t('lang.fromDevice', { language: deviceLang === 'es' ? t('lang.spanish') : t('lang.english') })}</Muted>}
                {lang === 'es' && <Muted>{t('lang.hint')}</Muted>}
              </Card>
            ),
          },
          {
            key: 'appearance',
            weight: 2,
            node: (
              <Card>
                <H2>{t('account.appearance.title')}</H2>
                <Muted>{t('account.appearance.hint')}</Muted>
                <Row>
                  {(
                    [
                      ['system', t('account.appearance.system')],
                      ['light', t('account.appearance.light')],
                      ['dark', t('account.appearance.dark')],
                    ] as [ThemePref, string][]
                  ).map(([t, label]) => (
                    <Chip
                      key={t}
                      label={label}
                      active={theme.pref === t}
                      onPress={() => {
                        // Switch now; saving to the profile follows.
                        theme.setPref(t);
                        persist({ theme: t === 'system' ? undefined : t });
                      }}
                    />
                  ))}
                </Row>
              </Card>
            ),
          },
          { key: 'drinks', weight: 2.5, node: <DrinksSettings /> },
          {
            key: 'reminders',
            weight: 4.5,
            node: (
              <Card>
                <H2>{t('account.profile.expiringTitle')}</H2>
                <Muted>{t('account.profile.expiringHint')}</Muted>
                <Row>
                  {[1, 2, 3, 4, 5].map((d) => (
                    <Chip
                      key={d}
                      label={t('common.days', { count: d })}
                      active={p.expiryWarnDays === d}
                      onPress={() => persist({ expiryWarnDays: d })}
                    />
                  ))}
                </Row>
                <Muted>{t('account.profile.reminderTime')}</Muted>
                <Row>
                  {[15, 16, 17, 18].map((h) => (
                    <Chip
                      key={h}
                      label={t('account.profile.pm', { hour: h - 12 })}
                      active={p.notifyHour === h && p.notifyMinute === 0}
                      onPress={() => persist({ notifyHour: h, notifyMinute: 0 })}
                    />
                  ))}
                </Row>
                <Button label={t('account.profile.turnOnReminders')} kind="secondary" onPress={() => ensurePermission().then(() => refresh())} />
              </Card>
            ),
          },
          { key: 'plan-reminder', weight: 4, node: <PlanReminderSettings /> },
          { key: 'cook-reminder', weight: 3, node: <CookReminderSettings /> },
          { key: 'budget', weight: 3, node: <BudgetSettings /> },
        ]}
      />
      <Text style={{ color: C.muted, textAlign: 'center' }}>
        {t('account.profile.rated', { count: ratings.length })}
      </Text>
    </Page>
  );
}
