import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isStoredCover, makeCover } from '../scripts/lib/images.mjs';
import { finish, prepare, readArtifact } from '../scripts/lib/intake.mjs';
import { SITE, form } from './helpers.mjs';

const config = { url: SITE.siteUrl, trustedSameOrigin: SITE.trustedSameOrigin };
const today = '2026-01-10';
const issueOf = (changes) => ({ number: 7, user: { login: 'sam-dev' }, body: form(changes) });
let sharp;
try { createRequire(import.meta.url).resolve('sharp'); ({ default: sharp } = await import('sharp')); } catch { /* tested without images */ }
const needsSharp = { skip: !sharp && 'sharp is not installed' };

/** The header of a stored cover around `size` bytes of nothing. */
function fakeCover(size = 100) {
  const b = Buffer.alloc(20 + size);
  b.write('RIFF', 0); b.writeUInt32LE(b.length - 8, 4); b.write('WEBPVP8 ', 8); b.writeUInt32LE(size, 16);
  b.set([0x9d, 0x01, 0x2a], 23); b.writeUInt16LE(1280, 26); b.writeUInt16LE(720, 28);
  return b;
}
async function temp(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'browser-games-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function artifact(t, files) {
  const dir = await temp(t);
  for (const [name, data] of Object.entries(files)) await writeFile(path.join(dir, name), data);
  return dir;
}
const passed = JSON.stringify({ problems: [] });
const net = (image) => ({
  resolve: async () => [{ address: '8.8.8.8', family: 4 }],
  request: async (url) => (url.hostname === 'github.com' ? { status: 200, headers: {}, body: image } : { status: 200, headers: { 'content-type': 'text/html' }, body: Buffer.alloc(0) }),
});

test('both jobs together turn an issue into a listing', needsSharp, async (t) => {
  const root = await temp(t);
  const out = path.join(await temp(t), 'intake');
  const image = await sharp({ create: { width: 1600, height: 1000, channels: 4, background: '#3579' } }).withExif({ IFD0: { Copyright: 'x' } }).png().toBuffer();
  assert.deepEqual(await prepare({ root, issue: issueOf(), config, today, out, net: net(image) }), []);
  assert.deepEqual((await readdir(out)).sort(), ['cover.webp', 'result.json']);
  assert.deepEqual((await readdir(root)), [], 'the first job writes nothing in the repository');

  assert.deepEqual((await finish({ root, issue: issueOf(), config, today, from: out })).problems, []);
  assert.deepEqual(await readdir(root), [], 'a check writes nothing either');
  const { slug, problems } = await finish({ root, issue: issueOf(), config, today, from: out, write: true });
  assert.deepEqual([slug, problems], ['moon-hopper', []]);
  const game = JSON.parse(await readFile(path.join(root, 'games/moon-hopper/game.json'), 'utf8'));
  assert.equal(game.author.github, 'sam-dev');
  assert.deepEqual(await readFile(path.join(root, 'games/moon-hopper/cover.webp')), await readFile(path.join(out, 'cover.webp')));

  const again = await finish({ root, issue: issueOf(), config, today, from: out, write: true });
  assert.deepEqual(again.problems.map((p) => p.field), ['title', 'url']);
});

test('problems from the first job reach the comment once', needsSharp, async (t) => {
  const root = await temp(t);
  const out = path.join(root, 'out');
  await prepare({ root, issue: issueOf({ tagline: 'short' }), config, today, out, net: net(Buffer.from('not an image'.padEnd(64))) });
  assert.deepEqual(await readdir(out), ['result.json']);
  const { problems } = await finish({ root, issue: issueOf({ tagline: 'short' }), config, today, from: out, write: true });
  assert.deepEqual(problems.map((p) => p.field), ['tagline', 'cover']);
  await assert.rejects(readdir(path.join(root, 'games')));
});

