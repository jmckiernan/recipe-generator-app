// "Taste": likes, dislikes, allergies, staples, stores, favorite restaurants, reminder settings.

import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { useIsAdmin } from '../../sync/useIsAdmin';
import type { Goal, Profile } from '../../domain/types';
import { getProfile, saveProfile } from '../../db/repo';
import { ensurePermission } from '../../notifications';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../../components/ui';
import { Masonry, Page, useGridColumns } from '../../components/layout';
import { PlanLinkCard } from '../../components/PlanLinkCard';
import { FavoriteSitesEditor } from '../../components/FavoriteSitesEditor';
import { CreatorsEditor } from '../../components/CreatorsEditor';
import { RestaurantStatus } from '../../components/RestaurantStatus';
import { STORES } from '../../data/storeMeals';
import { ShareChoices } from '../../components/ShareChoices';
import { sharingSummary } from '../../domain/sharing';
import { DEFAULT_TAKEOUT } from '../../domain/cost';
import { PlanReminderSettings } from '../../components/PlanReminderSettings';
import { CookReminderSettings } from '../../components/CookReminderSettings';
import { BudgetSettings } from '../../components/BudgetSettings';
import { unitSystemFor, unitSystemForLocale, deviceLocale, type UnitSystem } from '../../domain/units';
import { GearPicker } from '../../components/GearPicker';
import { useTheme } from '../../components/useTheme';
import type { ThemePref } from '../../domain/theme';

type ListKey = 'likes' | 'dislikes' | 'allergies' | 'staples' | 'favoriteRestaurants' | 'favoriteSites';

const SECTIONS: {
  key: ListKey;
  title: string;
  hint: string;
  placeholder: string;
}[] = [
  {
    key: 'likes',
    title: 'Foods & cuisines you like',
    hint: 'Used to rank suggestions and find similar foods.',
    placeholder: 'onion, mexican, spicy',
  },
  {
    key: 'dislikes',
    title: "Don't suggest",
    hint: 'Strongly avoided.',
    placeholder: 'mushroom, olives',
  },
  {
    key: 'allergies',
    title: 'Allergies & restrictions',
    hint: 'Hard rule. Never suggested. Groups like dairy, gluten, nuts are expanded.',
    placeholder: 'peanuts, shellfish, dairy',
  },
  {
    key: 'staples',
    title: 'Always on hand',
    hint: "Assumed you have these. They don't count toward 2- or 3-ingredient recipes.",
    placeholder: 'salt, olive oil',
  },
  {
    key: 'favoriteRestaurants',
    title: 'Favorite restaurants',
    hint: 'Copycat recipes from these rank higher and show what you save.',
    placeholder: 'Chipotle, Panera',
  },
  {
    key: 'favoriteSites',
    title: 'Favorite recipe sites',
    hint: 'Find recipes on these that use what you have.',
    placeholder: 'seriouseats.com',
  },
];

