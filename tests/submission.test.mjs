import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { validateListing } from '../scripts/lib/rules.mjs';
import { CONFIRMATIONS, FIELDS, buildListing, coverAddress, coverHostProblem, fetchCover, parseForm, renderComment, renderPullRequest } from '../scripts/lib/submission.mjs';
import { capped, fence, md, plain, short } from '../scripts/lib/text.mjs';
import { SITE, answers, form } from './helpers.mjs';

const build = (changes) => {
  const parsed = parseForm(form(changes));
  assert.deepEqual(parsed.problems, []);
  const built = buildListing(parsed.values, { login: 'sam-dev', today: '2026-01-10' });
  return { ...built, problems: [...built.problems, ...validateListing(built.game, { slug: built.slug, ...SITE })] };
};

test('a filled-in form becomes a valid listing', () => {
  const { slug, game, problems } = build();
  assert.deepEqual(problems, []);
  assert.equal(slug, 'moon-hopper');
  assert.deepEqual(game, {
    title: 'Moon Hopper', tagline: answers.tagline,
    description: 'Hop from one small moon to the next.\n\nEvery jump uses light, and light comes from the sun side.',
    url: 'https://game.com/moon/', author: { name: 'Sam', github: 'sam-dev' }, kind: 'game', tags: ['platformer', '3d'], controls: ['keyboard', 'gamepad'],
    players: 'solo', phone: false, embed: true, permissions: ['gamepad'], coverAlt: answers['cover-alt'], added: '2026-01-10', status: 'live',
  });
});

test('a heading copied into a field is refused, so it cannot replace another field', () => {
  for (const field of ['game-title', 'description', 'cover']) {
    const { values, problems } = parseForm(form({ [field]: `Text\n\n### Game address\n\nhttps://evil.com/` }));
    assert.equal(values, undefined);
    assert.equal(problems[0].field, 'form');
  }
  const { values } = parseForm(form({ description: 'Some text\n### Another heading\nmore' }));
  assert.equal(values.url, answers.url);
});

test('missing headings, extra text and odd bodies are refused', () => {
  for (const body of [null, undefined, '', 'hello', '### Game title\n\nx', `hi\n${form()}`, form().split('### Tags')[0], form() + form()]) {
    assert.equal(parseForm(body).problems.length, 1, String(body).slice(0, 30));
  }
});

test('wrong answers point at the right field', () => {
  const fields = (changes) => build(changes).problems.map((p) => p.field);
  assert.deepEqual(fields({ phone: 'maybe' }), ['phone']);
  assert.deepEqual(fields({ tags: 'racing, casino' }), ['tags']);
  assert.deepEqual(fields({ confirm: '- [x] one\n- [ ] two' }), ['confirm']);
  assert.deepEqual(fields({ url: 'javascript:alert(1)' }), ['url']);
  assert.deepEqual(fields({ permissions: 'camera' }), ['permissions']);
  assert.deepEqual(fields({ description: `<img src=x onerror=alert(1)> ${'x'.repeat(60)}` }), ['description']);
  assert.deepEqual(fields({ phone: 'constructor' }), ['phone']);
});

test('comments cannot ping, link, draw images or add HTML', () => {
  const nasty = '@everyone <img src=x> ![p](https://evil.com/p.png) [x](https://evil.com) #1 `code` https://evil.com www.evil.com\n```\n@team\n# big\n````\n@team2';
  const { slug, game } = build({ description: `${nasty} ${'x'.repeat(40)}` });
  const problems = [{ field: nasty, message: nasty }];
  for (const text of [renderComment({ slug, game, problems }), renderPullRequest({ slug, game, number: 5 })]) {
    // Remove real fences the way GitHub reads them, then look at what is left.
    const outside = text.replace(/^(`{3,})[a-z]*\n[\s\S]*?\n\1$/gm, '');
    assert.doesNotMatch(outside, /@\w|<img|(?<!\\)!\[|(?<!\\)\[x\]\(|https:\/\/evil|www\.evil|#1(?!\d)/);
    assert.ok(text.includes('@everyone'), 'the listing itself is shown inside the fence');
  }
  assert.equal(md('a|b'), 'a\\|b');
  assert.equal(plain('x\n::set-output name=a::b\r##[command]'), 'x : :set-output name=a: :b ## [command]');
  assert.equal(plain(':::error::x'), ': : :error: :x');
  assert.doesNotMatch(plain(':'.repeat(9)), /::/);
  assert.doesNotMatch(md('GH-12'), /GH\\?-1/);
  const inner = 'a\n`````\nb';
  assert.equal(fence(inner).split('\n')[0], '``````');
});

test('covers come only from GitHub attachments or the site of the game', async () => {
  assert.equal(coverAddress('<img width="10" alt="x" src="https://github.com/user-attachments/assets/1" />'), 'https://github.com/user-attachments/assets/1');
  assert.throws(() => coverAddress('none'), /Drop an image/);
  assert.throws(() => coverAddress('https://a.com/1.png https://a.com/2.png'), /Keep one/);
  const ok = (url) => coverHostProblem(new URL(url), 'https://game.com/moon/') === null;
  for (const url of ['https://github.com/user-attachments/assets/1', 'https://user-images.githubusercontent.com/1.png', 'https://github-production-user-asset-6210df.s3.amazonaws.com/1', 'https://game.com/cover.png']) assert.ok(ok(url), url);
  for (const url of ['https://github.com/evil/x/raw/main/a.png', 'https://github.com/user-attachments/../evil', 'https://evilgithubusercontent.com/1', 'https://evil.s3.amazonaws.com/1', 'https://sub.game.com/1.png', 'https://game.com.evil.com/1.png']) assert.ok(!ok(url), url);

  const net = { resolve: async () => [{ address: '8.8.8.8', family: 4 }], request: async () => ({ status: 302, headers: { location: 'https://evil.com/x.png' } }) };
  await assert.rejects(fetchCover('https://game.com/c.png', 'https://game.com/', net), /redirects to a place that is not allowed/);
  const svg = { ...net, request: async () => ({ status: 200, headers: { 'content-type': 'image/png' }, body: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${' '.repeat(50)}</svg>`) }) };
  await assert.rejects(fetchCover('https://game.com/c.png', 'https://game.com/', svg), /not a JPEG, PNG or WebP/);
});

test('the issue form and the parser use the same fields', async () => {
  const yml = await readFile(new URL('../.github/ISSUE_TEMPLATE/submit-game.yml', import.meta.url), 'utf8');
  const found = [...yml.matchAll(/^ {4}id: (.+)\n {4}attributes:\n {6}label: (.+)$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(found, FIELDS);
  assert.equal(yml.match(/^ {8}- label: /gm).length, CONFIRMATIONS);
  assert.ok(yml.includes('labels: [submission]'));
});

test('long input cannot make a comment that GitHub refuses', () => {
  const long = '&@#'.repeat(20_000);
  const { slug, game } = build({ 'game-title': long, description: long });
  const problems = Array.from({ length: 200 }, () => ({ field: long, message: long }));
  for (const text of [renderComment({ slug, game, problems }), renderPullRequest({ slug, game, number: 5 })]) {
    assert.ok(text.length < 60_000, String(text.length));
    assert.match(text, /too long to show/);
  }
  assert.equal([...short('\u{1f319}'.repeat(300))].length, 200);
  assert.equal(short('x'.repeat(200)).length, 200);
  const cut = capped('line of text\n'.repeat(10_000));
  assert.ok(cut.length <= 60_000 && cut.endsWith('left out because it is too long.\n'));
  assert.equal(capped('a'), 'a');
});