test('a stored cover has one exact shape', needsSharp, async () => {
  const noise = Buffer.from(Array.from({ length: 1280 * 720 * 3 }, (_, i) => (i * 7919) % 251));
  for (const image of [sharp({ create: { width: 1280, height: 720, channels: 4, background: '#0000' } }).png(), sharp(noise, { raw: { width: 1280, height: 720, channels: 3 } }).withIccProfile('p3').jpeg()]) {
    const cover = await makeCover(await image.toBuffer());
    assert.ok(isStoredCover(cover));
    assert.ok(!isStoredCover(Buffer.concat([cover, Buffer.from('<script>')])));
  }
  const other = await sharp({ create: { width: 1270, height: 720, channels: 3, background: '#357' } }).webp().toBuffer();
  assert.ok(!isStoredCover(other));
  assert.ok(!isStoredCover(await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#357' } }).webp({ lossless: true }).toBuffer()));
});

test('the second job refuses anything unexpected from the first', async (t) => {
  const bad = [
    {}, { 'cover.webp': fakeCover() }, { 'result.json': '{' }, { 'result.json': 'null' }, { 'result.json': '{"problems":{}}' }, { 'result.json': '{"problems":[null]}' }, { 'result.json': '{"problems":[{"field":1,"message":"x"}]}' },
    { 'result.json': JSON.stringify({ problems: Array(51).fill({ field: 'a', message: 'b' }) }) }, { 'result.json': passed + ' '.repeat(70_000) },
    { 'result.json': passed, 'cover.webp': 'RIFF' }, { 'result.json': passed, 'cover.webp': fakeCover(4 * 1024 * 1024) }, { 'result.json': passed, 'cover.webp': Buffer.concat([fakeCover(), Buffer.from('xx')]) },
    { 'result.json': passed, 'cover.webp': fakeCover(), 'game.json': '{}' }, { 'result.json': passed, 'cover.webp': fakeCover(), '.npmrc': '' },
  ];
  const root = await temp(t);
  for (const files of bad) {
    const from = await artifact(t, files);
    await assert.rejects(readArtifact(from), undefined, Object.keys(files).join());
    const { problems } = await finish({ root, issue: issueOf(), config, today, from, write: true });
    assert.equal(problems[0].field, 'form');
  }
  const linked = await artifact(t, { 'result.json': passed });
  await symlink('/etc/hosts', path.join(linked, 'cover.webp'));
  await assert.rejects(readArtifact(linked));
  assert.equal((await finish({ root, issue: issueOf(), config, today, from: path.join(root, 'missing') })).problems[0].field, 'form');
  assert.deepEqual(await readdir(root), []);
  assert.deepEqual((await finish({ root, issue: issueOf(), config, today, from: await artifact(t, { 'result.json': passed }) })).problems.map((p) => p.field), ['cover']);
});

test('the second job applies the rules itself, whatever the first job says', async (t) => {
  const root = await temp(t);
  const from = await artifact(t, { 'result.json': passed, 'cover.webp': fakeCover() });
  for (const [changes, field] of [[{ url: 'https://127.0.0.1/' }, 'url'], [{ 'game-title': 'Fast Racing' }, 'title'], [{ 'game-title': '月月' }, 'slug'], [{ url: 'https://akhmadgo.github.io/x/' }, 'url'], [{ confirm: '- [ ] no' }, 'confirm']]) {
    const { problems } = await finish({ root, issue: issueOf(changes), config, today, from, write: true });
    assert.deepEqual(problems.map((p) => p.field), [field]);
  }
  assert.deepEqual(await readdir(root), []);
});

test('the finish command runs without any package installed', async (t) => {
  const root = await temp(t);
  const repo = fileURLToPath(new URL('..', import.meta.url));
  for (const dir of ['scripts', 'config']) await cp(path.join(repo, dir), path.join(root, dir), { recursive: true });
  const work = await artifact(t, { 'event.json': JSON.stringify({ issue: issueOf() }) });
  const from = await artifact(t, { 'result.json': passed, 'cover.webp': fakeCover() });
  const at = (name) => path.join(work, name);
  const run = (...args) => spawnSync(process.execPath, [path.join(root, 'scripts/intake.mjs'), 'finish', '--dir', from, '--comment', at('comment.md'), ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_EVENT_PATH: at('event.json'), GITHUB_OUTPUT: at('output') } });
  const first = run('--write', '--pr-body', at('pr.md'));
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.equal(await readFile(at('output'), 'utf8'), 'slug=moon-hopper\n');
  assert.match(await readFile(at('pr.md'), 'utf8'), /^Closes #7\n/);
  assert.deepEqual((await readdir(path.join(root, 'games/moon-hopper'))).sort(), ['cover.webp', 'game.json']);
  assert.equal(run('--write').status, 1, 'a second time the game exists');
  assert.match(await readFile(at('comment.md'), 'utf8'), /already in the store/);
  assert.equal(run().status, 0, 'a check never fails the job');
});
