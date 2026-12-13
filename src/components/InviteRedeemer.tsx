// After someone signs in, applies an invite they opened earlier (/i/<code>).
// Renders nothing. Mounted once in the root layout.

import { useEffect, useRef } from 'react';
import { useAppData } from '../state';
import { redeemPendingInvite } from '../sync/referral';

export function InviteRedeemer() {
  const { household: hh } = useAppData();
  const userId = hh.session?.user.id;
  const tried = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!userId || tried.current === userId) return;
    tried.current = userId;
    void redeemPendingInvite();
  }, [userId]);
  return null;
}
