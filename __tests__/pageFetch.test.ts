// Fetching recipe pages (server/pageFetch.ts, fetchRecipePage in server/core.ts):
// only public addresses, checked when the connection is made, through redirects.
// A local test server stands in for the web; names are looked up by a fake.

import http from 'node:http';
import type { AddressInfo } from 'node:net';
import zlib from 'node:zlib';
import { fetchRecipePage } from '../server/core';
import { isPublicAddress, pageUrl, type PageFetchOptions } from '../server/pageFetch';

describe('isPublicAddress', () => {
  test.each([
    '127.0.0.1',
    '127.255.255.254',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '198.18.0.1',
    '192.0.2.1',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '0:0:0:0:0:ffff:a00:1',
    '::ffff:169.254.169.254',
    '::127.0.0.1',
    'fe80::1',
    'fc00::1',
    'fd12:3456::1',
    'ff02::1',
    '64:ff9b::7f00:1',
    '2001:db8::1',
    '2002:7f00:1::1',
    '2001:0:4136:e378::1',
    'fe80::1%eth0',
    'not an address',
  ])('%s is not public', (ip) => {
    expect(isPublicAddress(ip)).toBe(false);
  });

  test.each(['93.184.216.34', '8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e', '::ffff:93.184.216.34'])(
    '%s is public',
    (ip) => {
      expect(isPublicAddress(ip)).toBe(true);
    },
  );
});

describe('pageUrl: which links may be fetched', () => {
  test.each([
    'ftp://example.com/recipe',
    'file:///etc/passwd',
    'http://user:pass@example.com/',
    'http://localhost/',
    'http://localhost./',
    'http://LOCALHOST/',
    'http://app.localhost/',
    'http://printer.local/',
    'http://metadata.google.internal/',
    'http://intranet/',
    'http://127.0.0.1/',
    'http://127.0.0.1./',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://127.1/',
    'http://[::1]/',
    'http://[::]/',
    'http://[::ffff:7f00:1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://169.254.169.254/latest/meta-data/',
    'http://example.com:8080/',
    'https://example.com:22/',
    'not a link',
  ])('refuses %s', (link) => {
    expect(pageUrl(link)).toBeNull();
  });

  test.each([
    'https://www.example.com/recipes/pasta',
    'http://example.com/',
    'https://example.com:443/pasta',
    'https://example.com./pasta',
    // Names that only look like private IPv6 prefixes are ordinary sites.
    'https://fdc.com/recipe',
    'https://fe80shop.com/recipe',
    'https://fc-recipes.com/',
    'http://93.184.216.34/',
    'http://[2606:4700:4700::1111]/',
  ])('allows %s', (link) => {
    expect(pageUrl(link)).not.toBeNull();
  });
});

