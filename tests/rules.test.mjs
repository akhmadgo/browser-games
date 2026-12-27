import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { CONTROLS, KINDS, LIMITS, PERMISSIONS, PLAYERS, TAGS, frameSettings, isSlug, slugify, urlProblem, validateListing } from '../scripts/lib/rules.mjs';
import { SITE, listing, without } from './helpers.mjs';

const fields = (game, slug = 'moon-hopper') => validateListing(game, { slug, ...SITE }).map((p) => p.field);

test('a valid listing has no problems', () => {
  assert.deepEqual(fields(listing()), []);
  assert.deepEqual(fields(listing({ source: 'https://github.com/sam-dev/moon', title: 'Oʻyin 月 🌙 ❤\ufe0f', permissions: [...PERMISSIONS], controls: [...CONTROLS] })), []);
});

test('every required field must be present, and only source is optional', () => {
  for (const key of Object.keys(listing())) assert.deepEqual(fields(without(key)), [key]);
});

test('each wrong value is reported on its own field', () => {
  const cases = {
    title: ['', 'A', 'x'.repeat(41), 5, null, ' Moon', 'Moon  Hop', 'Moon\nHop', 'Moon <b>'],
    tagline: ['short', 'x'.repeat(91), 'one line\nand another line'],
    description: ['too short', 'x'.repeat(701), `${'x'.repeat(50)}\n\n\n${'x'.repeat(50)}`, `${'x'.repeat(50)}\r\n\r\nmore`, `<script>${'x'.repeat(50)}`],
    url: ['', 'http://a.com/', 7, null],
    source: ['ftp://a.com/', '', null, 'javascript:alert(1)'],
    kind: ['app', '', null, ['game']],
    players: ['two', null],
    status: ['draft', null],
    phone: ['yes', 1, null],
    embed: ['true', 0],
    tags: [[], ['nope'], ['space', 'space'], TAGS.slice(0, 5), 'space', [['space']]],
    controls: [[], ['wheel'], ['keyboard', 'keyboard'], null],
    permissions: [['camera'], ['popups', 'popups'], null, 'popups'],
    coverAlt: ['short', 'x'.repeat(141)],
    added: ['2026-02-30', '2026-1-1', '9999-01-01', '1999-01-01', 20260101, null, '2026-01-10T00:00:00Z'],
  };
  for (const [key, values] of Object.entries(cases)) {
    for (const value of values) assert.deepEqual(fields(listing({ [key]: value })), [key], `${key} = ${JSON.stringify(value)}`);
  }
  assert.deepEqual(fields(listing({ author: 'Sam' })), ['author']);
  assert.deepEqual(fields(listing({ author: {} })), ['author.name', 'author.github']);
  assert.deepEqual(fields(listing({ author: { name: 'Sam', github: 'sam', email: 'x' } })), ['author']);
  for (const github of ['@sam', 'https://github.com/sam', '-sam', 'sam-', 'a--b', 'x'.repeat(40), 'sam_dev', '', 1]) {
    assert.deepEqual(fields(listing({ author: { name: 'Sam', github } })), ['author.github'], String(github));
  }
  for (const value of [null, [], 'text', 3]) assert.deepEqual(fields(value), ['listing']);
});

test('unknown fields are errors, including __proto__', () => {
  assert.deepEqual(fields(listing({ html: 'x' })), ['listing']);
  const sneaky = JSON.parse(`{"__proto__": {"x": 1}, ${JSON.stringify(listing()).slice(1)}`);
  assert.deepEqual(fields(sneaky), ['listing']);
});

test('a gamepad game must ask for the gamepad permission', () => {
  assert.deepEqual(fields(listing({ controls: ['gamepad'] })), ['permissions']);
});

test('hidden and confusing characters are rejected in every text field', () => {
  const bad = ['\u0000', '\u0007', '\u001b', '\u007f', '\u0085', '\u00ad', '\u034f', '\u061c', '\u115f', '\u200b', '\u200d', '\u200e', '\u180b', '\u180f', '\ufe00', '\ufe0e', '\ufe0f', '\u{e0100}', '\u{e01ef}', '\u2028', '\u202e', '\u2060', '\u2066', '\u2800', '\u3164', '\ufeff', '\uffa0', '\ue000', '\ud800', '\u{e0041}', '\u00a0', '\u2003', '\u3000', '\t', 'a\u0301\u0301\u0301\u0301\u0301'];
  for (const c of bad) {
    for (const key of ['title', 'tagline', 'description', 'coverAlt']) {
      const value = `${listing()[key].slice(0, 20)}${c}x${listing()[key].slice(20)}`;
      assert.deepEqual(fields(listing({ [key]: value })), [key], `${key} with ${JSON.stringify(c)}`);
    }
    assert.deepEqual(fields(listing({ author: { name: `S${c}m`, github: 'sam' } })), ['author.name']);
  }
});

test('an emoji may have one variation selector, and no more', () => {
  assert.deepEqual(fields(listing({ title: 'Moon \u2600\ufe0f Hop' })), []);
  for (const title of ['Moon \u2600\ufe0f\ufe0f', 'Mo\ufe0fon', '\ufe0fMoon', 'Moon \u2600\ufe03']) assert.deepEqual(fields(listing({ title })), ['title']);
});

