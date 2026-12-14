// First-run setup: about a minute from an empty app to Tonight → "You can make".
// 1 staples, 2 allergies & dislikes (+ people you cook for), 3 add food, 4 done.
// Opens by itself once on a fresh start (components/useFirstRun); Taste & settings →
// "Run setup again" opens it any time. Every step can be skipped. Everything is saved
// in the usual profile and My Food, exactly as if it was entered on those screens.

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { setFirstRunState } from '../db/firstRun';
import {
  ALLERGY_CHOICES,
  DISLIKE_CHOICES,
  FOOD_CHOICES,
  SETUP_STEPS,
  STAPLE_CHOICES,
  addTyped,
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

type Step = 0 | 1 | 2 | 3;

export default function Setup() {
  const C = useColors();
  const db = useSQLiteContext();
  const { profile, items, refresh } = useAppData();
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
    <Page title="Get started" subtitle="A minute of setup, then see what you can cook tonight." maxWidth={780}>
      <Progress step={step} onPick={(s) => s < step && setStep(s)} />
      {step === 0 && (
        <StepCard
          title="What do you always have?"
          hint="Staples are assumed on hand, so recipes that need them still count as ready. They don't count toward 2- or 3-ingredient recipes."
        >
          <ChipPicker
            choices={choicesWith(STAPLE_CHOICES, staples)}
            chosen={staples}
            onChange={setStaples}
            placeholder="Add more, e.g. maple syrup, sriracha"
            label="Add a staple"
          />
        </StepCard>
      )}
      {step === 0 && <KitchenGear />}
      {step === 1 && (
        <>
          <StepCard title="Anything to avoid?" hint="Allergies are a hard rule: never suggested. Groups like dairy, gluten and nuts include the foods that contain them.">
            <ChipPicker
              choices={choicesWith(ALLERGY_CHOICES, allergies)}
              chosen={allergies}
              onChange={setAllergies}
              placeholder="Other allergies, e.g. kiwi"
              label="Add an allergy"
            />
            <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, marginTop: 6 }}>Don&apos;t suggest</Text>
            <Muted>Foods you don&apos;t like are strongly avoided.</Muted>
            <ChipPicker
              choices={choicesWith(DISLIKE_CHOICES, dislikes)}
              chosen={dislikes}
              onChange={setDislikes}
              placeholder="Other foods, e.g. anchovies"
              label="Add a dislike"
            />
          </StepCard>
          <CookingForOthers />
        </>
      )}
      {step === 2 && <AddFood db={db} refresh={refresh} count={items.length} names={items.map((i) => i.name)} />}
      {step === 3 && <Done />}

      <View style={{ flexDirection: wide ? 'row' : 'column-reverse', gap: 10, justifyContent: 'space-between', alignItems: wide ? 'center' : 'stretch' }}>
        <Row>
          {step > 0 && step < 3 && <Chip label="‹ Back" onPress={() => setStep((s) => (s - 1) as Step)} />}
          <Chip label="Skip setup" onPress={() => leave('skipped')} />
        </Row>
        {step < 3 ? (
          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 10 }}>
            {step !== 2 && <Button label="Skip this step" kind="secondary" onPress={() => next(false)} />}
            <Button label={step === 2 ? (items.length ? 'Next' : 'Skip for now') : 'Save and continue'} onPress={() => next(step !== 2)} />
          </View>
        ) : (
          <Button label="Show me what I can make" onPress={() => leave('done')} />
        )}
      </View>
    </Page>
  );
}

