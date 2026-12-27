import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { inspectImage, coverProblems, makeCover } from '../scripts/lib/images.mjs';
import { loadListings, readListings } from '../scripts/lib/listings.mjs';
import { scopeOf } from '../scripts/lib/scope.mjs';
import { SITE, listing } from './helpers.mjs';

const config = { url: SITE.siteUrl, trustedSameOrigin: SITE.trustedSameOrigin };
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(60)]);
const chunk = (type, size = 0) => { const b = Buffer.alloc(12 + size); b.writeUInt32BE(size); b.write(type, 4, 'latin1'); return b; };
const png = (...chunks) => Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', 13), ...chunks]);
let hasSharp = true;
try { createRequire(import.meta.url).resolve('sharp'); } catch { hasSharp = false; }

async function store(t, games) {
  const root = await mkdtemp(path.join(tmpdir(), 'browser-games-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, 'config'));
  await writeFile(path.join(root, 'config/site.json'), JSON.stringify(config));
  await mkdir(path.join(root, 'games'));
  for (const [slug, files] of Object.entries(games)) {
    await mkdir(path.join(root, 'games', slug));
    for (const [name, data] of Object.entries(files)) await writeFile(path.join(root, 'games', slug, name), data);
  }
  return root;
}
const good = (changes) => ({ 'game.json': JSON.stringify(listing(changes)), 'cover.jpg': JPG });
const fields = async (root) => (await readListings(root, { config })).problems.map((p) => p.field);

test('loads listings, newest first and then by title', async (t) => {
  const root = await store(t, {
    one: good({ title: 'Zed', url: 'https://a.com/1' }), two: good({ title: 'Abc', url: 'https://a.com/2' }), three: good({ title: 'New', added: '2026-02-01', url: 'https://a.com/3' }),
  });
  const listings = await loadListings(root);
  assert.deepEqual(listings.map((g) => g.slug), ['three', 'two', 'one']);
  assert.equal(listings[0].coverPath, path.join(root, 'games/three/cover.jpg'));
});

test('one error names every problem', async (t) => {
  const root = await store(t, { one: good({ title: '' }), two: { 'game.json': '{' } });
  await assert.rejects(loadListings(root), (e) => /"one" title/.test(e.message) && /"two" game.json/.test(e.message) && /"two" cover/.test(e.message));
});

test('unexpected files, folders and links are refused', async (t) => {
  assert.deepEqual(await fields(await store(t, { one: { ...good(), 'index.html': 'x' } })), ['files']);
  assert.deepEqual(await fields(await store(t, { one: { ...good(), 'cover.png': png() } })), ['cover']);
  assert.deepEqual(await fields(await store(t, { Bad_Name: good() })), ['folder']);

  const root = await store(t, { one: { 'game.json': good()['game.json'] }, two: good({ url: 'https://a.com/' }) });
  await writeFile(path.join(root, 'secret.jpg'), JPG);
  await symlink(path.join(root, 'secret.jpg'), path.join(root, 'games/one/cover.jpg'));
  await symlink(path.join(root, 'games/two'), path.join(root, 'games/three'));
  await writeFile(path.join(root, 'games/notes.txt'), 'x');
  const { problems, listings } = await readListings(root, { config });
  assert.deepEqual(problems.map((p) => [p.slug, p.field]), [['notes.txt', 'folder'], ['one', 'files'], ['one', 'cover'], ['three', 'folder']]);
  assert.deepEqual(listings.map((g) => g.slug), ['two']);
  await rm(path.join(root, 'games'), { recursive: true });
  await symlink(root, path.join(root, 'games'));
  assert.deepEqual(await fields(root), ['folder']);
});

test('a Finder file is ignored only on a computer, and only when it is a real file', async (t) => {
  const before = process.env.CI;
  t.after(() => { if (before === undefined) delete process.env.CI; else process.env.CI = before; });
  delete process.env.CI;
  const root = await store(t, { one: { ...good(), '.DS_Store': 'x' } });
  await writeFile(path.join(root, 'games/.DS_Store'), 'x');
  assert.deepEqual(await fields(root), []);
  process.env.CI = 'true';
  assert.deepEqual(await fields(root), ['folder', 'files']);
  delete process.env.CI;
  await rm(path.join(root, 'games/.DS_Store'));
  await mkdir(path.join(root, 'games/.DS_Store'));
  await rm(path.join(root, 'games/one/.DS_Store'));
  await symlink('/etc/hosts', path.join(root, 'games/one/.DS_Store'));
  assert.deepEqual(await fields(root), ['folder', 'files']);
});

test('tricks in game.json are refused', async (t) => {
  const json = JSON.stringify(listing());
  const files = (text) => ({ 'game.json': text, 'cover.jpg': JPG });
  assert.deepEqual(await fields(await store(t, { one: files(`{"url":"https://looks-fine.com/",${json.slice(1)}`) })), ['game.json']);
  assert.deepEqual(await fields(await store(t, { one: files(`{"\\u0075rl":"https://looks-fine.com/",${json.slice(1)}`) })), ['game.json']);
  assert.deepEqual(await fields(await store(t, { one: files(`\ufeff${json}`) })), ['game.json']);
  assert.deepEqual(await fields(await store(t, { one: files(Buffer.concat([Buffer.from(json), Buffer.from([0xff])])) })), ['game.json']);
  assert.deepEqual(await fields(await store(t, { one: files(json + ' '.repeat(20_000)) })), ['game.json']);
  assert.deepEqual(await fields(await store(t, { one: files('null') })), ['listing']);
  assert.deepEqual(await fields(await store(t, { one: good(), two: good() })), ['url']);
});

test('covers are judged by their bytes, not their name', async (t) => {
  assert.equal(inspectImage(Buffer.from(`<svg xmlns="x">${' '.repeat(40)}`)), null);
  assert.equal(inspectImage(Buffer.from('GIF89a'.padEnd(64))), null);
  assert.deepEqual(inspectImage(png(chunk('acTL', 8), chunk('IDAT', 4))), { format: 'png', animated: true });
  assert.deepEqual(inspectImage(png(chunk('IDAT', 4), chunk('IEND'))), { format: 'png', animated: false });
  const webp = Buffer.alloc(40);
  webp.write('RIFF', 0); webp.write('WEBPVP8X', 8); webp[20] = 0x02;
  assert.deepEqual(inspectImage(webp), { format: 'webp', animated: true });
  assert.deepEqual(await fields(await store(t, { one: { ...good(), 'cover.jpg': png(chunk('IDAT')) } })), ['cover']);
  assert.deepEqual(await fields(await store(t, { one: { ...good(), 'cover.jpg': Buffer.concat([JPG, Buffer.alloc(3 * 1024 * 1024)]) } })), ['cover']);
});

test('cover pixels are checked and submissions are re-encoded', { skip: !hasSharp && 'sharp is not installed' }, async () => {
  const { default: sharp } = await import('sharp');
  const make = (width, height) => sharp({ create: { width, height, channels: 3, background: '#357' } });
  assert.deepEqual(await coverProblems(await make(1280, 720).png().toBuffer()), []);
  assert.match((await coverProblems(await make(640, 360).png().toBuffer()))[0], /at least 960x540/);
  assert.match((await coverProblems(await make(1280, 960).png().toBuffer()))[0], /16:9/);
  const whole = await sharp(Buffer.from(Array.from({ length: 1280 * 720 * 3 }, (_, i) => (i * 7919) % 251)), { raw: { width: 1280, height: 720, channels: 3 } }).png().toBuffer();
  assert.match((await coverProblems(whole.subarray(0, whole.length / 2)))[0], /cannot be read/);

  const secret = 'SECRET-LOCATION';
  const jpeg = await make(1600, 1200).withExif({ IFD0: { ImageDescription: secret } }).jpeg().toBuffer();
  assert.ok(jpeg.includes(secret));
  const cover = await makeCover(Buffer.concat([jpeg, Buffer.from('<script>alert(1)</script>')]));
  assert.ok(!cover.includes(secret) && !cover.includes('<script>'));
  const { format, width, height } = await sharp(cover).metadata();
  assert.deepEqual([format, width, height], ['webp', 1280, 720]);
  assert.deepEqual(await coverProblems(cover), []);
  await assert.rejects(makeCover(await make(300, 200).png().toBuffer()), /Use at least/);
});

test('the check command fails on a bad listing and passes on a good one', { skip: !hasSharp && 'sharp is not installed' }, async (t) => {
  const { default: sharp } = await import('sharp');
  const cover = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#357' } }).jpeg().toBuffer();
  const root = await store(t, { one: { ...good(), 'cover.jpg': cover } });
  const run = () => spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/check.mjs', import.meta.url)), '--root', root], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: path.join(root, 'summary.md') } });
  const ok = run();
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  await writeFile(path.join(root, 'games/one/game.json'), JSON.stringify(listing({ title: 'x' })));
  const bad = run();
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /one \/ title/);
});

test('the scope notices tell a reviewer what is unusual', () => {
  const scope = (files, owners = {}, after = owners) => scopeOf({ files, author: 'Sam', before: (s) => owners[s] ?? null, after: (s) => after[s] ?? null });
  assert.deepEqual(scope(['games/one/game.json', 'games/one/cover.jpg'], {}, { one: 'sam' }), { slugs: ['one'], notices: [] });
  assert.match(scope(['games/one/game.json'], { one: 'alex' }).notices[0], /belongs to alex/);
  assert.match(scope(['games/one/game.json'], { one: 'alex' }, { one: 'sam' }).notices[0], /belongs to alex/);
  assert.match(scope(['games/one/game.json'], {}, { one: 'alex' }).notices[0], /names alex/);
  assert.equal(scope(['games/one/game.json', 'games/two/game.json'], { one: 'sam', two: 'sam' }).notices.length, 1);
  assert.equal(scope(['.github/workflows/check.yml']).notices.length, 2);
  assert.equal(scope(['README.md']).notices.length, 1);
  const removed = scope(['games/one/game.json'], { one: 'sam' }, {});
  assert.deepEqual([removed.slugs, removed.notices.length], [[], 1]);
  const odd = scope(['games/$(id)/game.json', 'games/.DS_Store/evil.js']);
  assert.deepEqual(odd.slugs, []);
  assert.ok(odd.notices.some((n) => /valid name: \$\(id\), \.DS_Store/.test(n)));
  for (const file of ['.npmrc', 'site/play.js', 'tests/x.test.mjs', 'ratings/worker.mjs', 'schema/game.schema.json', 'games', 'games/one/sub/x.js', 'LICENSE/x', 'notes.md/x.js']) {
    assert.ok(scope([file]).notices.some((n) => /Read the change/.test(n)), file);
  }
  for (const file of ['README.md', 'LICENSE']) assert.ok(!scope([file]).notices.some((n) => /Read the change/.test(n)), file);
});
