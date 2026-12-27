import assert from 'node:assert/strict';
import test from 'node:test';
import { FetchProblem, isPublicAddress, safeFetch } from '../scripts/lib/net.mjs';
import { checkOnline, framingProblem } from '../scripts/lib/online.mjs';
import { listing } from './helpers.mjs';

const STORE = 'https://akhmadgo.github.io/browser-games/';
const PUBLIC = [{ address: '93.184.216.34', family: 4 }];

/** A fake internet: hosts maps names to addresses, pages maps URLs to responses. */
function fake(pages, hosts = {}) {
  const opened = [];
  return {
    opened,
    resolve: async (host) => hosts[host] ?? PUBLIC,
    request: async (url, addresses) => {
      opened.push([url.href, addresses.map((a) => a.address)]);
      const page = pages[url.href];
      if (!page) throw new Error('refused');
      return { status: 200, headers: {}, body: Buffer.alloc(0), ...page };
    },
  };
}
const to = (location, status = 302) => ({ status, headers: { location } });
const html = { 'content-type': 'text/html; charset=utf-8' };

test('private, reserved and oddly written addresses are not public', () => {
  const bad = [
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '100.127.255.255', '127.0.0.1', '127.9.9.9', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.0.0.1', '192.0.2.1', '192.168.1.1', '198.18.0.1', '198.51.100.1', '203.0.113.1', '224.0.0.1', '255.255.255.255', '168.63.129.16',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '::ffff:7f00:1', '::127.0.0.1', '64:ff9b::7f00:1', 'fe80::1', 'fe80::1%en0', 'fc00::1', 'fd00:ec2::254', 'ff02::1', '2001::1', '2001:db8::1', '2002:7f00:1::', '3fff::1', '100::1',
    '2130706433', '0x7f000001', '0177.0.0.1', '127.1', '', 'localhost', undefined,
  ];
  for (const address of bad) assert.equal(isPublicAddress(address), false, String(address));
  for (const address of ['8.8.8.8', '140.82.112.3', '100.63.255.255', '100.128.0.1', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4001:81b::200e']) assert.equal(isPublicAddress(address), true, address);
});

test('a name with any private address is refused before connecting', async () => {
  for (const address of ['127.0.0.1', '169.254.169.254', '::1', '::ffff:10.0.0.1']) {
    const net = fake({}, { 'evil.com': [...PUBLIC, { address, family: address.includes(':') ? 6 : 4 }] });
    await assert.rejects(safeFetch('https://evil.com/', net), FetchProblem);
    assert.equal(net.opened.length, 0);
  }
});

test('the connection uses the addresses that were checked, and resolves once per hop', async () => {
  let lookups = 0;
  const net = fake({ 'https://a.com/': {} });
  await safeFetch('https://a.com/', { ...net, resolve: async () => (lookups++ ? [{ address: '127.0.0.1', family: 4 }] : PUBLIC) });
  assert.equal(lookups, 1);
  assert.deepEqual(net.opened, [['https://a.com/', ['93.184.216.34']]]);
});

test('redirects to private or non-https places are refused', async () => {
  const hosts = { 'inside.com': [{ address: '10.0.0.5', family: 4 }] };
  for (const target of ['http://a.com/', 'https://127.0.0.1/', 'https://2130706433/', 'https://[::ffff:169.254.169.254]/', 'https://localhost/', 'https://inside.com/', 'https://a.com:22/', 'https://x:y@a.com/', 'file:///etc/passwd', '//169.254.169.254/latest', 'https://metadata.google.internal/']) {
    const net = fake({ 'https://a.com/': to(target), 'https://b.com/': to('https://a.com/') }, hosts);
    await assert.rejects(safeFetch('https://b.com/', net), FetchProblem, target);
    assert.equal(net.opened.length, 2, target);
  }
});

test('at most five redirects are followed', async () => {
  const pages = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`https://a.com/${i}`, to(`/${i + 1}`)]));
  await assert.rejects(safeFetch('https://a.com/0', fake(pages)), /more than 5 times/);
  pages['https://a.com/5'] = {};
  assert.equal((await safeFetch('https://a.com/0', fake(pages))).url, 'https://a.com/5');
});

