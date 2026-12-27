import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker, { network } from '../ratings/worker.mjs';

const env = { STORE_URL: 'https://akhmadgo.github.io/browser-games/', get DB() { throw new Error('The database was reached.'); } };
const send = (body, headers = {}) => worker.fetch(new Request('https://r.example/v1/ratings/fast-racing', { method: 'POST', body, headers: { origin: 'https://akhmadgo.github.io', 'content-type': 'application/json', ...headers } }), env);
const voter = '3f2b8c1e-5d4a-4b6c-8e9f-0a1b2c3d4e5f';

test('bad votes are refused before the database', async () => {
  assert.equal((await send('{}', { origin: 'https://evil.example' })).status, 403);
  assert.equal((await send('{}', { origin: 'null' })).status, 403);
  assert.equal((await send('{}', { 'content-type': 'text/plain' })).status, 415);
  assert.equal((await send('x'.repeat(201))).status, 413);
  for (const body of ['null', '[]', 'x', JSON.stringify({ stars: 6, voter }), JSON.stringify({ stars: '5', voter }), JSON.stringify({ stars: 0, voter }), JSON.stringify({ stars: 2.5, voter }), JSON.stringify({ stars: 5, voter: "' OR 1=1" })]) {
    assert.equal((await send(body)).status, 400, body);
  }
});

test('only the store may read answers from a browser, and other paths are 404', async () => {
  const r = await worker.fetch(new Request('https://r.example/v1/ratings/../../x', { method: 'POST' }), env);
  assert.equal(r.status, 404);
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://akhmadgo.github.io');
});

test('one home counts as one network', () => {
  assert.equal(network('198.51.100.7'), '198.51.100.7');
  assert.equal(network('2001:db8:1:2:aaaa::1'), network('2001:db8:1:2:ffff:1:2:3'));
  assert.equal(network('2001:0db8::1'), '2001:db8:0:0');
  assert.notEqual(network('2001:db8:1:2::1'), network('2001:db8:1:3::1'));
});

test('no secret sits in the ratings settings', async () => {
  const text = await readFile(new URL('../ratings/wrangler.json', import.meta.url), 'utf8');
  assert.doesNotMatch(text, /HASH_KEY|token|secret/i);
});

test('a wide block covers the networks one person can hold', () => {
  assert.equal(network('2001:db8:1:2::1', true), network('2001:db8:1:ffff::9', true));
  assert.equal(network('198.51.100.7', true), '198.51.100');
});

// The same SQL as in production, on Node's own SQLite in place of D1.
async function shop() {
  const db = new DatabaseSync(':memory:');
  db.exec(await readFile(new URL('../ratings/migrations/0001_votes.sql', import.meta.url), 'utf8'));
  const prepare = (sql) => {
    let values = [];
    const named = /\?\d/.test(sql);
    const run = () => ({ results: named ? db.prepare(sql).all(Object.fromEntries(values.map((v, n) => [`?${n + 1}`, v]).filter(([k]) => sql.includes(k)))) : db.prepare(sql).all(...values) });
    return { bind(...v) { values = v; return this; }, all: async () => run(), run: async () => run(), now: run };
  };
  const batch = async (list) => {
    db.exec('BEGIN');
    try { const out = list.map((s) => s.now()); db.exec('COMMIT'); return out; } catch (error) { db.exec('ROLLBACK'); throw error; }
  };
  const live = { STORE_URL: env.STORE_URL, HASH_KEY: 'k'.repeat(64), DB: { prepare, batch } };
  const vote = async (ip, id, stars, slug = 'fast-racing') => {
    const r = await worker.fetch(new Request(`https://r.example/v1/ratings/${slug}`, { method: 'POST', body: JSON.stringify({ stars, voter: id }), headers: { origin: 'https://akhmadgo.github.io', 'content-type': 'application/json', 'cf-connecting-ip': ip } }), live);
    return { status: r.status, ...(await r.json()) };
  };
  return { db, vote, live };
}
const newVoter = () => crypto.randomUUID();
const games = async () => Response.json({ games: [{ slug: 'fast-racing' }, { slug: 'moon' }] });

test('votes count, can change, and weigh the same per network', async (t) => {
  t.mock.method(globalThis, 'fetch', games);
  const { db, vote } = await shop();
  const me = newVoter();
  assert.deepEqual(await vote('198.51.100.1', me, 5), { status: 200, average: 5, count: 1 });
  assert.deepEqual(await vote('198.51.100.1', me, 1), { status: 200, average: 1, count: 1 });
  // Changing it from another network moves nothing twice.
  assert.deepEqual(await vote('203.0.113.9', me, 3), { status: 200, average: 3, count: 1 });
  for (let i = 0; i < 10; i++) await vote('192.0.2.5', newVoter(), 5);
  assert.deepEqual(await vote('192.0.2.5', newVoter(), 5), { status: 200, average: 4, count: 12 });
  const truth = db.prepare("SELECT AVG(a) AS average, SUM(n) AS count FROM (SELECT AVG(stars) AS a, COUNT(*) AS n FROM votes GROUP BY address)").get();
  assert.deepEqual({ ...truth }, { average: 4, count: 12 });
  assert.equal((await vote('192.0.2.5', newVoter(), 5, 'other-game')).status, 404);
});

test('limits hold for parallel votes and a refused vote changes nothing', async (t) => {
  t.mock.method(globalThis, 'fetch', games);
  const { db, vote } = await shop();
  const all = await Promise.all(Array.from({ length: 80 }, () => vote('198.51.100.1', newVoter(), 5)));
  assert.equal(all.filter((r) => r.status === 200).length, 30);
  assert.deepEqual({ ...db.prepare('SELECT sum, networks, votes FROM totals').get() }, { sum: 5, networks: 1, votes: 30 });
  const me = newVoter();
  assert.equal((await vote('203.0.113.1', me, 1)).status, 200);
  const changes = [];
  for (let i = 0; i < 25; i++) changes.push((await vote('203.0.113.1', me, 1 + (i % 5))).status);
  assert.equal(changes.filter((s) => s === 200).length, 20);
  assert.equal(db.prepare('SELECT n FROM daily ORDER BY n').get().n, 1, 'changes do not use up the day of the network');
  // One /48, a new /64 for every vote.
  const block = [];
  for (let i = 0; i < 310; i++) block.push((await vote(`2001:db8:5:${i.toString(16)}::1`, newVoter(), 5, 'moon')).status);
  assert.equal(block.filter((s) => s === 200).length, 300);
});

test('a huge body is refused without reading it all', async () => {
  let read = 0;
  const body = new ReadableStream({ pull(c) { read++; c.enqueue(new Uint8Array(1000)); } });
  const r = await worker.fetch(new Request('https://r.example/v1/ratings/fast-racing', { method: 'POST', body, duplex: 'half', headers: { origin: 'https://akhmadgo.github.io', 'content-type': 'application/json' } }), env);
  assert.equal(r.status, 413);
  assert.ok(read < 5);
});