describe('fetchRecipePage', () => {
  let server: http.Server;
  let port = 0;
  let handler: (req: http.IncomingMessage, res: http.ServerResponse) => void = (_q, res) => res.end();
  const connections: string[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => handler(req, res));
    server.on('connection', (socket) => connections.push(socket.remoteAddress ?? ''));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve));
  });
  beforeEach(() => {
    connections.length = 0;
  });

  /** Names for the test, and the local server allowed as if it were public. */
  function opts(names: Record<string, string[]>, looked: string[] = []): PageFetchOptions {
    return {
      lookup: async (hostname) => {
        looked.push(hostname);
        const ips = names[hostname];
        if (!ips) throw Object.assign(new Error(`no such name ${hostname}`), { code: 'ENOTFOUND' });
        return ips.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
      },
      allowAddress: (ip) => ip === '127.0.0.1' || isPublicAddress(ip),
      allowPort: (p) => p === port,
    };
  }
  const site = () => `http://recipes.test:${port}`;
  const html = '<html><head><title>Pasta</title></head><body>Boil water.</body></html>';

  test('fetches a page through the address the name was checked for', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(html);
    };
    const looked: string[] = [];
    const out = await fetchRecipePage({ url: `${site()}/pasta` }, opts({ 'recipes.test': ['127.0.0.1'] }, looked));
    expect(out).toEqual({ url: `${site()}/pasta`, html });
    expect(looked).toEqual(['recipes.test']);
  });

  test('a gzip or brotli page is unpacked', async () => {
    for (const [encoding, pack] of [
      ['gzip', zlib.gzipSync],
      ['br', zlib.brotliCompressSync],
    ] as const) {
      handler = (req, res) => {
        expect(req.headers['accept-encoding']).toContain(encoding);
        res.writeHead(200, { 'content-type': 'text/html', 'content-encoding': encoding });
        res.end(pack(Buffer.from(html)));
      };
      const out = await fetchRecipePage({ url: `${site()}/pasta` }, opts({ 'recipes.test': ['127.0.0.1'] }));
      expect(out.html).toBe(html);
    }
  });

  test('a name that leads to a private address is refused before connecting', async () => {
    for (const ips of [['10.0.0.5'], ['169.254.169.254'], ['::1'], ['::ffff:7f00:1'], ['93.184.216.34', '192.168.0.10']]) {
      await expect(fetchRecipePage({ url: 'http://sneaky.test/' }, { lookup: opts({ 'sneaky.test': ips }).lookup })).rejects.toMatchObject({
        status: 400,
        message: 'That link is not a public web page.',
      });
    }
    expect(connections).toEqual([]);
  });

  test('a redirect to a private address is refused', async () => {
    for (const location of ['http://169.254.169.254/latest/meta-data/', 'http://[::ffff:127.0.0.1]/', 'http://inside.test/admin', 'http://localhost./']) {
      handler = (_req, res) => {
        res.writeHead(302, { location });
        res.end();
      };
      // The test server itself is allowed; what it redirects to is not.
      const o = opts({ 'recipes.test': ['127.0.0.1'], 'inside.test': ['10.0.0.8'] });
      await expect(fetchRecipePage({ url: `${site()}/go` }, o)).rejects.toMatchObject({ status: 400, message: 'That link is not a public web page.' });
    }
  });

  test('a redirect to another allowed page is followed', async () => {
    handler = (req, res) => {
      if (req.url === '/old') {
        res.writeHead(301, { location: '/new' });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(html);
    };
    const out = await fetchRecipePage({ url: `${site()}/old` }, opts({ 'recipes.test': ['127.0.0.1'] }));
    expect(out).toEqual({ url: `${site()}/new`, html });
  });

  test('too many redirects', async () => {
    handler = (_req, res) => {
      res.writeHead(302, { location: '/again' });
      res.end();
    };
    await expect(fetchRecipePage({ url: `${site()}/loop` }, opts({ 'recipes.test': ['127.0.0.1'] }))).rejects.toMatchObject({
      status: 502,
      message: 'Too many redirects.',
    });
  });

  test('sites that refuse, pages that aren\'t HTML, and missing names get clear answers', async () => {
    handler = (_req, res) => {
      res.writeHead(403, { 'content-type': 'text/html' });
      res.end('no');
    };
    await expect(fetchRecipePage({ url: `${site()}/` }, opts({ 'recipes.test': ['127.0.0.1'] }))).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("doesn't allow automatic imports"),
    });
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    };
    await expect(fetchRecipePage({ url: `${site()}/` }, opts({ 'recipes.test': ['127.0.0.1'] }))).rejects.toMatchObject({ status: 415 });
    await expect(fetchRecipePage({ url: 'http://nowhere.test/' }, opts({}))).rejects.toMatchObject({ status: 502, message: 'Could not reach that site.' });
  });

  test('a page over 3 MB is cut off at 3 MB', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('x'.repeat(4_000_000));
    };
    const out = await fetchRecipePage({ url: `${site()}/big` }, opts({ 'recipes.test': ['127.0.0.1'] }));
    expect(out.html.length).toBe(3_000_000);
  });

  test('without test options, the local server can\'t be reached at all', async () => {
    handler = (_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end(html);
    };
    await expect(fetchRecipePage({ url: `http://127.0.0.1:${port}/` })).rejects.toMatchObject({ status: 400 });
    await expect(fetchRecipePage({ url: `http://localhost:${port}/` })).rejects.toMatchObject({ status: 400 });
    expect(connections).toEqual([]);
  });
});