function Progress({ step, onPick }: { step: Step; onPick: (s: Step) => void }) {
  const C = useColors();
  return (
    <View accessibilityRole="progressbar" accessibilityLabel={`Step ${step + 1} of ${SETUP_STEPS.length}: ${SETUP_STEPS[step]}`} style={{ gap: 6 }}>
      <Text style={{ color: C.muted, fontSize: 13 }}>
        Step {step + 1} of {SETUP_STEPS.length} · {SETUP_STEPS[step]}
      </Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {SETUP_STEPS.map((name, i) => (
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
          <Chip key={c} label={on(c) ? `✓ ${c}` : c} active={on(c)} onPress={() => onChange(toggleIn(chosen, c))} />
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
        <Chip label="Add" onPress={add} />
      </Row>
    </>
  );
}

/** "Cooking for" basics: the Household screen's people editor, folded away until wanted. */
function CookingForOthers() {
  const { people } = useAppData();
  const [open, setOpen] = useState(people.length > 0);
  if (open) return <HouseholdPeople />;
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <H2>Cooking for kids or others?</H2>
          <Muted>Add their allergies and portion sizes. Optional; you can do it later on Household.</Muted>
        </View>
        <Chip label="Add people" onPress={() => setOpen(true)} />
      </Row>
    </Card>
  );
}

/** Optional: special tools you have (air fryer, slow cooker...), folded away until wanted. Saves as you tap. */
function KitchenGear() {
  const { profile } = useAppData();
  const [open, setOpen] = useState(profile.gear !== undefined);
  if (open) {
    return (
      <Card>
        <GearPicker title="Your kitchen gear (optional)" />
      </Card>
    );
  }
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <H2>Have an air fryer or slow cooker?</H2>
          <Muted>Tick your kitchen gear to see recipes you can make with it. Optional; you can do it later on Taste &amp; settings.</Muted>
        </View>
        <Chip label="Pick gear" onPress={() => setOpen(true)} />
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
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const voice = useVoiceAdd();
  // Quick add tidies names ("eggs" → "egg"), so remember which chips were tapped too.
  const [tapped, setTapped] = useState<string[]>([]);
  const have = new Set([...names.map((n) => n.toLowerCase()), ...tapped]);

  async function add(t: string) {
    if (!t.trim() || busy) return;
    setBusy(true);
    try {
      const added = await addFoodText(db, t);
      if (added.length) {
        if (FOOD_CHOICES.includes(t)) setTapped((xs) => [...xs, t]);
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
      <StepCard title="What food do you have?" hint="Add a few things from your fridge and cupboard. The more you add, the more you can make.">
        <Row>
          {FOOD_CHOICES.map((f) =>
            have.has(f) ? <Chip key={f} label={`✓ ${f}`} active /> : <Chip key={f} label={`+ ${f}`} onPress={() => add(f)} />,
          )}
        </Row>
        <Row style={{ flexWrap: 'nowrap' }}>
          <Input
            value={text}
            onChangeText={setText}
            placeholder="2 onions, milk, half a bag of spinach"
            accessibilityLabel="Type food to add"
            returnKeyType="done"
            onSubmitEditing={() => add(text)}
            style={{ flex: 1, minWidth: 0 }}
          />
          {voice.button}
        </Row>
        {voice.panel}
        <Button label="Add" onPress={() => add(text)} disabled={!text.trim() || busy} />
        <Muted>Dates are estimated from the type of food. You can fix them later on My Food.</Muted>
      </StepCard>

      <Card>
        <H2>Or add a lot at once</H2>
        <Button label="Import a list" kind="secondary" onPress={() => router.push({ pathname: '/import-list', params: { from: 'setup' } })} />
        <Muted>Paste notes from Google Keep, Notes or a doc. Read on this device; no AI needed for most lists.</Muted>
        <Button
          label="📷 Photo of your food (uses AI)"
          kind="secondary"
          onPress={() => router.push({ pathname: '/scan', params: { mode: 'photo', from: 'setup' } })}
        />
        <Muted>
          {aiConfigured()
            ? 'Your photo is sent to FridgeChef’s AI to list the food it sees. It uses 1 of your daily AI requests, and you check the list before anything is added. On the web you need to be signed in.'
            : 'Needs the AI server, which isn’t set up in this copy of the app.'}
        </Muted>
      </Card>

      <Card>
        <H2>
          In your kitchen: {count} food{count === 1 ? '' : 's'}
        </H2>
        <Muted>{count ? names.slice(0, 30).join(', ') + (count > 30 ? ', …' : '') : 'Nothing yet. Tap a few foods above to start.'}</Muted>
      </Card>
    </>
  );
}

function Done() {
  const C = useColors();
  const { items, planningProfile, tasteRatings, allRecipes, bankVersions } = useAppData();
  const ready = useMemo(
    () => suggest(withVersions(allRecipes, bankVersions, {}), items, planningProfile, tasteRatings, { canBuy: 0 }).filter((s) => s.missing.length === 0),
    [allRecipes, bankVersions, items, planningProfile, tasteRatings],
  );
  return (
    <StepCard title={items.length ? 'You’re all set' : 'Almost there'}>
      {items.length === 0 ? (
        <Muted>Add some food on My Food and Tonight will show what you can make with it.</Muted>
      ) : ready.length ? (
        <>
          <Text style={{ fontSize: 17, color: C.text }}>
            You can make <Text style={{ fontWeight: '700', color: C.primary }}>{ready.length}</Text> dish{ready.length === 1 ? '' : 'es'} with what you have
            right now, like:
          </Text>
          {ready.slice(0, 3).map((s) => (
            <Text key={s.recipe.id} style={{ fontSize: 16, color: C.text }}>
              • {s.recipe.title}
            </Text>
          ))}
        </>
      ) : (
        <Muted>Nothing ready from just these yet. Tonight also shows dishes that need 1 to 3 more things, and what to pick up.</Muted>
      )}
      <Muted>Change any of this later on Taste &amp; settings, or run the setup again from there.</Muted>
    </StepCard>
  );
}
