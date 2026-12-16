// First-run setup: about a minute from an empty app to Tonight → "You can make".
// 1 staples, 2 allergies & dislikes (+ people you cook for), 3 add food, 4 done.
// Opens by itself once on a fresh start (components/useFirstRun); Taste & settings →
// "Run setup again" opens it any time. Every step can be skipped. Everything is saved
// in the usual profile and My Food, exactly as if it was entered on those screens.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { setFirstRunState } from '../db/firstRun';
import {
  ALLERGY_CHOICES,
  DISLIKE_CHOICES,
  FOOD_CHOICES,
  setupSteps,
  STAPLE_CHOICES,
  addTyped,
  choiceLabel,
  choicesWith,
  toggleIn,
} from '../domain/firstRun';
import type { Profile } from '../domain/types';
import { suggest } from '../domain/matcher';
import { withVersions } from '../domain/bankVersions';
import { aiConfigured } from '../ai/client';
import { addFoodText } from '../lib/addFoodText';
import { ensurePermission } from '../notifications';
import { useVoiceAdd } from '../components/VoiceAdd';
import { HouseholdPeople } from '../components/HouseholdPeople';
import { GearPicker } from '../components/GearPicker';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Page, useWide } from '../components/layout';
import { useT } from '../i18n/LanguageProvider';

type Step = 0 | 1 | 2 | 3;

export default function Setup() {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, items, refresh } = useAppData();
  const { t } = useT();
  const wide = useWide();
  const [step, setStep] = useState<Step>(0);
  const [staples, setStaples] = useState<string[]>(profile.staples);
  const [allergies, setAllergies] = useState<string[]>(profile.allergies);
  const [dislikes, setDislikes] = useState<string[]>(profile.dislikes);

  async function persist(patch: Partial<Profile>) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, ...patch });
    await refresh();
  }

  /** Leave the setup: back where it was opened from, or Tonight. */
  async function leave(state: 'done' | 'skipped') {
    await setFirstRunState(db, state);
    // Tonight is the first tab: going there pops the setup off the stack.
    router.dismissTo('/');
  }

  async function next(save: boolean) {
    if (save && step === 0) await persist({ staples });
    if (save && step === 1) await persist({ allergies, dislikes });
    setStep((s) => Math.min(3, s + 1) as Step);
  }

  return (
    <Page title={t('account.setup.title')} subtitle={t('account.setup.subtitle')} maxWidth={780} replayPrivate>
      <Progress step={step} onPick={(s) => s < step && setStep(s)} />
      {step === 0 && (
        <StepCard
          title={t('account.setup.staplesTitle')}
          hint={t('account.setup.staplesHint')}
        >
          <ChipPicker
            choices={choicesWith(STAPLE_CHOICES, staples)}
            chosen={staples}
            onChange={setStaples}
            placeholder={t('account.setup.staplesPlaceholder')}
            label={t('account.setup.addStaple')}
          />
        </StepCard>
      )}
      {step === 0 && <KitchenGear />}
      {step === 1 && (
        <>
          <StepCard title={t('account.setup.avoidTitle')} hint={t('account.setup.avoidHint')}>
            <ChipPicker
              choices={choicesWith(ALLERGY_CHOICES, allergies)}
              chosen={allergies}
              onChange={setAllergies}
              placeholder={t('account.setup.allergiesPlaceholder')}
              label={t('account.setup.addAllergy')}
            />
            <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, marginTop: 6 }}>{t('account.setup.dislikesTitle')}</Text>
            <Muted>{t('account.setup.dislikesHint')}</Muted>
            <ChipPicker
              choices={choicesWith(DISLIKE_CHOICES, dislikes)}
              chosen={dislikes}
              onChange={setDislikes}
              placeholder={t('account.setup.dislikesPlaceholder')}
              label={t('account.setup.addDislike')}
            />
          </StepCard>
          <CookingForOthers />
          <ProteinFirstPick />
        </>
      )}
      {step === 2 && <AddFood db={db} refresh={refresh} count={items.length} names={items.map((i) => i.name)} />}
      {step === 3 && <Done />}

      <View style={{ flexDirection: wide ? 'row' : 'column-reverse', gap: 10, justifyContent: 'space-between', alignItems: wide ? 'center' : 'stretch' }}>
        <Row>
          {step > 0 && step < 3 && <Chip label={t('account.setup.back')} onPress={() => setStep((s) => (s - 1) as Step)} />}
          <Chip label={t('account.setup.skipSetup')} onPress={() => leave('skipped')} />
        </Row>
        {step < 3 ? (
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 10 }}>
            {step !== 2 && <Button label={t('account.setup.skipStep')} kind="secondary" onPress={() => next(false)} />}
            <Button label={step === 2 ? (items.length ? t('common.next') : t('account.setup.skipForNow')) : t('account.setup.saveContinue')} onPress={() => next(step !== 2)} />
          </View>
        ) : (
          <Button label={t('account.setup.showMe')} onPress={() => leave('done')} />
        )}
      </View>
    </Page>
  );
}

