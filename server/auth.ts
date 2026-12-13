// Who is calling? The app sends its Supabase login token; we ask Supabase who it
// belongs to. Never trust a user id sent by the app itself.

export interface SignedInUser {
  id: string;
  email: string;
  /** When the account was made (ISO), if Supabase said. */
  createdAt?: string;
  /** When the email was confirmed (ISO); null = not confirmed; undefined = Supabase didn't say. */
  emailConfirmedAt?: string | null;
}

export async function signedInUser(
  req: Request,
  supabaseUrl: string | undefined,
  anonKey: string | undefined,
  fetcher: typeof fetch = fetch,
): Promise<SignedInUser | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  if (!token || !supabaseUrl || !anonKey) return null;
  try {
    const res = await fetcher(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      headers: { apikey: anonKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { email?: string; id?: string; created_at?: string; email_confirmed_at?: string | null };
    if (!user.id) return null;
    return {
      id: user.id,
      email: (user.email ?? '').toLowerCase(),
      ...(typeof user.created_at === 'string' ? { createdAt: user.created_at } : {}),
      ...('email_confirmed_at' in user ? { emailConfirmedAt: user.email_confirmed_at ?? null } : {}),
    };
  } catch {
    return null;
  }
}
