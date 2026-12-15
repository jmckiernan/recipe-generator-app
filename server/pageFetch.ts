// Fetching a web page for the app (recipe import), without letting a link reach
// the server's own network. Every address is checked when the connection is made:
// after the name is looked up, so a name that points at a private address is
// refused too, and the connection goes to the address that was checked.

import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { pipeline, type Readable } from 'node:stream';
import zlib from 'node:zlib';

// ---------- Which addresses are public ----------

/** IPv4 ranges that aren't the public internet. */
const NOT_PUBLIC_V4 = new net.BlockList();
for (const [range, bits] of [
  ['0.0.0.0', 8], // "this network"
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, including cloud metadata
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // protocol assignments
  ['192.0.2.0', 24], // documentation
  ['192.88.99.0', 24], // old 6to4 relays
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['198.51.100.0', 24], // documentation
  ['203.0.113.0', 24], // documentation
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, and broadcast
] as const) {
  NOT_PUBLIC_V4.addSubnet(range, bits, 'ipv4');
}

/** Public IPv6 is global unicast (2000::/3) ... */
const GLOBAL_V6 = new net.BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');
/** ... except these, which are special or carry another address inside. */
const NOT_PUBLIC_V6 = new net.BlockList();
for (const [range, bits] of [
  ['2001::', 32], // Teredo
  ['2001:2::', 48], // benchmarking
  ['2001:db8::', 32], // documentation
  ['2002::', 16], // 6to4
  ['3fff::', 20], // documentation
] as const) {
  NOT_PUBLIC_V6.addSubnet(range, bits, 'ipv6');
}

/** Whether an IP address is on the public internet (not private, local, or special). */
export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return !NOT_PUBLIC_V4.check(ip, 'ipv4');
  if (!net.isIPv6(ip)) return false;
  let host: string;
  try {
    // The URL parser writes IPv6 one way: lowercase, shortest form, IPv4 parts as hex.
    host = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return false; // e.g. a zone id ("fe80::1%eth0")
  }
  // An IPv4 address written as IPv6 (::ffff:a.b.c.d) is that IPv4 address.
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mapped) {
    const hi = parseInt(mapped[1], 16);
    const lo = parseInt(mapped[2], 16);
    return isPublicAddress(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return GLOBAL_V6.check(host, 'ipv6') && !NOT_PUBLIC_V6.check(host, 'ipv6');
}

// ---------- Which links may be fetched ----------

/** Names that only mean something inside a network. */
const LOCAL_NAME = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa)$/;

export interface PageFetchOptions {
  /** Looks a name up (tests use a fake one). */
  lookup?: (hostname: string) => Promise<{ address: string; family: number }[]>;
  /** Whether an address may be reached (tests allow 127.0.0.1 for a local server). */
  allowAddress?: (ip: string) => boolean;
  /** Whether a port other than the default one may be used (tests' local server). */
  allowPort?: (port: number) => boolean;
}

/** The link as a URL if it may be fetched: http(s), no login, the default port, a public name or address. */
export function pageUrl(raw: string, opts: PageFetchOptions = {}): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  if (u.port && !(opts.allowPort?.(Number(u.port)) ?? false)) return null;
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (net.isIP(host)) return (opts.allowAddress ?? isPublicAddress)(host) ? u : null;
  if (!host.includes('.') || LOCAL_NAME.test(host)) return null;
  return u;
}

// ---------- Fetching ----------

/** The link's name led to an address that isn't public. */
export class BlockedAddressError extends Error {
  readonly code = 'EBLOCKEDADDRESS';
  constructor(hostname: string) {
    super(`${hostname} is not a public address`);
  }
}

const defaultLookup = async (hostname: string) => dns.promises.lookup(hostname, { all: true, verbatim: true });

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void;

/** A lookup for http.request that refuses a name if any of its addresses isn't allowed. */
function checkedLookup(opts: PageFetchOptions) {
  const find = opts.lookup ?? defaultLookup;
  const allowed = opts.allowAddress ?? isPublicAddress;
  return (hostname: string, options: dns.LookupOptions, callback: LookupCallback) => {
    find(hostname).then(
      (found) => {
        if (found.length === 0) {
          const err: NodeJS.ErrnoException = new Error(`${hostname} has no address`);
          err.code = 'ENOTFOUND';
          return callback(err, '');
        }
        if (found.some((a) => !allowed(a.address))) return callback(new BlockedAddressError(hostname), '');
        const family = options.family === 4 || options.family === 6 ? options.family : 0;
        const list = family ? found.filter((a) => a.family === family) : found;
        if (list.length === 0) {
          const err: NodeJS.ErrnoException = new Error(`${hostname} has no IPv${family} address`);
          err.code = 'ENOTFOUND';
          return callback(err, '');
        }
        if (options.all) return callback(null, list);
        return callback(null, list[0].address, list[0].family);
      },
      (err: NodeJS.ErrnoException) => callback(err, ''),
    );
  };
}

export interface FetchedPage {
  status: number;
  header(name: string): string | undefined;
  /** The body, decompressed. */
  body: Readable;
}

/** One GET request (no redirects followed), connected only to an allowed address. */
export function getPage(url: URL, opts: PageFetchOptions, signal: AbortSignal, headers: Record<string, string>): Promise<FetchedPage> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.request(
      url,
      {
        method: 'GET',
        agent: false, // a fresh connection each time, made through the checked lookup
        lookup: checkedLookup(opts) as unknown as net.LookupFunction,
        headers: { ...headers, 'Accept-Encoding': 'gzip, br' },
        signal,
      },
      (res) => {
        const encoding = String(res.headers['content-encoding'] ?? '').trim().toLowerCase();
        const unzip = encoding === 'gzip' || encoding === 'x-gzip' ? zlib.createGunzip() : encoding === 'br' ? zlib.createBrotliDecompress() : null;
        const body: Readable = unzip ? pipeline(res, unzip, () => {}) : res;
        resolve({
          status: res.statusCode ?? 0,
          header: (name) => {
            const v = res.headers[name.toLowerCase()];
            return Array.isArray(v) ? v.join(', ') : v;
          },
          body,
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

/** Reads a body up to `max` bytes; a longer page is cut off there. */
export async function readUpTo(body: Readable, max: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    if (size + buf.length > max) {
      chunks.push(buf.subarray(0, max - size));
      body.destroy();
      break;
    }
    chunks.push(buf);
    size += buf.length;
  }
  return Buffer.concat(chunks);
}
