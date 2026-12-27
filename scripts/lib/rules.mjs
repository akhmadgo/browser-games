// The rules for a listing. Pure JavaScript with no imports: the checks and the submit form in the browser share this file.

export const TAGS = ['racing', 'action', 'puzzle', 'platformer', 'strategy', 'simulation', 'adventure', 'arcade', 'sports', 'card', 'word', 'rhythm', 'educational', 'sandbox', 'space', 'story', '3d', 'multiplayer'];
export const CONTROLS = ['keyboard', 'mouse', 'touch', 'gamepad'];
export const PERMISSIONS = ['popups', 'clipboard-write', 'gamepad', 'modals'];
export const KINDS = ['game', 'explore'];
export const PLAYERS = ['solo', 'multiplayer', 'both'];
export const STATUSES = ['live', 'paused'];
export const LIMITS = {
  slug: { min: 2, max: 40 },
  title: { min: 2, max: 40 },
  tagline: { min: 10, max: 90 },
  description: { min: 40, max: 700 },
  url: { max: 500 },
  authorName: { min: 1, max: 40 },
  tags: { min: 1, max: 4 },
  coverAlt: { min: 10, max: 140 },
  cover: { minWidth: 960, minHeight: 540, ratio: 16 / 9, ratioTolerance: 0.02, maxBytes: 3 * 1024 * 1024 },
};

const REQUIRED = ['title', 'tagline', 'description', 'url', 'author', 'kind', 'tags', 'controls', 'players', 'phone', 'embed', 'permissions', 'coverAlt', 'added', 'status'];
const KEYS = [...REQUIRED, 'source'];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const GITHUB_NAME = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i;

// Control, format (bidi, zero-width, tag), private-use and unpaired surrogate characters,
// line separators, letters that draw as nothing, and variation selectors.
// U+FE0F is allowed right after an emoji, where keyboards put it.
const HIDDEN = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u034F\u115F\u1160\u17B4\u17B5\u180B-\u180F\u2800\u3164\uFE00-\uFE0E\uFFA0\u{E0100}-\u{E01EF}]|(?<!\p{Extended_Pictographic})\uFE0F/u;
const STACKED_MARKS = /\p{M}{4,}/u;

const LOCAL_ENDINGS = ['localhost', 'local', 'localdomain', 'internal', 'intranet', 'lan', 'home', 'corp', 'private', 'test', 'example', 'invalid', 'onion', 'arpa', 'alt'];

export function isSlug(value) {
  return typeof value === 'string' && value.length >= LIMITS.slug.min && value.length <= LIMITS.slug.max && SLUG.test(value);
}