function Progress({ step, onPick }: { step: Step; onPick: (s: Step) => void }) {
  const { t } = useT();
  const steps = setupSteps();
  const of = t('account.setup.stepOf', { step: step + 1, total: steps.length });
  const C = useColors();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={`${of}: ${steps[step]}`} style={{ gap: 6 }}>
      <Text style={{ color: C.muted, fontSize: 13 }}>
        {of} · {steps[step]}
      </Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {steps.map((name, i) => (
          <Pressable
            key={name}
            onPress={() => onPick(i as Step)}
            accessibilityLabel={name}
            style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i <= step ? C.primary : C.border }}
          />
        ))}
      </View>
    </View>
  );
}

function StepCard({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  const C = useColors();
  return (
    <Card>
      <Text style={{ fontSize: 22, fontWeight: '700', color: C.text }}>{title}</Text>
      {hint ? <Muted>{hint}</Muted> : null}
      {children}
    </Card>
  );
}

function ChipPicker({
  choices,
  chosen,
  onChange,
  placeholder,
  label,
}: {
  choices: string[];
  chosen: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  label: string;
}) {
  const { t } = useT();
  const [text, setText] = useState('');
  const on = (c: string) => chosen.some((x) => x.toLowerCase() === c.toLowerCase());
  const add = () => {
    onChange(addTyped(chosen, text));
    setText('');
  };
  return (
    <>
      <Row>
        {choices.map((c) => (
          <Chip key={c} label={on(c) ? `✓ ${choiceLabel(c)}` : choiceLabel(c)} active={on(c)} onPress={() => onChange(toggleIn(chosen, c))} />
        ))}
      </Row>
      <Row style={{ flexWrap: 'nowrap' }}>
        <Input
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          accessibilityLabel={label}
          onSubmitEditing={add}
          style={{ flex: 1, minWidth: 0 }}
        />
        <Chip label={t('common.add')} onPress={add} />
      </Row>
    </>
  );
}

/** "Cooking for" basics: the Household screen's people editor, folded away until wanted. */
function CookingForOthers() {
  const { people } = useAppData();
  const { t } = useT();
  const [open, setOpen] = useState(people.length > 0);
  if (open) return <HouseholdPeople />;
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <H2>{t('account.setup.othersTitle')}</H2>
          <Muted>{t('account.setup.othersHint')}</Muted>
        </View>
        <Chip label={t('account.setup.addPeople')} onPress={() => setOpen(true)} />
      </Row>
    </Card>
  );
}

/** Protein first (domain/protein), off unless picked. Saves as you tap. */
function ProteinFirstPick() {
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const { t } = useT();
  async function set(on: boolean) {
    const current = await getProfile(db);
    await saveProfile(db, { ...current, proteinFirst: on });
    await refresh();
  }
  return (
    <Card>
      <H2>{t('account.setup.proteinAsk')}</H2>
      <Muted>{t('account.setup.proteinHint')}</Muted>
      <Row>
        <Chip label={t('common.off')} active={!profile.proteinFirst} onPress={() => set(false)} />
        <Chip label={t('common.on')} active={!!profile.proteinFirst} onPress={() => set(true)} />
      </Row>
    </Card>
  );
}

/** Optional: special tools you have (air fryer, slow cooker...), folded away until wanted. Saves as you tap. */
function KitchenGear() {
  const { profile } = useAppData();
  const { t } = useT();
  const [open, setOpen] = useState(profile.gear !== undefined);
  if (open) {
    return (
      <Card>
        <GearPicker title={t('account.setup.gearTitle')} />
      </Card>
    );
  }
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <H2>{t('account.setup.gearAsk')}</H2>
          <Muted>{t('account.setup.gearHint')}</Muted>
        </View>
        <Chip label={t('account.setup.pickGear')} onPress={() => setOpen(true)} />
      </Row>
    </Card>
  );
}

