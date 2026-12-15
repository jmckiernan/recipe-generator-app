// Joining a household: how the app reads join_household's answers
// (supabase/migrations/0018_household_join_guard.sql; the rules themselves are tested in
// supabase/tests/household_join_test.sql).
import type { SupabaseClient } from '@supabase/supabase-js';
import { joinErrorMessage, joinHousehold } from '../src/sync/householdApi';
import { setLanguage } from '../src/i18n';

/** A client whose rpc() answers with `reply` and records what was asked. */
function fakeClient(reply: { data: unknown; error: { message: string } | null }) {
  const calls: { fn: string; args: unknown }[] = [];
  const sb = {
    rpc: async (fn: string, args: unknown) => {
      calls.push({ fn, args });
      return reply;
    },
  } as unknown as SupabaseClient;
  return { sb, calls };
}

describe('joinHousehold', () => {
  afterEach(() => setLanguage('en'));

  it('sends the code without dashes or spaces, upper case', async () => {
    const { sb, calls } = fakeClient({ data: { id: 'h1', name: 'Casa', invite_code: 'K7Q2MX' }, error: null });
    await expect(joinHousehold(sb, 'k7q-2mx ', 'Jay')).resolves.toEqual({ id: 'h1', name: 'Casa', inviteCode: 'K7Q2MX' });
    expect(calls).toEqual([{ fn: 'join_household', args: { p_code: 'K7Q2MX', p_display_name: 'Jay' } }]);
  });

  it('reads an empty answer as a wrong code (null, or a row of nulls)', async () => {
    await expect(joinHousehold(fakeClient({ data: null, error: null }).sb, 'ZZZZZZ', 'Jay')).rejects.toThrow(/No household with that code/);
    const nulls = { id: null, name: null, invite_code: null, created_by: null, created_at: null };
    await expect(joinHousehold(fakeClient({ data: nulls, error: null }).sb, 'ZZZZZZ', 'Jay')).rejects.toThrow(/No household with that code/);
  });

  it('still understands the error older databases send for a wrong code', async () => {
    const { sb } = fakeClient({ data: null, error: { message: 'No household with that code' } });
    await expect(joinHousehold(sb, 'ZZZZZZ', 'Jay')).rejects.toThrow(/No household with that code/);
  });

  it('says the database errors in Spanish', async () => {
    setLanguage('es');
    const tooMany = fakeClient({ data: null, error: { message: 'Too many wrong codes. Wait an hour, then try again.' } });
    await expect(joinHousehold(tooMany.sb, 'ZZZZZZ', 'Ana')).rejects.toThrow(/Demasiados códigos incorrectos/);
    await expect(joinHousehold(fakeClient({ data: null, error: null }).sb, 'ZZZZZZ', 'Ana')).rejects.toThrow(/No hay ningún hogar/);
  });

  it('passes other errors through unchanged', () => {
    expect(joinErrorMessage('Sign in first')).toBe('Sign in first');
    expect(joinErrorMessage('You are already in a household. Leave it first.')).toMatch(/already in a household/);
  });
});
