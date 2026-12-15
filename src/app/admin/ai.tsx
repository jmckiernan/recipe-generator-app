// Admin → AI: switch every AI feature (or, for maintenance, every online feature)
// off and on (app_settings ai_pause), cap what AI costs a day for the whole app
// (ai_daily_budget_usd), pick the Claude model and effort for each AI feature
// (ai_models), and choose when Tonight offers AI ideas. The server reads the first
// three within a minute: while paused or over the cap, AI requests get a friendly
// message and nothing is sent to the AI.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from '../../db/context';
import { useAppData } from '../../state';
import { getSupabase } from '../../sync/supabase';
import { AI_OFFER_RANGE, DEFAULT_APP_SETTINGS, saveAiOfferMin, supabaseSettingsRemote } from '../../sync/appSettings';
import { saveSetting } from '../../sync/adminControls';
import { usd } from '../../sync/adminStats';
import {
  ADMIN_SETTING_KEYS,
  AI_BUDGET_RANGE,
  AI_EFFORTS,
  AI_FEATURE_IDS,
  AI_FEATURE_TASK,
  AI_MODEL_CHOICES,
  AI_MODEL_INFO,
  AI_PAUSE_MESSAGE_MAX,
  type AiFeatureId,
  type AiModelChoice,
  type AiModelSettings,
  type AiPause,
  checkWhole,
  dailyRequestCap,
  DEFAULT_MAINTENANCE_MESSAGE,
  DEFAULT_PAUSE_MESSAGE,
  defaultEffort,
  type Effort,
  effectiveModel,
  modelName,
  type PauseScope,
} from '../../domain/adminSettings';
import { ADMIN_FEATURES } from '../../domain/adminUsers';
import { confirm } from '../../components/confirm';
import { AdminPage, Field, Loading, NoteLine, useAction } from '../../components/admin/AdminPage';
import { useAdminSettings, useAdminStats } from '../../components/admin/hooks';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from '../../components/ui';

type Action = ReturnType<typeof useAction>;