function AddFood({
  db,
  refresh,
  count,
  names,
}: {
  db: ReturnType<typeof useSQLiteContext>;
  refresh: () => Promise<void>;
  count: number;
  names: string[];
}) {
  const { t } = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const voice = useVoiceAdd();
  // Quick add tidies names ("eggs" → "egg"), so remember which chips were tapped too.
  const [tapped, setTapped] = useState<string[]>([]);
  const have = new Set([...names.map((n) => n.toLowerCase()), ...tapped]);

  async function add(food: string) {
    if (!food.trim() || busy) return;
    setBusy(true);
    try {
      const added = await addFoodText(db, food);
      if (added.length) {
        if (FOOD_CHOICES.includes(food)) setTapped((xs) => [...xs, food]);
        else setText('');
        await refresh();
        ensurePermission().catch(() => {});
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <StepCard title={t('account.setup.foodTitle')} hint={t('account.setup.foodHint')}>
        <Row>
          {FOOD_CHOICES.map((f) =>
            have.has(f) ? <Chip key={f} label={`✓ ${choiceLabel(f)}`} active /> : <Chip key={f} label={`+ ${choiceLabel(f)}`} onPress={() => add(f)} />,
          )}
        </Row>
        <Row style={{ flexWrap: 'nowrap' }}>
          <Input
            value={text}
            onChangeText={setText}
            placeholder={t('account.setup.foodPlaceholder')}
            accessibilityLabel={t('account.setup.typeFoodA11y')}
            returnKeyType="done"
            onSubmitEditing={() => add(text)}
            style={{ flex: 1, minWidth: 0 }}
          />
          {voice.button}
        </Row>
        {voice.panel}
        <Button label={t('common.add')} onPress={() => add(text)} disabled={!text.trim() || busy} />
        <Muted>{t('account.setup.datesHint')}</Muted>
      </StepCard>

      <Card>
        <H2>{t('account.setup.bulkTitle')}</H2>
        <Button label={t('account.setup.importList')} kind="secondary" onPress={() => router.push({ pathname: '/import-list', params: { from: 'setup' } })} />
        <Muted>{t('account.setup.importHint')}</Muted>
        <Button
          label={t('account.setup.photo')}
          kind="secondary"
          onPress={() => router.push({ pathname: '/scan', params: { mode: 'photo', from: 'setup' } })}
        />
        <Muted>
          {aiConfigured()
            ? t('account.setup.photoHint')
            : t('account.setup.photoNoAi')}
        </Muted>
      </Card>

      <Card>
        <H2>{t('account.setup.inKitchen', { count })}</H2>
        <Muted>{count ? names.slice(0, 30).join(', ') + (count > 30 ? ', …' : '') : t('account.setup.nothingYet')}</Muted>
      </Card>
    </>
  );
}

function Done() {
  const C = useColors();
  const { items, planningProfile, tasteRatings, allRecipes, bankVersions } = useAppData();
  const { t } = useT();
  const ready = useMemo(
    () => suggest(withVersions(allRecipes, bankVersions, { proteinFirst: planningProfile.proteinFirst }), items, planningProfile, tasteRatings, { canBuy: 0 }).filter((s) => s.missing.length === 0),
    [allRecipes, bankVersions, items, planningProfile, tasteRatings],
  );
  return (
    <StepCard title={items.length ? t('account.setup.allSet') : t('account.setup.almost')}>
      {items.length === 0 ? (
        <Muted>{t('account.setup.addSomeFood')}</Muted>
      ) : ready.length ? (
        <>
          <Text style={{ fontSize: 17, color: C.text }}>
            {t('account.setup.canMakeBefore')}
            <Text style={{ fontWeight: '700', color: C.primary }}>{ready.length}</Text>
            {t('account.setup.canMakeAfter', { count: ready.length })}
          </Text>
          {ready.slice(0, 3).map((s) => (
            <Text key={s.recipe.id} style={{ fontSize: 16, color: C.text }}>
              • {s.recipe.title}
            </Text>
          ))}
        </>
      ) : (
        <Muted>{t('account.setup.nothingReady')}</Muted>
      )}
      <Muted>{t('account.setup.changeLater')}</Muted>
    </StepCard>
  );
}