export default function ProfileScreen() {
  const C = useColors();
  const theme = useTheme();
  const db = useSQLiteContext();
  const { profile: p, refresh, ratings, household: hh } = useAppData();
  const admin = useIsAdmin();
  const cols = useGridColumns(1, 2);
  const [drafts, setDrafts] = useState<Record<ListKey, string>>({
    likes: '',
    dislikes: '',
    allergies: '',
    staples: '',
    favoriteRestaurants: '',
    favoriteSites: '',
  });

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

  return (
    <Page title="Taste & settings" subtitle="What you like, what to avoid, and how FridgeChef reminds you">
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
                      <H2>Household</H2>
                      <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                    </Row>
                    <Muted>
                      {hh.household
                        ? `${hh.household.name} · ${hh.members.length} member${hh.members.length === 1 ? '' : 's'} · ${sharingSummary(p.share)}`
                        : 'Share your fridge, shopping list, recipes, and more with the people you live with'}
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
                      <H2>My recipes</H2>
                      <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                    </Row>
                    <Muted>Favorites, recipes saved from the web, and everything you&apos;ve rated</Muted>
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
                      <H2>Collections</H2>
                      <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                    </Row>
                    <Muted>Weeknight in 20, high-protein, cuisines, and more, with what you can make now</Muted>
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
                      <H2>Run setup again</H2>
                      <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                    </Row>
                    <Muted>Staples, allergies, and adding food, one step at a time</Muted>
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
                <H2>Stores you shop at</H2>
                <Muted>Easy dinners from a few things at these stores show up on Tonight.</Muted>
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
                    <Text style={{ color: C.primary, fontWeight: '600' }}>See store meals ›</Text>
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
                            <H2>Admin</H2>
                            <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
                          </Row>
                          <Muted>Settings for everyone who uses the app</Muted>
                        </Card>
                      </Pressable>
                    </Link>
                  ),
                },
              ]
            : []),
          ...SECTIONS.map((sec) => ({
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
                  <H2>{sec.title}</H2>
                  <Muted>{sec.hint}</Muted>
                  <FavoriteSitesEditor />
                </Card>
              ) : (
                <Card key={sec.key}>
                  <H2>{sec.title}</H2>
                  <Muted>{sec.hint}</Muted>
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
                      placeholder={sec.placeholder}
                      onSubmitEditing={() => addTo(sec.key)}
                      style={{ flex: 1 }}
                    />
                    <Chip label="Add" onPress={() => addTo(sec.key)} />
                  </Row>
                  {sec.key === 'favoriteRestaurants' && (
                    <RestaurantStatus
                      onAdd={(name) => addTo('favoriteRestaurants', name)}
                      onRemove={(name) => persist({ favoriteRestaurants: p.favoriteRestaurants.filter((x) => x !== name) })}
                    />
                  )}
                </Card>
              ),
          })),
          {
            key: 'creators',
            weight: 4 + Math.ceil(p.favoriteCreators.length / 3),
            node: (
              <Card>
                <H2>Favorite recipe creators</H2>
                <Muted>YouTube channels and Instagram cooks you follow. See their latest recipes in Recipe videos.</Muted>
                <CreatorsEditor />
              </Card>
            ),
          },
          {
            key: 'goal',
            weight: 3.5,
            node: (
              <Card>
                <H2>Your goal</H2>
                <Muted>Sets the default version of every recipe: lighter for cutting, hearty for bulking.</Muted>
                <Row>
                  {(
                    [
                      ['cut', 'Cut (lighter)'],
                      ['maintain', 'Maintain'],
                      ['bulk', 'Bulk (hearty)'],
                    ] as [Goal, string][]
                  ).map(([g, label]) => (
                    <Chip key={g} label={label} active={p.goal === g} onPress={() => persist({ goal: g })} />
                  ))}
                </Row>
                <Muted>Daily protein target:</Muted>
                <Row>
                  {[undefined, 100, 130, 160, 200].map((t) => (
                    <Chip
                      key={t ?? 'none'}
                      label={t ? `${t} g` : 'None'}
                      active={p.proteinTarget === t}
                      onPress={() => persist({ proteinTarget: t })}
                    />
                  ))}
                </Row>
                <Muted>A takeout meal costs me about (for “money saved”):</Muted>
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
                <H2>Units</H2>
                <Muted>For recipe amounts and oven temperatures. Recipes are never changed, only shown this way.</Muted>
                <Row>
                  {(
                    [
                      ['us', 'US (cups, oz, °F)'],
                      ['metric', 'Metric (g, ml, °C)'],
                    ] as [UnitSystem, string][]
                  ).map(([u, label]) => (
                    <Chip key={u} label={label} active={unitSystemFor(p.units) === u} onPress={() => persist({ units: u })} />
                  ))}
                </Row>
                {!p.units && (
                  <Muted>Picked from your device ({unitSystemForLocale(deviceLocale()) === 'metric' ? 'metric' : 'US'}) until you choose.</Muted>
                )}
              </Card>
            ),
          },
          {
            key: 'appearance',
            weight: 2,
            node: (
              <Card>
                <H2>Appearance</H2>
                <Muted>Light or dark colors. System follows your phone or browser.</Muted>
                <Row>
                  {(
                    [
                      ['system', 'System'],
                      ['light', 'Light'],
                      ['dark', 'Dark'],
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
          {
            key: 'reminders',
            weight: 4.5,
            node: (
              <Card>
                <H2>Expiring-soon reminder</H2>
                <Muted>Warn me when food is this many days from expiring:</Muted>
                <Row>
                  {[1, 2, 3, 4, 5].map((d) => (
                    <Chip
                      key={d}
                      label={`${d} day${d > 1 ? 's' : ''}`}
                      active={p.expiryWarnDays === d}
                      onPress={() => persist({ expiryWarnDays: d })}
                    />
                  ))}
                </Row>
                <Muted>Daily reminder time:</Muted>
                <Row>
                  {[15, 16, 17, 18].map((h) => (
                    <Chip
                      key={h}
                      label={`${h - 12} pm`}
                      active={p.notifyHour === h && p.notifyMinute === 0}
                      onPress={() => persist({ notifyHour: h, notifyMinute: 0 })}
                    />
                  ))}
                </Row>
                <Button label="Turn on reminders" kind="secondary" onPress={() => ensurePermission().then(() => refresh())} />
              </Card>
            ),
          },
          { key: 'plan-reminder', weight: 4, node: <PlanReminderSettings /> },
          { key: 'cook-reminder', weight: 3, node: <CookReminderSettings /> },
          { key: 'budget', weight: 3, node: <BudgetSettings /> },
        ]}
      />
      <Text style={{ color: C.muted, textAlign: 'center' }}>
        {ratings.length} recipe{ratings.length === 1 ? '' : 's'} rated. Ratings teach the app what you like.
      </Text>
    </Page>
  );
}
