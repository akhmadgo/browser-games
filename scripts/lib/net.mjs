// Fetches addresses that strangers typed. Every hop is https to a public address, and the
// connection goes to the exact address that was checked, so DNS cannot change its answer in between.
import { lookup as dnsLookup } from 'node:dns/promises';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { hostProblem } from './rules.mjs';

export const MAX_REDIRECTS = 5;
export const TIMEOUT = 15_000;
export const MAX_BYTES = 2 * 1024 * 1024;

const blocked = new BlockList();
for (const range of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24',
  '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
  '168.63.129.16/32', // Azure's internal service address, reachable from GitHub's runners
]) {
  const [net, bits] = range.split('/');
  blocked.addSubnet(net, Number(bits), 'ipv4');
}
// Global IPv6 is 2000::/3. Inside it, these are tunnels, documentation or special use.
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked.addSubnet(net, bits, 'ipv6');

/** True only for a normal address on the public internet. Anything unusual counts as private. */
export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return !address.includes('%') && global6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

export class FetchProblem extends Error {}

const resolveHost = (host) => dnsLookup(host, { all: true, verbatim: true });

function requestOnce(url, addresses, { signal, maxBytes, truncate, accept }) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      signal,
      agent: false,
      autoSelectFamily: true,
      headers: { 'user-agent': 'browser-games-check', accept, 'accept-encoding': 'identity' },
      lookup: (_host, options, done) => {
        if (options.all) done(null, addresses);
        else done(null, addresses[0].address, addresses[0].family);
      },
    }, (response) => {
      const { statusCode: status, headers } = response;
      const finish = (body) => { resolve({ status, headers, body }); response.destroy(); };
      if (status >= 300 && status < 400) return finish(Buffer.alloc(0));
      const chunks = [];
      let size = 0;
      response.on('data', (chunk) => {
        size += chunk.length;
        chunks.push(chunk);
        if (size <= maxBytes) return;
        if (truncate) finish(Buffer.concat(chunks).subarray(0, maxBytes));
        else { reject(new FetchProblem(`The file is larger than ${Math.round(maxBytes / 1024 / 1024)} MB.`)); response.destroy(); }
      });
      response.on('end', () => finish(Buffer.concat(chunks)));
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('aborted')));
    });
    request.on('error', reject);
  });
}

/**
 * GETs an https address and returns { url, status, headers, body }.
 * `allow(url)` can refuse a hop by returning a sentence. `resolve` and `request` can be replaced in tests.
 */
export async function safeFetch(address, { allow, maxBytes = MAX_BYTES, truncate = false, accept = '*/*', timeout = TIMEOUT, resolve = resolveHost, request = requestOnce } = {}) {
  const signal = AbortSignal.timeout(timeout);
  const late = new Promise((_, reject) => signal.addEventListener('abort', () => reject(new FetchProblem(`The site did not answer within ${timeout / 1000} seconds.`)), { once: true }));
  late.catch(() => {});
  const inTime = (work) => Promise.race([work, late]);

  let url = new URL(address);
  for (let hop = 0; ; hop++) {
    const where = hop ? 'The address redirects to a place that is not allowed. ' : '';
    const refused = hostProblem(url) ?? allow?.(url);
    if (refused) throw new FetchProblem(where + refused);

    let addresses;
    try { addresses = await inTime(resolve(url.hostname)); } catch (error) {
      if (error instanceof FetchProblem) throw error;
      throw new FetchProblem('The domain name could not be found.');
    }
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) throw new FetchProblem(`${where}The domain points to a private or reserved network address.`);
    addresses = [...addresses].sort((a, b) => a.family - b.family);

    let response;
    try { response = await inTime(request(url, addresses, { signal, maxBytes, truncate, accept })); } catch (error) {
      if (error instanceof FetchProblem) throw error;
      const tls = /CERT|SSL|TLS|SELF_SIGNED|ISSUER/.test(error?.code ?? '');
      throw new FetchProblem(tls ? 'The site has a problem with its https certificate.' : 'The site could not be reached.');
    }
    if (![301, 302, 303, 307, 308].includes(response.status) || !response.headers.location) return { ...response, url: url.href };
    if (hop >= MAX_REDIRECTS) throw new FetchProblem(`The address redirects more than ${MAX_REDIRECTS} times.`);
    try { url = new URL(response.headers.location, url); } catch { throw new FetchProblem('The address redirects to something that is not a valid address.'); }
    url.hash = '';
  }
}