export function slugify(title) {
  return String(title ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/['\u2019]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, LIMITS.slug.max)
    .replace(/^-+|-+$/g, '');
}

/** What is wrong with where this parsed URL points, or null. Used for listings and again for every redirect. */
export function hostProblem(u) {
  if (u.protocol !== 'https:') return 'Use an address that starts with https://.';
  if (u.username || u.password) return 'Remove the user name and password from the address.';
  if (u.port) return 'Remove the port number. The game must be on the normal https port.';
  const host = u.hostname;
  if (host.startsWith('[') || /^[\d.]+$/.test(host)) return 'Use a domain name, not an IP address.';
  if (host.endsWith('.')) return 'Remove the dot at the end of the domain name.';
  const labels = host.split('.');
  if (labels.length < 2 || LOCAL_ENDINGS.includes(labels.at(-1))) return 'Use a public address that anyone can open, not a local one.';
  if (host.length > 253 || !labels.every((l) => /^[a-z0-9_]([a-z0-9_-]{0,61}[a-z0-9_])?$/.test(l)) || !/^([a-z]{2,}|xn--[a-z0-9-]+)$/.test(labels.at(-1))) {
    return 'Use a valid public domain name.';
  }
  return null;
}

/** What is wrong with an address as typed in a listing, or null. */
export function urlProblem(value) {
  if (typeof value !== 'string' || !value) return 'Add the address as text, for example https://example.com/game/.';
  if (value.length > LIMITS.url.max) return `Use an address of at most ${LIMITS.url.max} characters.`;
  // Browsers drop or rewrite spaces, line breaks and backslashes, so what a reviewer reads would not be what opens.
  if (/[^\x21-\x7e]|[\\<>"'`{}|^]/.test(value)) return 'Use only plain address characters: no spaces, quotes, backslashes or accented letters. Copy the address from the browser bar.';
  if (!/^https:\/\//.test(value)) return 'Use an address that starts with https://.';
  let u;
  try { u = new URL(value); } catch { return 'This is not a valid address. Copy it from the browser bar.'; }
  const host = hostProblem(u);
  if (host) return host;
  if (value.includes('#')) return 'Remove the # and everything after it.';
  if (value.slice(8).split(/[/?]/)[0].includes('@')) return 'Remove the user name and password from the address.';
  if (u.href !== value && u.href !== `${value}/`) return 'Write the address the way the browser bar shows it: lower case domain, no port, no "../" parts.';
  return null;
}

function textProblem(value, { min, max }, { lines = false } = {}) {
  if (typeof value !== 'string') return 'Add this as text.';
  const checked = lines ? value.replace(/\n/g, ' ') : value;
  if (!lines && /[\r\n]/.test(value)) return 'Keep this on one line.';
  if (HIDDEN.test(checked)) return 'Remove hidden characters (control, zero-width or text direction characters). Joined emoji contain them too. Typing the text again removes them.';
  if (/[^\S \n]/.test(value)) return 'Use normal spaces only.';
  if (/[<>]/.test(value)) return 'Remove the < and > characters. Only plain text is shown.';
  if (STACKED_MARKS.test(value.normalize('NFD'))) return 'Remove the stacked accent marks.';
  if (value !== value.trim()) return 'Remove the spaces at the start and end.';
  if (/ {2}/.test(value)) return 'Use one space at a time.';
  if (/\n{3}/.test(value)) return 'Use one empty line between paragraphs.';
  const length = [...value].length;
  if (length < min) return `Write at least ${min} characters. This has ${length}.`;
  if (length > max) return `Use at most ${max} characters. This has ${length}.`;
  return null;
}

function listProblem(value, allowed, min, max) {
  const all = allowed.join(', ');
  if (!Array.isArray(value)) return `Make this a list. Allowed: ${all}.`;
  if (!value.every((v) => typeof v === 'string' && allowed.includes(v))) return `Use only these: ${all}.`;
  if (new Set(value).size !== value.length) return 'Remove the repeated entry.';
  if (value.length < min) return `Choose at least ${min}. Allowed: ${all}.`;
  if (value.length > max) return `Choose at most ${max}.`;
  return null;
}

function dateProblem(value) {
  const wrong = 'Use a real date written as YYYY-MM-DD.';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return wrong;
  const time = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) return wrong;
  if (value < '2020-01-01') return 'Use the date the listing was added to the store.';
  if (time > Date.now() + 86_400_000) return 'Use a date that is not in the future.';
  return null;
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Every problem with a listing, as [{ field, message }]. An empty array means it is valid. */
export function validateListing(obj, { slug, siteUrl, trustedSameOrigin = [] } = {}) {
  if (!isObject(obj)) return [{ field: 'listing', message: 'The listing must be a JSON object.' }];
  const problems = [];
  const add = (field, message) => { if (message) problems.push({ field, message }); };
  const has = (key) => Object.hasOwn(obj, key);
  const test = (key, check) => { if (has(key)) add(key, check(obj[key])); };
  const oneOf = (allowed) => (v) => (typeof v === 'string' && allowed.includes(v) ? null : `Use one of: ${allowed.join(', ')}.`);
  const bool = (v) => (typeof v === 'boolean' ? null : 'Use true or false, without quotes.');

  if (slug !== undefined && !isSlug(slug)) {
    add('slug', `Use ${LIMITS.slug.min} to ${LIMITS.slug.max} lower case letters, digits and single dashes, for example my-game.`);
  }
  for (const key of Object.keys(obj)) {
    if (!KEYS.includes(key)) add('listing', `Remove the unknown field ${JSON.stringify(key.slice(0, 40))}.`);
  }
  for (const key of REQUIRED) if (!has(key)) add(key, 'This field is missing.');

  test('title', (v) => textProblem(v, LIMITS.title));
  test('tagline', (v) => textProblem(v, LIMITS.tagline));
  test('description', (v) => textProblem(v, LIMITS.description, { lines: true }));
  test('coverAlt', (v) => textProblem(v, LIMITS.coverAlt));
  test('source', urlProblem);
  test('url', (v) => {
    const problem = urlProblem(v);
    if (problem || !siteUrl) return problem;
    const site = new URL(siteUrl);
    const game = new URL(v);
    if (game.origin !== site.origin) return null;
    if (!trustedSameOrigin.includes(slug)) return `Games on ${site.host} are limited to the ones the store owner made. Host the game on your own address.`;
    if (game.pathname.startsWith(site.pathname)) return 'This is the address of the store itself. Use the address of the game.';
    return null;
  });
  test('author', (v) => {
    if (!isObject(v)) return 'Use an object with "name" and "github".';
    for (const key of Object.keys(v)) {
      if (key !== 'name' && key !== 'github') add('author', `Remove the unknown field ${JSON.stringify(key.slice(0, 40))}.`);
    }
    add('author.name', Object.hasOwn(v, 'name') ? textProblem(v.name, LIMITS.authorName) : 'This field is missing.');
    if (!Object.hasOwn(v, 'github')) add('author.github', 'This field is missing.');
    else if (typeof v.github !== 'string' || !GITHUB_NAME.test(v.github)) add('author.github', 'Use a GitHub user name, without @ and without the full link.');
    return null;
  });
  test('kind', oneOf(KINDS));
  test('players', oneOf(PLAYERS));
  test('status', oneOf(STATUSES));
  test('phone', bool);
  test('embed', bool);
  test('tags', (v) => listProblem(v, TAGS, LIMITS.tags.min, LIMITS.tags.max));
  test('controls', (v) => listProblem(v, CONTROLS, 1, CONTROLS.length));
  test('permissions', (v) => {
    const problem = listProblem(v, PERMISSIONS, 0, PERMISSIONS.length);
    if (problem) return problem;
    if (Array.isArray(obj.controls) && obj.controls.includes('gamepad') && !v.includes('gamepad')) return 'The controls include a gamepad, so add gamepad here too.';
    return null;
  });
  test('added', dateProblem);
  return problems;
}

// allow-forms: without it the browser never fires submit events, so a name or room code box would do nothing.
// It gives a game no new reach, because its scripts can already send what a player types to its own site.
const SANDBOX = ['allow-scripts', 'allow-same-origin', 'allow-pointer-lock', 'allow-forms'];
const ALLOWED = ['fullscreen', 'autoplay', 'accelerometer', 'gyroscope'];
const DENIED = ['camera', 'microphone', 'geolocation', 'payment', 'usb', 'serial', 'hid', 'bluetooth', 'midi', 'display-capture', 'publickey-credentials-get', 'identity-credentials-get', 'clipboard-read'];

/** The iframe sandbox and allow attributes for a game. Top navigation and downloads are never granted. */
export function frameSettings(game) {
  const wanted = Array.isArray(game?.permissions) ? game.permissions : [];
  const sandbox = [...SANDBOX];
  if (wanted.includes('popups')) sandbox.push('allow-popups', 'allow-popups-to-escape-sandbox');
  if (wanted.includes('modals')) sandbox.push('allow-modals');
  const allow = [...ALLOWED];
  const denied = [...DENIED];
  for (const feature of ['gamepad', 'clipboard-write']) (wanted.includes(feature) ? allow : denied).push(feature);
  return { sandbox: sandbox.join(' '), allow: [...allow, ...denied.map((f) => `${f} 'none'`)].join('; ') };
}
