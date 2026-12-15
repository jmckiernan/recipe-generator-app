// The gear wishlist (domain/gearWishlist), read from and saved to the profile on this
// device. Never synced: the household shares the shopping list, not this.

import { useCallback, useState } from 'react';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { cleanWishlist, gotGear, isWished, removeWish, toggleWish, type GearWish } from '../domain/gearWishlist';
import type { Profile } from '../domain/types';

export function useGearWishlist(): {
  wishlist: GearWish[];
  wished: (id: string) => boolean;
  toggle: (id: string, recipeId?: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  gotIt: (id: string) => Promise<void>;
} {
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const [busy, setBusy] = useState(false);
  const wishlist = cleanWishlist(profile.gearWishlist);

  const update = useCallback(
    async (change: (p: Profile) => Partial<Profile>) => {
      if (busy) return;
      setBusy(true);
      try {
        const current = await getProfile(db);
        await saveProfile(db, { ...current, ...change(current) });
        await refresh();
      } finally {
        setBusy(false);
      }
    },
    [busy, db, refresh],
  );

  return {
    wishlist,
    wished: (id) => isWished(wishlist, id),
    toggle: (id, recipeId) => update((p) => ({ gearWishlist: toggleWish(p.gearWishlist, id, recipeId) })),
    remove: (id) => update((p) => ({ gearWishlist: removeWish(p.gearWishlist, id) })),
    gotIt: (id) => update((p) => gotGear(p, id)),
  };
}
