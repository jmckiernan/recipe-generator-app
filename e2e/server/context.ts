// Which test a server-side request belongs to. The browser sends x-e2e-ns on every
// request; the function adapter runs the handler inside this store so code deep in
// server/ (fetch to Supabase, to Claude, to YouTube) can be routed to that test's fakes.

import { AsyncLocalStorage } from 'node:async_hooks';

export const als = new AsyncLocalStorage<{ ns: string }>();
export const currentNs = (): string => als.getStore()?.ns ?? 'default';

/** Per-test overrides of the server's environment (e.g. no YouTube key, ALLOWED_EMAILS). */
export const envOverrides = new Map<string, Record<string, string | null>>();