export default function AdminAi() {
  return (
    <AdminPage title="AI">
      <AiSections />
    </AdminPage>
  );
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function AiSections() {
  const s = useAdminSettings();
  const stats = useAdminStats();
  // Here, not in the cards: they start again after each save, and their result lines stay.
  const pauseAct = useAction();
  const budgetAct = useAction();
  const modelsAct = useAction();
  return (
    <>
      {!s.settings || s.error ? (
        <Card>
          <Loading error={s.error} />
        </Card>
      ) : (
        <>
          {/* Keyed by what's saved, so the boxes start from it again after each save. */}
          <PauseCard key={JSON.stringify(s.settings.aiPause)} saved={s.settings.aiPause} reload={s.reload} act={pauseAct} />
          <BudgetCard key={s.settings.aiDailyBudgetUsd} saved={s.settings.aiDailyBudgetUsd} reload={s.reload} act={budgetAct} stats={stats} />
          <ModelsCard key={modelsKey(s.settings.aiModels)} saved={s.settings.aiModels} reload={s.reload} act={modelsAct} stats={stats} />
        </>
      )}
      <AiOfferSetting />
    </>
  );
}

function PauseCard({ saved, reload, act }: { saved: AiPause; reload: () => void; act: Action }) {
  const C = useColors();
  const [message, setMessage] = useState(saved.message);
  const [messageEs, setMessageEs] = useState(saved.messageEs);
  const [scope, setScope] = useState<PauseScope>(saved.scope);

  const words = { message: message.trim(), messageEs: messageEs.trim() };
  const changed = words.message !== saved.message || words.messageEs !== saved.messageEs || scope !== saved.scope;
  const everything = scope === 'all';
  const standard = everything ? DEFAULT_MAINTENANCE_MESSAGE : DEFAULT_PAUSE_MESSAGE;

  const save = (paused: boolean, done: string) =>
    act.run(async () => {
      await saveSetting(ADMIN_SETTING_KEYS.aiPause, { paused, scope, ...words });
      reload();
      return done;
    });

  const pause = async () => {
    const ok = everything
      ? await confirm(
          'Pause every online feature?',
          'AI features, recipe links, YouTube and Instagram imports stop for everyone until you turn them back on. Food, recipes and plans already on phones keep working, and so do sign-in, billing and invites.',
          'Pause everything',
        )
      : await confirm('Pause every AI feature?', 'AI ideas, AI recipes, scanning, food photos and video recipes stop for everyone until you turn them back on.', 'Pause AI');
    if (ok) await save(true, 'Paused. The server stops requests within a minute.');
  };

  const status = !saved.paused ? 'AI is on' : saved.scope === 'all' ? 'Every online feature is paused (maintenance)' : 'AI is paused for everyone';

  return (
    <Card>
      <H2>Pause AI</H2>
      <Muted>
        An off switch for every AI feature at once, for an outage, a surprise bill or a bad answer you need to stop. Everything else keeps working,
        and paused requests don&apos;t count against anyone&apos;s daily limit. For maintenance, pause every online feature instead.
      </Muted>
      <Text style={{ color: saved.paused ? C.danger : C.primary, fontSize: 16, fontWeight: '700' }}>{status}</Text>
      <Row>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Pausing stops</Text>
        <Chip label="AI features" active={!everything} onPress={() => setScope('ai')} />
        <Chip label="Every online feature" active={everything} onPress={() => setScope('all')} />
      </Row>
      {everything ? (
        <Muted>
          Also recipe links, YouTube and Instagram imports: everything that goes through the app&apos;s server. Sign-in, billing, invites, sharing and
          Admin keep working, so you can always turn it back on. To tell people ahead of time, add an announcement under Admin → Content.
        </Muted>
      ) : null}
      <Input value={message} onChangeText={setMessage} placeholder={standard} maxLength={AI_PAUSE_MESSAGE_MAX} multiline accessibilityLabel="Message while paused" />
      <Input
        value={messageEs}
        onChangeText={setMessageEs}
        placeholder="The same in Spanish (optional; blank = the standard Spanish message)"
        maxLength={AI_PAUSE_MESSAGE_MAX}
        multiline
        accessibilityLabel="Message while paused, in Spanish"
      />
      <Muted>What people see when they try a paused feature. Leave it blank for the standard one: &ldquo;{standard}&rdquo;</Muted>
      <Row style={{ flexWrap: 'wrap' }}>
        {saved.paused ? (
          <Button label={act.busy ? 'Working…' : saved.scope === 'all' ? 'Turn everything back on' : 'Turn AI back on'} onPress={() => save(false, 'Back on (within a minute).')} disabled={act.busy} />
        ) : (
          <Button label={act.busy ? 'Working…' : everything ? 'Pause everything now' : 'Pause AI now'} kind="danger" onPress={pause} disabled={act.busy} />
        )}
        {changed && <Button label="Save the changes" kind="secondary" onPress={() => save(saved.paused, 'Saved.')} disabled={act.busy} />}
      </Row>
      <NoteLine note={act.note} />
    </Card>
  );
}

function BudgetCard({
  saved,
  reload,
  act,
  stats: { stats, error: statsError },
}: {
  saved: number;
  reload: () => void;
  act: Action;
  stats: ReturnType<typeof useAdminStats>;
}) {
  const C = useColors();
  const [typed, setTyped] = useState(String(saved));

  const per = stats?.aiCost.perRequestUsd;
  const parsed = checkWhole(typed, AI_BUDGET_RANGE);
  const cap = parsed.ok && per ? dailyRequestCap(parsed.value, per) : undefined;
  const todayKey = new Date().toISOString().slice(0, 10);
  const today = stats?.daily.value?.find((d) => d.day === todayKey);
  // Measured (ai_calls, 0013_ai_calls.sql) once the server records it; else the estimate.
  const spentToday = stats?.aiSpend30?.value?.todayUsd;
  const asOf = stats ? new Date(stats.generatedAt).toLocaleTimeString('en-US', { timeStyle: 'short' }) : '';

  const save = () =>
    act.run(async () => {
      if (!parsed.ok) throw new Error(parsed.error);
      await saveSetting(ADMIN_SETTING_KEYS.aiDailyBudgetUsd, parsed.value);
      reload();
      return parsed.value ? 'Saved. The server applies the cap within a minute.' : 'Saved: no cap.';
    });

  return (
    <Card>
      <H2>Daily AI spending cap</H2>
      <Muted>
        The most the whole app may spend on AI in a day (UTC), in US dollars. Once today&apos;s AI cost reaches it, AI features stop for
        everyone until midnight UTC, with a message saying so. The server adds up what each AI request actually cost (from Claude&apos;s token
        counts and prices); if it can&apos;t read that, it estimates from the number of requests. It isn&apos;t your bill, so set a spend limit in
        the Claude Console too. 0 = no cap.
      </Muted>
      <Field label="Saved cap">{saved ? `$${saved} a day${per ? ` (≈ ${dailyRequestCap(saved, per)} AI requests)` : ''}` : 'No cap'}</Field>
      <Field label="Today so far">
        {spentToday !== undefined && today
          ? `${usd(spentToday)} measured, ${today.aiRequests} AI requests (as of ${asOf})`
          : today && per
            ? `${today.aiRequests} AI requests ≈ ${usd(today.estAiCostUsd)} (as of ${asOf})`
            : statsError
              ? 'Stats aren’t available right now'
              : '…'}
      </Field>
      <Row style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Text style={{ color: C.text, fontSize: 18 }}>$</Text>
        <Input value={typed} onChangeText={setTyped} keyboardType="number-pad" style={{ width: 110 }} accessibilityLabel="Daily AI cap in dollars" />
        <Muted>{!parsed.ok ? parsed.error : parsed.value === 0 ? 'no cap' : cap !== undefined ? `≈ ${cap} AI requests a day` : 'a day'}</Muted>
      </Row>
      {per ? (
        <Muted>
          The request counts beside the cap are estimates: about ${per.toFixed(4)} per AI request (typical request sizes at the default model&apos;s
          prices).
        </Muted>
      ) : null}
      <Button label={act.busy ? 'Saving…' : 'Save cap'} onPress={save} disabled={act.busy || typed.trim() === String(saved)} />
      <NoteLine note={act.note} />
    </Card>
  );
}

/** The saved choices in a fixed order, so the card can tell when something changed. */
function modelsKey(v: AiModelSettings): string {
  return JSON.stringify(AI_FEATURE_IDS.map((id) => [id, v[id]?.model ?? null, v[id]?.effort ?? null]));
}

const SHORT_NAME: Record<AiModelChoice, string> = { 'claude-haiku-5-5': 'Haiku', 'claude-sonnet-5-5': 'Sonnet', 'claude-opus-5-5': 'Opus' };
const EFFORT_LABEL: Record<Effort, string> = { low: 'Low', medium: 'Medium', high: 'High' };

function ModelsCard({
  saved,
  reload,
  act,
  stats: { stats },
}: {
  saved: AiModelSettings;
  reload: () => void;
  act: Action;
  stats: ReturnType<typeof useAdminStats>;
}) {
  const C = useColors();
  const [value, setValue] = useState<AiModelSettings>(saved);
  const defaults = stats?.serverConfig?.aiModels;
  const changed = modelsKey(value) !== modelsKey(saved);
  const anyPicked = AI_FEATURE_IDS.some((id) => value[id]?.model || value[id]?.effort);

  const pickModel = (id: AiFeatureId, model: AiModelChoice | undefined) => {
    act.setNote(undefined);
    setValue((v) => {
      const next = { ...v };
      if (!model) delete next[id];
      // A new model starts at its usual effort; the admin can change it after.
      else next[id] = { model, effort: v[id]?.model === model ? v[id]?.effort : defaultEffort(AI_FEATURE_TASK[id], model) };
      return next;
    });
  };
  const pickEffort = (id: AiFeatureId, effort: Effort) => {
    act.setNote(undefined);
    setValue((v) => ({ ...v, [id]: { ...v[id], effort } }));
  };

  const save = () =>
    act.run(async () => {
      const out: AiModelSettings = {};
      for (const id of AI_FEATURE_IDS) if (value[id]?.model || value[id]?.effort) out[id] = value[id];
      await saveSetting(ADMIN_SETTING_KEYS.aiModels, out);
      reload();
      return 'Saved. The server uses it within a minute.';
    });

  const prices = AI_MODEL_CHOICES.map((m) => `${AI_MODEL_INFO[m].name} $${AI_MODEL_INFO[m].input} / $${AI_MODEL_INFO[m].output}`).join(', ');

  return (
    <Card>
      <H2>AI model for each feature</H2>
      <Muted>
        Which Claude model answers each AI feature, and how hard it thinks (effort). &ldquo;Server default&rdquo; follows the Netlify settings
        (AI_MODEL_RECIPES, AI_MODEL_READING): {defaults ? `recipes on ${modelName(defaults.recipes.model)} (${defaults.recipes.effort} effort), reading on ${modelName(defaults.reading.model)} (${defaults.reading.effort} effort)` : 'loading…'}
        . Bigger models write better recipes but cost much more: Sonnet about 20 times Haiku, Opus about 40 times. Higher effort uses more
        tokens too. Every request is priced as it happens, so the daily cap above still holds.
      </Muted>
      <Muted>Prices per million tokens in / out: {prices}.</Muted>
      {AI_FEATURE_IDS.map((id, i) => {
        const pick = value[id];
        const task = AI_FEATURE_TASK[id];
        const uses = effectiveModel(task, pick, defaults?.[task]);
        return (
          <View key={id} style={{ gap: 6, paddingTop: 10, borderTopWidth: i ? 1 : 0, borderColor: C.border }}>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{ADMIN_FEATURES[id].name}</Text>
            <Row style={{ flexWrap: 'wrap' }}>
              <Chip label="Server default" active={!pick?.model} onPress={() => pickModel(id, undefined)} />
              {AI_MODEL_CHOICES.map((m) => (
                <Chip key={m} label={SHORT_NAME[m]} active={pick?.model === m} onPress={() => pickModel(id, m)} />
              ))}
            </Row>
            {pick?.model ? (
              <Row style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                <Muted>Effort</Muted>
                {AI_EFFORTS.map((e) => (
                  <Chip key={e} label={EFFORT_LABEL[e]} active={pick.effort === e} onPress={() => pickEffort(id, e)} />
                ))}
              </Row>
            ) : null}
            <Muted>{uses ? `Uses ${modelName(uses.model)}, ${uses.effort} effort.` : 'Uses the server default.'}</Muted>
          </View>
        );
      })}
      <Row style={{ flexWrap: 'wrap' }}>
        <Button label={act.busy ? 'Saving…' : 'Save models'} onPress={save} disabled={act.busy || !changed} />
        {anyPicked && <Button label="Everything on the server default" kind="secondary" onPress={() => setValue({})} disabled={act.busy} />}
      </Row>
      <NoteLine note={act.note} />
    </Card>
  );
}

function AiOfferSetting() {
  const C = useColors();
  const db = useSQLiteContext();
  const { appSettings, refresh } = useAppData();
  const saved = appSettings.aiOfferMinGoodMatches;
  // Your change over what's saved, so the saved number shows once it's read, also when this
  // is the first page opened.
  const [edited, setEdited] = useState<number>();
  const value = edited ?? saved;
  const act = useAction();

  const save = () =>
    act.run(async () => {
      const sb = getSupabase();
      if (!sb) throw new Error('Admin needs the hosted app.');
      await saveAiOfferMin(db, supabaseSettingsRemote(sb), value);
      await refresh();
      return 'Saved. Open apps pick it up within seconds, others when they next open.';
    });

  const step = (d: number) => setEdited(Math.min(AI_OFFER_RANGE.max, Math.max(AI_OFFER_RANGE.min, value + d)));

  return (
    <Card>
      <H2>When to offer AI ideas</H2>
      <Muted>
        Tonight suggests recipes from the recipe bank first. When fewer of them than this are good matches for someone&apos;s food (they use two of
        their foods, or something about to expire), Tonight offers fresh AI ideas. Higher means more AI calls; 0 never offers. Default{' '}
        {DEFAULT_APP_SETTINGS.aiOfferMinGoodMatches}.
      </Muted>
      <Row style={{ alignItems: 'center' }}>
        <Chip label="−" onPress={() => step(-1)} />
        <Text style={{ fontSize: 28, fontWeight: '700', color: C.text, minWidth: 44, textAlign: 'center' }} accessibilityLabel={`${value} good matches`}>
          {value}
        </Text>
        <Chip label="+" onPress={() => step(1)} />
        <Muted>good matches</Muted>
      </Row>
      <Button label={act.busy ? 'Saving…' : 'Save for everyone'} onPress={save} disabled={act.busy || value === saved} />
      <NoteLine note={act.note} />
    </Card>
  );
}
