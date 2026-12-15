// Server timestamps like Postgres/PostgREST send them: microseconds and an offset,
// e.g. "2026-12-15T04:29:00.123456+00:00". Every stamp is later than the one before
// (clock_timestamp() in the migrations), so sync cursors never stall.

let last = 0;

/** Microseconds since the epoch, strictly increasing within this process. */
export function nowMicros(): number {
  const t = Date.now() * 1000;
  last = t > last ? t : last + 1;
  return last;
}

export function microsToIso(us: number): string {
  const ms = Math.floor(us / 1000);
  const frac = String(us % 1_000_000).padStart(6, '0');
  return `${new Date(ms).toISOString().slice(0, 19)}.${frac}+00:00`;
}

/** A fresh server timestamp. */
export const stamp = (): string => microsToIso(nowMicros());

/** Parses ISO timestamps with any fraction length and offset into microseconds; NaN if not a timestamp. */
export function isoToMicros(s: string): number {
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i.exec(s.trim());
  if (!m) return NaN;
  const [, date, hh = '00', mm = '00', ss = '00', frac = '', tz = 'Z'] = m;
  const base = Date.parse(`${date}T${hh}:${mm}:${ss}${tz.toUpperCase() === 'Z' ? 'Z' : tz.length === 3 ? `${tz}:00` : tz.includes(':') ? tz : `${tz.slice(0, 3)}:${tz.slice(3)}`}`);
  if (Number.isNaN(base)) return NaN;
  const micros = Number((frac + '000000').slice(0, 6));
  return base * 1000 + micros;
}
