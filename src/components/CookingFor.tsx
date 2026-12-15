// "Cooking for" chips on Tonight: whose allergies suggestions avoid (absolute),
// whose dislikes and spice preference rank recipes lower, and how many servings
// that is. Members and people without an account (kids) both count.

import { Text } from 'react-native';
import { Link } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { otherEaters, planTable } from '../domain/household';
import type { Profile } from '../domain/types';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Chip, Row } from './ui';

export function CookingFor() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { household: hh, profile, people, planningProfile, refresh } = useAppData();
  const members = hh.household ? hh.members : [];
  const others = otherEaters(members, people, hh.myUserId);
  if (others.length === 0) return null;

  const cf = profile.cookingFor ?? 'everyone';
  const set = async (next: Profile['cookingFor']) => {
    const p = await getProfile(db);
    await saveProfile(db, { ...p, cookingFor: next });
    await refresh();
  };
  const ids = others.map((o) => o.id);
  const picked = (id: string) => cf === 'everyone' || (Array.isArray(cf) && cf.includes(id));
  const toggle = (id: string) => {
    // Forget people who are no longer in the household.
    const current = cf === 'everyone' ? ids : cf === 'me' ? [] : cf.filter((x) => ids.includes(x));
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    if (next.length === 0) return set('me');
    if (next.length === others.length) return set('everyone');
    return set(next);
  };
  const table = planTable(profile, members, people, cf, hh.myUserId);
  const { dislikes, mild } = planningProfile.cookingForPrefs ?? table.prefs;
  const byPerson = new Map<string, string[]>();
  for (const d of dislikes) byPerson.set(d.who, [...(byPerson.get(d.who) ?? []), d.food]);
  const mildKey =
    mild.length > 1 ? 'tonight.cookingFor.spicyMany' : mild[0] === 'you' ? 'tonight.cookingFor.spicyYou' : 'tonight.cookingFor.spicyOne';

  return (
    <>
      <Row>
        <Text style={{ color: C.muted, fontSize: 14 }}>{t('tonight.cookingFor.label')}</Text>
        <Chip label={t('tonight.cookingFor.everyone')} active={cf === 'everyone'} onPress={() => set('everyone')} />
        <Chip label={t('tonight.cookingFor.justMe')} active={cf === 'me'} onPress={() => set('me')} />
        {others.length > 1 &&
          others.map((e) => <Chip key={e.id} label={e.name} active={cf !== 'everyone' && picked(e.id)} onPress={() => toggle(e.id)} />)}
      </Row>
      {cf !== 'me' && table.summary && (
        <Text style={{ color: C.muted, fontSize: 13 }}>
          {t('tonight.cookingFor.summaryServings', { summary: table.summary, count: table.servings })}
        </Text>
      )}
      {planningProfile.allergies.length > 0 && (
        <Text style={{ color: C.muted, fontSize: 13 }}>{t('tonight.cookingFor.avoiding', { list: planningProfile.allergies.join(', ') })}</Text>
      )}
      {(byPerson.size > 0 || mild.length > 0) && (
        <Text style={{ color: C.muted, fontSize: 13 }}>
          {t('tonight.cookingFor.rankedLower', {
            list: [
              ...[...byPerson].map(([who, foods]) => t('tonight.table.doesntLike', { who, foods: foods.join(', ') })),
              ...(mild.length ? [t(mildKey, { names: mild.map((m) => (m === 'you' ? t('tonight.cookingFor.you') : m)).join(', ') })] : []),
            ].join('; '),
          })}
        </Text>
      )}
      <Link href="/household" style={{ color: C.primary, fontSize: 13 }}>
        {t('tonight.cookingFor.editPeople')}
      </Link>
    </>
  );
}
