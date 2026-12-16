// Sign-in, households, and the Supabase side of sync.

import type { SupabaseClient } from '@supabase/supabase-js';
import { MissingTableError, type RemoteStore, type Table, type WireRow } from './engine';
import { isPortionSize, legacyPortion, normalizeInviteCode, type Member, type PortionSize } from '../domain/household';
import { t } from '../i18n';

export interface Household {
  id: string;
  name: string;
  inviteCode: string;
}

const fail = (error: { message: string } | null) => {
  if (error) throw new Error(error.message);
};

// ---------- Sign in with an emailed 6-digit code ----------

/** Where sign-in links and Google should send people back to (the site they're on). */
function returnUrl(): string | undefined {
  if (typeof window === 'undefined' || !window.location?.origin) return undefined;
  return `${window.location.origin}/household`;
}

export async function sendCode(sb: SupabaseClient, email: string): Promise<void> {
  const { error } = await sb.auth.signInWithOtp({
    email: email.trim().toLowerCase(),
    // The email has both a 6-digit code and a link; the link returns to this site.
    options: { shouldCreateUser: true, emailRedirectTo: returnUrl() },
  });
  fail(error);
}

/** Web: go to Google, then come back here signed in. */
export async function signInWithGoogle(sb: SupabaseClient): Promise<void> {
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: returnUrl(), queryParams: { prompt: 'select_account' } },
  });
  fail(error);
}

export async function verifyCode(sb: SupabaseClient, email: string, code: string): Promise<void> {
  const { error } = await sb.auth.verifyOtp({
    email: email.trim().toLowerCase(),
    token: code.replace(/\D/g, ''),
    type: 'email',
  });
  fail(error);
}

// ---------- Households ----------

interface HouseholdRow {
  id: string;
  name: string;
  invite_code: string;
}
const toHousehold = (r: HouseholdRow): Household => ({ id: r.id, name: r.name, inviteCode: r.invite_code });

export async function myHousehold(sb: SupabaseClient, userId: string): Promise<Household | null> {
  const { data: m, error } = await sb.from('household_members').select('household_id').eq('user_id', userId).maybeSingle();
  fail(error);
  if (!m) return null;
  const { data: h, error: e2 } = await sb.from('households').select('id, name, invite_code').eq('id', m.household_id).single();
  fail(e2);
  return toHousehold(h as HouseholdRow);
}

interface MemberRow {
  user_id: string;
  display_name: string;
  allergies: string[] | null;
  // Columns from 0010_household_people; missing on a household database that hasn't run it.
  dislikes?: string[] | null;
  portion?: string | null;
  mild?: boolean | null;
}

export function toMember(r: MemberRow): Member {
  return {
    userId: r.user_id,
    displayName: r.display_name,
    allergies: r.allergies ?? [],
    dislikes: r.dislikes ?? [],
    portion: isPortionSize(r.portion) ? r.portion : 'adult',
    mild: !!r.mild,
  };
}

export async function listMembers(sb: SupabaseClient, householdId: string): Promise<Member[]> {
  // select * so this works before and after 0010 adds dislikes, portion and mild.
  const { data, error } = await sb.from('household_members').select('*').eq('household_id', householdId).order('joined_at');
  fail(error);
  return ((data ?? []) as MemberRow[]).map(toMember);
}

export async function createHousehold(sb: SupabaseClient, name: string, displayName: string): Promise<Household> {
  const { data, error } = await sb.rpc('create_household', { p_name: name, p_display_name: displayName });
  fail(error);
  return toHousehold(data as HouseholdRow);
}

export async function joinHousehold(sb: SupabaseClient, code: string, displayName: string): Promise<Household> {
  const { data, error } = await sb.rpc('join_household', { p_code: normalizeInviteCode(code), p_display_name: displayName });
  if (error) throw new Error(joinErrorMessage(error.message));
  // A wrong code gets an empty answer (0020_household_join_guard.sql counts wrong codes, and
  // an error would undo the count): null, or a row with no id.
  const row = data as HouseholdRow | null;
  if (!row?.id) throw new Error(t('account.household.noSuchCode'));
  return toHousehold(row);
}

/** The database's join errors (English), in the app's language. */
export function joinErrorMessage(message: string): string {
  if (/^No household with that code/i.test(message)) return t('account.household.noSuchCode');
  if (/^Too many wrong codes/i.test(message)) return t('account.household.tooManyCodes');
  if (/^You are already in a household/i.test(message)) return t('account.household.alreadyInHousehold');
  return message;
}