test('unsafe or unclear addresses are rejected', () => {
  const bad = [
    'http://a.com/', 'HTTPS://a.com/', '//a.com/', 'https:a.com', 'https:/a.com', 'https:\\\\a.com', 'javascript:alert(1)', 'data:text/html,x', 'blob:https://a.com/x', 'file:///etc/passwd',
    'https://user@a.com/', 'https://user:pw@a.com/', 'https://@a.com/', 'https://a.com@b.com/', 'https://a.com:8443/', 'https://a.com:443/', 'https://a.com:/',
    'https://127.0.0.1/', 'https://127.1/', 'https://2130706433/', 'https://0x7f000001/', 'https://0177.0.0.1/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/', 'https://8.8.8.8/',
    'https://localhost/', 'https://a.localhost/', 'https://intranet/', 'https://printer.local/', 'https://metadata.google.internal/', 'https://a.com./', 'https://localhost./', 'https://router.lan/',
    'https://a.com/#top', 'https://a.com/#', 'https://A.com/', 'https://a.com/x/../y', 'https://a.com/%2e%2e/y', 'https://a.com/a b', ' https://a.com/', 'https://a.com/\n', 'https://a\t.com/', 'https://a.com\\@b.com/',
    'https://аpple.com/', 'https://a。com/', 'https://a.com/é', 'https://a.com/"onload=x', "https://a.com/'x", 'https://a.com/<x>', 'https://-a.com/', 'https://a..com/', 'https://', `https://a.com/${'x'.repeat(500)}`,
  ];
  for (const url of bad) assert.ok(urlProblem(url), url);
  for (const url of ['https://a.com', 'https://a.com/', 'https://my-game.itch.io/x?level=1&b=%20', 'https://xn--80ak6aa92e.com/', 'https://sam_dev.example.com/a/index.html']) assert.equal(urlProblem(url), null, url);
});

test('the origin of the store is only for trusted slugs, and never the store itself', () => {
  const own = 'https://akhmadgo.github.io/fast-racing/';
  assert.deepEqual(fields(listing({ url: own }), 'fast-racing'), []);
  assert.deepEqual(fields(listing({ url: own }), 'moon-hopper'), ['url']);
  assert.deepEqual(fields(listing({ url: own }), undefined), ['url']);
  assert.deepEqual(fields(listing({ url: 'https://akhmadgo.github.io/browser-games/' }), 'fast-racing'), ['url']);
  assert.deepEqual(fields(listing({ url: 'https://someone.github.io/x/' })), []);
});

test('slugs', () => {
  for (const slug of ['a', '', 'A-b', 'a--b', '-a', 'a-', '../x', 'a/b', 'a_b', 'x'.repeat(41), '__proto__']) {
    assert.equal(isSlug(slug), false, slug);
    assert.ok(fields(listing(), slug).includes('slug'));
  }
  assert.equal(slugify("Café: Don't Stop!"), 'cafe-dont-stop');
  assert.equal(slugify('../../etc/passwd'), 'etc-passwd');
  assert.equal(slugify('月'), '');
  assert.ok(isSlug(slugify(`${'a'.repeat(39)} bcd`)));
});

test('frameSettings grants only what the contract lists', () => {
  const plain = frameSettings(listing());
  assert.equal(plain.sandbox, 'allow-scripts allow-same-origin allow-pointer-lock allow-forms');
  assert.match(plain.allow, /^fullscreen; autoplay; accelerometer; gyroscope; /);
  const denied = ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'serial', 'hid', 'bluetooth', 'midi', 'display-capture', 'publickey-credentials-get', 'identity-credentials-get', 'clipboard-read'];
  const hostile = ['allow-top-navigation', 'allow-top-navigation-by-user-activation', 'allow-downloads', 'camera', 'camera *', "x; camera *", '__proto__', null, 7];
  const all = frameSettings({ permissions: [...PERMISSIONS, ...hostile] });
  for (const { sandbox, allow } of [plain, all, frameSettings({}), frameSettings(undefined), frameSettings({ permissions: 'popups allow-top-navigation' })]) {
    assert.doesNotMatch(sandbox, /top-navigation|download|presentation|storage-access/);
    for (const feature of denied) assert.ok(allow.split('; ').includes(`${feature} 'none'`), feature);
    assert.doesNotMatch(allow, /\*/);
  }
  assert.deepEqual(all.sandbox.split(' ').slice(4), ['allow-popups', 'allow-popups-to-escape-sandbox', 'allow-modals']);
  assert.ok(all.allow.includes('; gamepad; clipboard-write; '));
  assert.ok(plain.allow.includes("gamepad 'none'") && plain.allow.includes("clipboard-write 'none'"));
});

test('the editor schema and the rules agree', async () => {
  const schema = JSON.parse(await readFile(new URL('../schema/game.schema.json', import.meta.url), 'utf8'));
  const p = schema.properties;
  assert.deepEqual(new Set(schema.required), new Set(Object.keys(listing())));
  assert.deepEqual([p.tags.items.enum, p.controls.items.enum, p.permissions.items.enum, p.kind.enum, p.players.enum], [TAGS, CONTROLS, PERMISSIONS, KINDS, PLAYERS]);
  for (const key of ['title', 'tagline', 'description', 'coverAlt']) assert.deepEqual([p[key].minLength, p[key].maxLength], [LIMITS[key].min, LIMITS[key].max], key);
});
