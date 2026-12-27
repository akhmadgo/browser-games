import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import worker, { network } from '../ratings/worker.mjs';

const env = { STORE_URL: 'https://akhmadgo.github.io/noinstall/', get DB() { throw new Error('The database was reached.'); } };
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