export async function leaveHousehold(sb: SupabaseClient): Promise<void> {
  const { error } = await sb.rpc('leave_household');
  fail(error);
}

export async function updateMe(sb: SupabaseClient, displayName: string, allergies: string[]): Promise<void> {
  const { error } = await sb.rpc('update_my_member', { p_display_name: displayName, p_allergies: allergies });
  fail(error);
}

/** "function … does not exist" / "Could not find the function … in the schema cache". */
const missingFunction = (m: string) => /function .* does not exist|could not find the function/i.test(m);

/**
 * Share your dislikes, portion and spice preference with the household.
 * Returns false (and changes nothing) if the household database hasn't run 0010 yet.
 */
export async function updateMyPrefs(
  sb: SupabaseClient,
  prefs: { dislikes: string[]; portion: PortionSize; mild: boolean },
): Promise<boolean> {
  const { error } = await sb.rpc('update_my_member_prefs', { p_dislikes: prefs.dislikes, p_portion: prefs.portion, p_mild: prefs.mild });
  if (error && missingFunction(error.message)) return false;
  fail(error);
  return true;
}

// ---------- Sync transport ----------

/** "relation does not exist" / "Could not find the table … in the schema cache". */
const missingTable = (m: string) => /relation .* does not exist|could not find the table/i.test(m);

export function supabaseRemote(sb: SupabaseClient): RemoteStore {
  return {
    async upsert(table: Table, rows: WireRow[]) {
      // The server sets updated_at / updated_by itself.
      const clean = rows.map(({ updated_at: _u, ...r }) => r);
      // Recipe ids are the app's own (e.g. "web-…"), so they're unique per household, not globally.
      const onConflict = table === 'recipes' || table === 'bookmarks' ? 'household_id,id' : 'id';
      let { error } = await sb.from(table).upsert(clean, { onConflict });
      if (error && missingTable(error.message)) throw new MissingTableError(error.message);
      const columnMissing = (e: { message: string } | null) => !!e && /column|schema cache/i.test(e.message);
      // Household database not updated for prices yet (0023_prices not run): send items and
      // the history without the receipt line they came off. Each phone still prices them.
      const noPriceId = clean.map(({ price_id: _p, ...r }) => r);
      if (columnMissing(error) && (table === 'items' || table === 'waste_log') && clean.some((r) => 'price_id' in r)) {
        ({ error } = await sb.from(table).upsert(noPriceId, { onConflict }));
        if (!error) return;
      }
      // Household database not updated for food details yet (0002 not run): send the basics.
      if (columnMissing(error) && table === 'items') {
        const basic = noPriceId.map(({ grp: _g, brand: _b, size: _s, opened: _o, date_kind: _d, notes: _n, use_soon: _us, ...r }) => r);
        const retry = await sb.from(table).upsert(basic, { onConflict });
        fail(retry.error);
        return;
      }
      // Household database not updated for the Food report details yet (0022_food_report_details not run): send the basics.
      if (columnMissing(error) && table === 'waste_log') {
        const basic = noPriceId.map(({ location: _l, opened: _o, expires_at: _e, count: _c, qty_level: _q, reason: _r, ...r }) => r);
        const retry = await sb.from(table).upsert(basic, { onConflict });
        fail(retry.error);
        return;
      }
      // Household database not updated for store meals yet (0006_shopping_store not run): send the list without stores.
      if (error && table === 'shopping' && /column|schema cache/i.test(error.message)) {
        const basic = clean.map(({ store: _st, ...r }) => r);
        const retry = await sb.from(table).upsert(basic, { onConflict });
        fail(retry.error);
        return;
      }
      // Household database without the adult sizes yet (0021_adult_portions not run): send them as "adult".
      if (error && table === 'household_people' && /household_people_portion_check/.test(error.message)) {
        const basic = clean.map((r) => (isPortionSize(r.portion) ? { ...r, portion: legacyPortion(r.portion) } : r));
        const retry = await sb.from(table).upsert(basic, { onConflict });
        fail(retry.error);
        return;
      }
      fail(error);
    },
    async changedSince(table, householdId, since, limit) {
      const { data, error } = await sb
        .from(table)
        .select('*')
        .eq('household_id', householdId)
        .gt('updated_at', since)
        .order('updated_at', { ascending: true })
        .limit(limit);
      if (error && missingTable(error.message)) throw new MissingTableError(error.message);
      fail(error);
      return (data ?? []) as WireRow[];
    },
  };
}
