// Opens a listed game over the network and checks that the store can show it.
import { FetchProblem, safeFetch } from './net.mjs';
import { short } from './text.mjs';

function sourceMatches(source, page, embedder) {
  const s = source.toLowerCase();
  if (s === "'self'") return page.origin === embedder.origin;
  if (s === '*') return true;
  if (/^[a-z][a-z0-9+.-]*:$/.test(s)) return s === embedder.protocol || (s === 'http:' && embedder.protocol === 'https:');
  const match = /^(?:([a-z][a-z0-9+.-]*):\/\/)?([^/:]+)(?::(\d+|\*))?(?:\/.*)?$/.exec(s);
  if (!match) return false;
  const [, scheme, host, port] = match;
  const wanted = scheme ?? page.protocol.slice(0, -1);
  if (`${wanted}:` !== embedder.protocol && !(wanted === 'http' && embedder.protocol === 'https:')) return false;
  if (port && port !== '*' && port !== (embedder.port || '443')) return false;
  if (host === '*') return true;
  return host.startsWith('*.') ? embedder.hostname.endsWith(host.slice(1)) : host === embedder.hostname;
}

/** Why a page at `pageUrl` with these headers cannot be framed by `storeUrl`, or null. */
export function framingProblem(headers, pageUrl, storeUrl) {
  const page = new URL(pageUrl);
  const store = new URL(storeUrl);
  const fix = `Allow ${store.origin} there, or set "embed" to false so the game opens in its own tab.`;
  const lists = [];
  for (const policy of String(headers['content-security-policy'] ?? '').split(',')) {
    // Only the first frame-ancestors in a policy counts.
    const directive = policy.split(';').map((d) => d.trim().split(/\s+/)).find(([name]) => name.toLowerCase() === 'frame-ancestors');
    if (directive) lists.push(directive.slice(1));
  }
  if (lists.length) {
    // Browsers ignore X-Frame-Options when frame-ancestors is present, and every policy must agree.
    return lists.every((sources) => sources.some((s) => sourceMatches(s, page, store))) ? null : `The site forbids being shown in a frame (Content-Security-Policy frame-ancestors). ${fix}`;
  }
  const options = new Set(String(headers['x-frame-options'] ?? '').toLowerCase().split(',').map((v) => v.trim()).filter(Boolean));
  const known = ['deny', 'sameorigin', 'allowall'].some((v) => options.has(v));
  const blocks = options.has('deny') || (options.size > 1 && known) || (options.has('sameorigin') && page.origin !== store.origin);
  return blocks ? `The site forbids being shown in a frame (X-Frame-Options). ${fix}` : null;
}

/** Problems found by opening the game, as [{ slug, field, message }]. */
export async function checkOnline(game, { storeUrl, ...options }) {
  const problem = (field, message) => ({ slug: game.slug, field, message: short(message) });
  let page;
  try {
    page = await safeFetch(game.url, { truncate: true, accept: 'text/html,application/xhtml+xml', ...options });
  } catch (error) {
    if (error instanceof FetchProblem) return [problem('url', error.message)];
    throw error;
  }
  if (page.status !== 200) return [problem('url', `The site answered with status ${page.status}. It must answer with 200.`)];
  const problems = [];
  const type = String(page.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (type !== 'text/html' && type !== 'application/xhtml+xml') problems.push(problem('url', 'The address does not open a web page. Use the address of the page with the game.'));
  const final = new URL(page.url);
  if (final.origin !== new URL(game.url).origin) problems.push(problem('url', `The address redirects to another site. List the final address instead: ${final.origin}${final.pathname}`));
  if (game.embed) {
    const framing = framingProblem(page.headers, page.url, storeUrl);
    if (framing) problems.push(problem('embed', framing));
  }
  return problems;
}
