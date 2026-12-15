// Admin → Invites: the invite-a-friend rules (app_settings referral_rules, read by
// the referral function within a minute). Off hides the invite card and stops new
// codes being used; free time already given stays.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { saveSetting } from '../../sync/adminControls';
import { ADMIN_SETTING_KEYS, checkWhole, DEFAULT_REFERRAL_SETTINGS, REFERRAL_RANGES, type ReferralSettings } from '../../domain/adminSettings';
import { AdminPage, Loading, NoteLine, useAction } from '../../components/admin/AdminPage';
import { useAdminSettings } from '../../components/admin/hooks';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from '../../components/ui';

type NumberKey = keyof typeof REFERRAL_RANGES;

const FIELDS: { key: NumberKey; label: string; help: string }[] = [
  { key: 'bonusDays', label: 'Free days each', help: 'Paid-plan days the friend and the inviter each get when the friend joins.' },
  { key: 'maxAccountAgeDays', label: 'New accounts only, up to (days old)', help: 'A friend can use a code only this soon after making their account (stops old accounts trading codes).' },
  { key: 'maxRewardsPerYear', label: 'Rewards per inviter a year', help: 'Past this many in any 365 days, the friend still gets their days but the inviter doesn’t. 0 = inviters never get days.' },
];

const asText = (s: ReferralSettings) => Object.fromEntries(FIELDS.map((f) => [f.key, String(s[f.key])])) as Record<NumberKey, string>;

export default function AdminInvites() {
  return (
    <AdminPage title="Invites">
      <InviteRules />
    </AdminPage>
  );
}

function InviteRules() {
  const { settings, error, reload } = useAdminSettings();
  // Here, not in the form: the form starts again after each save, and the result line stays.
  const act = useAction();
  if (!settings || error) {
    return (
      <Card>
        <Loading error={error} />
      </Card>
    );
  }
  // Keyed by what's saved, so the boxes start from it again after each save.
  return <InviteForm key={JSON.stringify(settings.referral)} saved={settings.referral} reload={reload} act={act} />;
}

function InviteForm({ saved, reload, act }: { saved: ReferralSettings; reload: () => void; act: ReturnType<typeof useAction> }) {
  const C = useColors();
  const [enabled, setEnabled] = useState(saved.enabled);
  const [typed, setTyped] = useState(asText(saved));
  const same = enabled === saved.enabled && FIELDS.every((f) => typed[f.key].trim() === String(saved[f.key]));
  const isDefault = enabled === DEFAULT_REFERRAL_SETTINGS.enabled && FIELDS.every((f) => typed[f.key].trim() === String(DEFAULT_REFERRAL_SETTINGS[f.key]));

  const save = () =>
    act.run(async () => {
      const next: ReferralSettings = { ...saved, enabled };
      for (const f of FIELDS) {
        const v = checkWhole(typed[f.key], REFERRAL_RANGES[f.key]);
        if (!v.ok) throw new Error(`${f.label}: ${v.error}`);
        next[f.key] = v.value;
      }
      await saveSetting(ADMIN_SETTING_KEYS.referral, next);
      reload();
      return 'Saved. The server uses it within a minute; the invite card updates when people next open it.';
    });

  return (
    <Card>
      <H2>Invite a friend</H2>
      <Muted>
        Everyone gets a link to share. When a friend makes an account and uses it, both get free paid-plan days. Turning invites off hides the card
        and stops codes working (people see that invites are paused); free time already given stays.
      </Muted>
      <Row style={{ alignItems: 'center' }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Invites are</Text>
        <Chip label="On" active={enabled} onPress={() => setEnabled(true)} />
        <Chip label="Off" active={!enabled} onPress={() => setEnabled(false)} />
      </Row>
      {FIELDS.map((f) => (
        <View key={f.key} style={{ gap: 4 }}>
          <Row style={{ alignItems: 'center' }}>
            <Input
              value={typed[f.key]}
              onChangeText={(t) => setTyped((v) => ({ ...v, [f.key]: t }))}
              keyboardType="number-pad"
              style={{ width: 90 }}
              accessibilityLabel={f.label}
            />
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600', flexShrink: 1 }}>{f.label}</Text>
          </Row>
          <Muted>{f.help}</Muted>
        </View>
      ))}
      <Row>
        <Button label={act.busy ? 'Saving…' : 'Save for everyone'} onPress={save} disabled={act.busy || same} />
        {!isDefault && (
          <Button
            label="Back to the defaults"
            kind="secondary"
            onPress={() => {
              setEnabled(DEFAULT_REFERRAL_SETTINGS.enabled);
              setTyped(asText(DEFAULT_REFERRAL_SETTINGS));
            }}
            disabled={act.busy}
          />
        )}
      </Row>
      <Muted>
        Defaults: on, {DEFAULT_REFERRAL_SETTINGS.bonusDays} free days each, accounts up to {DEFAULT_REFERRAL_SETTINGS.maxAccountAgeDays} days old,{' '}
        {DEFAULT_REFERRAL_SETTINGS.maxRewardsPerYear} rewards a year.
      </Muted>
      <NoteLine note={act.note} />
    </Card>
  );
}
