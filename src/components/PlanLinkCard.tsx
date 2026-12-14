// "Your plan" card on Taste & settings: opens the Plan screen (src/app/my-plan.tsx).

import { Pressable, Text } from 'react-native';
import { Link } from 'expo-router';
import { useColors, Card, H2, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function PlanLinkCard() {
  const { t } = useT();
  const C = useColors();
  return (
    <Link href="/my-plan" asChild>
      <Pressable>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <H2>{t('plan.planLink.title')}</H2>
            <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
          </Row>
          <Muted>{t('plan.planLink.body')}</Muted>
        </Card>
      </Pressable>
    </Link>
  );
}
