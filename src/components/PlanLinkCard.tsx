// "Your plan" card on Taste & settings: opens the Plan screen (src/app/my-plan.tsx).

import { Pressable, Text } from 'react-native';
import { Link } from 'expo-router';
import { useColors, Card, H2, Muted, Row } from './ui';

export function PlanLinkCard() {
  const C = useColors();
  return (
    <Link href="/my-plan" asChild>
      <Pressable>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <H2>Your plan</H2>
            <Text style={{ color: C.primary, fontSize: 22 }}>›</Text>
          </Row>
          <Muted>Today&apos;s AI and YouTube use, and what the paid plan adds</Muted>
        </Card>
      </Pressable>
    </Link>
  );
}
