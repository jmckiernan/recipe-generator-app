// The server's in-memory caches, as the Netlify functions see them. functions.ts loads the
// functions as ES modules, which get their own copy of server/settings.ts and
// server/limits.ts, apart from the one this server's other files import: clearing that
// one doesn't reach the functions. Tests change settings and switches mid-test.
import { clearSettingsCache } from '../../server/settings.js';
import { clearAccountFlagsCache } from '../../server/limits.js';

export function clearFunctionCaches(): void {
  clearSettingsCache();
  clearAccountFlagsCache();
}