test('a slow site or a slow name lookup ends in a timeout', async () => {
  const never = () => new Promise((done) => setTimeout(done, 1000));
  await assert.rejects(safeFetch('https://a.com/', { timeout: 20, resolve: never }), /did not answer/);
  await assert.rejects(safeFetch('https://a.com/', { timeout: 20, resolve: async () => PUBLIC, request: never }), /did not answer/);
});

test('framing headers', () => {
  const page = 'https://game.com/play/';
  const blocked = (headers, url = page) => framingProblem(headers, url, STORE) !== null;
  const csp = (value) => ({ 'content-security-policy': value });
  for (const value of ['DENY', 'sameorigin', ' SAMEORIGIN ', 'SAMEORIGIN, SAMEORIGIN', 'DENY, ALLOWALL', 'SAMEORIGIN, x']) assert.ok(blocked({ 'x-frame-options': value }), value);
  for (const value of ['', 'ALLOWALL', 'ALLOW-FROM https://x.com']) assert.ok(!blocked({ 'x-frame-options': value }), value);
  assert.ok(!blocked({ 'x-frame-options': 'SAMEORIGIN' }, 'https://akhmadgo.github.io/fast-racing/'));
  assert.ok(blocked({ 'x-frame-options': 'DENY' }, 'https://akhmadgo.github.io/fast-racing/'));
  for (const value of ["frame-ancestors 'none'", "frame-ancestors 'self'", 'frame-ancestors', 'frame-ancestors https://other.com', "default-src *; Frame-Ancestors 'self'", 'frame-ancestors *, frame-ancestors https://other.com', 'frame-ancestors https://akhmadgo.github.io:8443', 'frame-ancestors *.akhmadgo.github.io', 'frame-ancestors github.io', "frame-ancestors 'self'; frame-ancestors *"]) assert.ok(blocked(csp(value)), value);
  for (const value of ['frame-ancestors *', 'frame-ancestors https:', 'frame-ancestors https://akhmadgo.github.io', 'frame-ancestors akhmadgo.github.io:443', "frame-ancestors 'self' *.github.io", 'frame-ancestors https://*:*', "default-src 'none'"]) assert.ok(!blocked(csp(value)), value);
  assert.ok(!blocked({ ...csp('frame-ancestors *'), 'x-frame-options': 'DENY' }));
});

test('checkOnline reports what a player would run into', async () => {
  const url = 'https://game.com/play/';
  const game = { slug: 'x', ...listing({ url }) };
  const run = async (pages, g = game) => (await checkOnline(g, { storeUrl: STORE, ...fake(pages) })).map((p) => p.field);
  assert.deepEqual(await run({ [url]: { headers: html } }), []);
  assert.deepEqual(await run({}), ['url']);
  assert.deepEqual(await run({ [url]: { status: 404, headers: html } }), ['url']);
  assert.deepEqual(await run({ [url]: { headers: { 'content-type': 'application/zip' } } }), ['url']);
  assert.deepEqual(await run({ [url]: to('https://www.game.com/play/'), 'https://www.game.com/play/': { headers: html } }), ['url']);
  assert.deepEqual(await run({ [url]: to('/play/v2/'), 'https://game.com/play/v2/': { headers: html } }), []);
  const framed = { [url]: { headers: { ...html, 'x-frame-options': 'DENY' } } };
  assert.deepEqual(await run(framed), ['embed']);
  assert.deepEqual(await run(framed, { ...game, embed: false }), []);
  const long = `https://other.com/${'&'.repeat(14_000)}`;
  const [found] = await checkOnline(game, { storeUrl: STORE, ...fake({ [url]: to(long), [long]: { headers: html } }) });
  assert.equal(found.message.length, 200);
});
