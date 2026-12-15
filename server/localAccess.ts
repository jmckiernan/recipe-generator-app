// Who may use the local server (server/index.ts) when it has no APP_TOKEN.

/**
 * Without APP_TOKEN, a web page may only call the local server from this computer
 * (localhost), so a site you happen to have open can't spend your Claude key. The
 * phone app sends no Origin, so it still works over your network. With APP_TOKEN,
 * the token decides.
 */
export function originAllowed(origin: string | undefined, token: string | undefined): boolean {
  if (token || !origin) return true;
  try {
    const host = new URL(origin).hostname;
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
  } catch {
    return false;
  }
}
