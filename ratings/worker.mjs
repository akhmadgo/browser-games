// Star ratings for the store. A Cloudflare Worker with a D1 database. No accounts and no cookies.
//   GET  /v1/ratings          -> { "fast-racing": { "average": 4.5, "count": 12 }, ... }
//   POST /v1/ratings/<slug>   { "stars": 1-5, "voter": "<random id kept in the player's browser>" }
// The average is taken per network first, then over all networks, so many votes from one place weigh as one.
const PER_NETWORK = 30; // votes for one game from one network: a school or a phone carrier shares an address
const PER_BLOCK = 300; // votes for one game from one IPv6 /48 or IPv4 /24, which one person can hold
const PER_DAY = 100; // new votes a day from one network, for all games
const PER_VOTER = 20; // times one player can change a vote
const MAX_BODY = 200;
const FRESH = 60_000;
const DAY = 86_400_000;
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const VOTER = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

let known = { until: 0, slugs: new Set() };
let answer = { until: 0, body: null };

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
        if (Date.now() >= answer.until) {
          const { results } = await env.DB.prepare('SELECT slug, sum / networks AS average, votes AS count FROM totals WHERE networks > 0').all();
          answer = { until: Date.now() + FRESH, body: Object.fromEntries(results.map((r) => [r.slug, { average: round(r.average), count: r.count }])) };
        }
        return reply(200, answer.body, { 'cache-control': 'public, max-age=60' });
      }
      const slug = pathname.match(/^\/v1\/ratings\/([a-z0-9-]{2,40})$/)?.[1];
      if (slug && SLUG.test(slug) && request.method === 'POST') return await vote(request, env, slug, origin, reply);
      return reply(404, { error: 'Not found.' });
    } catch (error) {
      console.error(error);
      return reply(500, { error: 'Something went wrong. Try again later.' });
    }
  },
  // Runs once a day, so the daily counters go away even when nobody votes.
  async scheduled(_event, env) {
    await env.DB.prepare('DELETE FROM daily WHERE day < ?').bind(Math.floor(Date.now() / DAY) - 1).run();
  },
};

async function vote(request, env, slug, origin, reply) {
  // Pages cannot fake Origin. The store also hides the stars when another site puts it in a frame. Scripts can fake it: the limits are for them.
  if (request.headers.get('origin') !== origin) return reply(403, { error: 'Votes come from the store only.' });
  if (!request.headers.get('content-type')?.startsWith('application/json')) return reply(415, { error: 'Send JSON.' });
  const text = await readShort(request);
  if (text === null) return reply(413, { error: 'Too long.' });
  let body;
  try { body = JSON.parse(text); } catch { return reply(400, { error: 'Send JSON.' }); }
  const { stars, voter } = body ?? {};
  if (!Number.isInteger(stars) || stars < 1 || stars > 5 || typeof voter !== 'string' || !VOTER.test(voter)) return reply(400, { error: 'Send 1 to 5 stars.' });
  if (!(await slugs(env)).has(slug)) return reply(404, { error: 'This game is not in the store.' });

  // Addresses are never stored, only keyed hashes. They differ for every game, so votes for two games cannot be linked.
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  const today = Math.floor(Date.now() / DAY);
  const [id, address, block, visitor] = await Promise.all([`voter|${slug}|${voter}`, `net|${slug}|${network(ip)}`, `block|${slug}|${network(ip, true)}`, `day|${today}|${network(ip)}`].map((text) => hash(env.HASH_KEY, text)));
  const ticket = crypto.randomUUID(); // tells this request's write from an older one

  // One batch is one transaction, so parallel votes cannot slip past the limits between a read and a write.
  // The network's old average leaves the total, the vote is written if the limits allow it, and the new average goes in.
  const place = 'COALESCE((SELECT address FROM votes WHERE slug = ?1 AND voter = ?2), ?3)';
  const share = (sign) => env.DB.prepare(`UPDATE totals SET
      sum = sum ${sign} COALESCE((SELECT AVG(stars) FROM votes WHERE slug = ?1 AND address = ${place}), 0),
      networks = networks ${sign} EXISTS (SELECT 1 FROM votes WHERE slug = ?1 AND address = ${place}),
      votes = votes ${sign} (SELECT COUNT(*) FROM votes WHERE slug = ?1 AND address = ${place})
    WHERE slug = ?1`).bind(slug, id, address);
  const results = await env.DB.batch([
    env.DB.prepare('INSERT INTO totals (slug, sum, networks, votes) VALUES (?, 0, 0, 0) ON CONFLICT (slug) DO NOTHING').bind(slug),
    share('-'),
    env.DB.prepare(`INSERT INTO votes (slug, voter, address, block, stars, day, changes, ticket)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, 0, ?7
      WHERE EXISTS (SELECT 1 FROM votes WHERE slug = ?1 AND voter = ?2)
        OR ((SELECT COUNT(*) FROM votes WHERE slug = ?1 AND address = ?3) < ${PER_NETWORK}
          AND (SELECT COUNT(*) FROM votes WHERE slug = ?1 AND block = ?4) < ${PER_BLOCK}
          AND COALESCE((SELECT n FROM daily WHERE visitor = ?8), 0) < ${PER_DAY})
      ON CONFLICT (slug, voter) DO UPDATE SET stars = excluded.stars, day = excluded.day, changes = changes + 1, ticket = excluded.ticket
        WHERE changes < ${PER_VOTER}
      RETURNING changes`).bind(slug, id, address, block, stars, today, ticket, visitor),
    env.DB.prepare(`INSERT INTO daily (visitor, n, day) SELECT ?1, 1, ?2
      WHERE EXISTS (SELECT 1 FROM votes WHERE slug = ?3 AND voter = ?4 AND ticket = ?5 AND changes = 0)
      ON CONFLICT (visitor) DO UPDATE SET n = n + 1`).bind(visitor, today, slug, id, ticket),
    share('+'),
    env.DB.prepare('SELECT sum / networks AS average, votes AS count FROM totals WHERE slug = ? AND networks > 0').bind(slug),
  ]);
  if (!results[2].results.length) return reply(429, { error: 'Your rating was not saved. There are too many ratings from you or your network.' });
  const total = results[5].results[0];
  if (answer.body) answer.body[slug] = { average: round(total.average), count: total.count };
  return reply(200, { average: round(total.average), count: total.count });
}

const round = (n) => Math.round(n * 10) / 10;

/** The body, or null when it is longer than MAX_BODY. Stops reading there, so a huge body never fills the memory. */
async function readShort(request) {
  if (Number(request.headers.get('content-length')) > MAX_BODY) return null;
  let text = '';
  const decoder = new TextDecoder();
  for await (const chunk of request.body ?? []) {
    if (text.length + chunk.length > MAX_BODY) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text;
}

/** One home is one network: IPv6 gives each home a /64 or larger. `wide` gives the /48, or the /24 for IPv4. */
export function network(ip, wide = false) {
  if (!ip.includes(':')) return wide ? ip.split('.').slice(0, 3).join('.') : ip;
  const [head, tail] = ip.toLowerCase().split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return full.slice(0, wide ? 3 : 4).map((p) => p.replace(/^0+(?=.)/, '')).join(':');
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
