// Star ratings for the store. A Cloudflare Worker with one D1 table. No accounts and no cookies.
//   GET  /v1/ratings          -> { "fast-racing": { "average": 4.5, "count": 12 }, ... }
//   POST /v1/ratings/<slug>   { "stars": 1-5, "voter": "<random id kept in the player's browser>" }
const PER_ADDRESS_PER_GAME = 5; // a home or a school shares one address
const PER_ADDRESS_PER_DAY = 60;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const VOTER = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const DAY = 86_400_000;

let known = { until: 0, slugs: new Set() };

export default {
  async fetch(request, env) {
    const origin = new URL(env.STORE_URL).origin;
    const reply = (status, body, extra = {}) => new Response(body === null ? null : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': origin, vary: 'Origin', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...extra },
    });
    try {
      const { pathname } = new URL(request.url);
      if (request.method === 'OPTIONS') return reply(204, null, { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' });
      if (pathname === '/v1/ratings' && request.method === 'GET') {
        const { results } = await env.DB.prepare('SELECT slug, AVG(stars) AS average, COUNT(*) AS count FROM votes GROUP BY slug').all();
        return reply(200, Object.fromEntries(results.map((r) => [r.slug, { average: Math.round(r.average * 10) / 10, count: r.count }])), { 'cache-control': 'public, max-age=30' });
      }
      const slug = pathname.match(/^\/v1\/ratings\/([a-z0-9-]{2,40})$/)?.[1];
      if (slug && SLUG.test(slug) && request.method === 'POST') return await vote(request, env, slug, origin, reply);
      return reply(404, { error: 'Not found.' });
    } catch (error) {
      console.error(error);
      return reply(500, { error: 'Something went wrong. Try again later.' });
    }
  },
};

async function vote(request, env, slug, origin, reply) {
  // Browsers set Origin and pages cannot fake it. This stops other sites from voting for their visitors.
  if (request.headers.get('origin') !== origin) return reply(403, { error: 'Votes come from the store only.' });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, { error: 'Send JSON.' });
  const text = await request.text();
  if (text.length > 200) return reply(413, { error: 'Too long.' });
  let body;
  try { body = JSON.parse(text); } catch { return reply(400, { error: 'Send JSON.' }); }
  const { stars, voter } = body ?? {};
  if (!Number.isInteger(stars) || stars < 1 || stars > 5 || typeof voter !== 'string' || !VOTER.test(voter)) return reply(400, { error: 'Send 1 to 5 stars.' });
  if (!(await slugs(env)).has(slug)) return reply(404, { error: 'This game is not in the store.' });

  // The address itself is never stored, only a keyed hash that is different for every game.
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  const address = await hash(env.HASH_KEY, `${slug}|${network(ip)}`);
  const visitor = await hash(env.HASH_KEY, `day|${new Date().toISOString().slice(0, 10)}|${network(ip)}`);
  const id = await hash(env.HASH_KEY, `voter|${slug}|${voter}`);
  const now = Date.now();

  const [old, near, today] = (await env.DB.batch([
    env.DB.prepare('SELECT 1 FROM votes WHERE slug = ? AND voter = ?').bind(slug, id),
    env.DB.prepare('SELECT COUNT(*) AS n FROM votes WHERE slug = ? AND address = ?').bind(slug, address),
    env.DB.prepare('SELECT n FROM daily WHERE visitor = ?').bind(visitor),
  ])).map((r) => r.results[0]);
  if ((today?.n ?? 0) >= PER_ADDRESS_PER_DAY || (!old && near.n >= PER_ADDRESS_PER_GAME)) return reply(429, { error: 'Too many ratings from your network. Try again tomorrow.' });

  await env.DB.batch([
    env.DB.prepare('INSERT INTO votes (slug, voter, address, stars, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (slug, voter) DO UPDATE SET stars = excluded.stars, at = excluded.at').bind(slug, id, address, stars, now),
    env.DB.prepare('INSERT INTO daily (visitor, n, at) VALUES (?, 1, ?) ON CONFLICT (visitor) DO UPDATE SET n = n + 1').bind(visitor, now),
    env.DB.prepare('DELETE FROM daily WHERE at < ?').bind(now - 2 * DAY),
  ]);
  const total = await env.DB.prepare('SELECT AVG(stars) AS average, COUNT(*) AS count FROM votes WHERE slug = ?').bind(slug).first();
  return reply(200, { average: Math.round(total.average * 10) / 10, count: total.count });
}

/** One home is one network: IPv6 gives each home a /64 or larger. */
export function network(ip) {
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, 4).map((p) => p.replace(/^0+(?=.)/, '')).join(':');
}

async function hash(key, text) {
  if (!key || key.length < 32) throw new Error('HASH_KEY is missing.');
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(text)))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The games that can be rated are the ones the store lists now. */
async function slugs(env) {
  if (Date.now() < known.until) return known.slugs;
  const response = await fetch(new URL('games.json', env.STORE_URL));
  if (!response.ok) { if (known.slugs.size) return known.slugs; throw new Error('games.json did not load.'); }
  const { games } = await response.json();
  known = { until: Date.now() + 300_000, slugs: new Set(games.map((g) => g.slug)) };
  return known.slugs;
}
