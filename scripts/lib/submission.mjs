// Turns the body of a "Submit a game" issue into a listing. The body is text from a stranger.
import { makeCover } from './images.mjs';
import { safeFetch } from './net.mjs';
import { slugify } from './rules.mjs';
import { capped, fence, md, short } from './text.mjs';

/** Field ids and labels of .github/ISSUE_TEMPLATE/submit-game.yml, in order. A test keeps the two equal. */
export const FIELDS = [
  ['game-title', 'Game title'],
  ['tagline', 'Tagline'],
  ['description', 'Description'],
  ['url', 'Game address'],
  ['source', 'Source code address'],
  ['author', 'Your name or studio'],
  ['kind', 'Kind'],
  ['tags', 'Tags'],
  ['controls', 'Controls'],
  ['players', 'Players'],
  ['phone', 'Works on a phone'],
  ['embed', 'Can run inside the store page'],
  ['permissions', 'Browser permissions'],
  ['cover', 'Cover image'],
  ['cover-alt', 'Cover description'],
  ['confirm', 'Before you submit'],
];
export const CONFIRMATIONS = 2;
export const MARKER = '<!-- browser-games-intake -->';

// GitHub accepts images up to 10 MB. The stored cover is re-encoded and far smaller.
const MAX_COVER_BYTES = 10 * 1024 * 1024;
const LABELS = { title: 'game-title', coverAlt: 'cover-alt', 'author.name': 'author' };
const labelOf = (field) => new Map(FIELDS).get(LABELS[field] ?? field) ?? field;

/** Splits the body into { id: text }, or explains why it cannot be read safely. */
export function parseForm(body) {
  const lines = String(body ?? '').replace(/\r\n?/g, '\n').split('\n');
  const headings = new Map(FIELDS.map(([id, label]) => [`### ${label}`, id]));
  const found = [];
  lines.forEach((line, at) => { if (headings.has(line.trimEnd())) found.push({ id: headings.get(line.trimEnd()), at }); });

  // A field can contain a line that copies a heading. Then nobody can tell which part is real, so refuse.
  const expected = FIELDS.map(([id]) => id);
  if (found.length !== expected.length || found.some((f, i) => f.id !== expected[i]) || lines.slice(0, found[0]?.at).some((l) => l.trim())) {
    return { problems: [{ field: 'form', message: 'The form headings are missing, repeated or out of order. Keep every heading that starts with ### as the form made it, or open a new issue with the form.' }] };
  }
  const values = {};
  found.forEach(({ id, at }, i) => {
    const text = lines.slice(at + 1, found[i + 1]?.at).join('\n').trim();
    values[id] = text === '_No response_' ? '' : text;
  });
  return { values, problems: [] };
}

const list = (text) => [...new Set(text.toLowerCase().split(/[,\n]/).map((v) => v.replace(/^\s*[-*]\s+/, '').trim()).filter((v) => v && v !== 'none'))];
const yesNo = (text) => ({ yes: true, true: true, no: false, false: false })[text.toLowerCase()];
const line = (text) => text.replace(/\s+/g, ' ');

/** Builds the listing object from parsed fields. validateListing decides whether it is good. */
export function buildListing(values, { login, today }) {
  const problems = [];
  const bool = (id) => {
    const value = yesNo(values[id]);
    if (value === undefined) problems.push({ field: id, message: 'Write yes or no.' });
    return value ?? false;
  };
  const controls = list(values.controls);
  const permissions = list(values.permissions);
  if (controls.includes('gamepad') && !permissions.includes('gamepad')) permissions.push('gamepad');
  const game = {
    title: line(values['game-title']),
    tagline: line(values.tagline),
    description: values.description.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n'),
    url: values.url,
    ...(values.source && { source: values.source }),
    author: { name: line(values.author), github: login },
    kind: values.kind.toLowerCase(),
    tags: list(values.tags),
    controls,
    players: values.players.toLowerCase(),
    phone: bool('phone'),
    embed: bool('embed'),
    permissions,
    coverAlt: line(values['cover-alt']),
    added: today,
    status: 'live',
  };
  if ((values.confirm.match(/^- \[x\] /gim) ?? []).length !== CONFIRMATIONS) {
    problems.push({ field: 'confirm', message: 'Tick both boxes.' });
  }
  return { slug: slugify(game.title), game, problems };
}

/** The one image address in the cover field: a plain link, a Markdown image or an <img> tag. */
export function coverAddress(text) {
  const links = [...new Set(text.match(/https:\/\/[^\s"'<>()[\]]+/g) ?? [])];
  if (links.length === 1) return links[0];
  throw new Error(links.length ? 'Keep one image and remove the others.' : 'Drop an image into this field, or paste an https link to it.');
}

/** Covers come from GitHub's attachment hosts or from the game's own site, nowhere else. */
export function coverHostProblem(url, gameUrl) {
  const attachment = url.hostname === 'github.com' && url.pathname.startsWith('/user-attachments/');
  // github.com/user-attachments redirects to this storage bucket.
  const bucket = /^github-production-user-asset-[a-z0-9]+\.s3\.amazonaws\.com$/.test(url.hostname);
  const raw = url.hostname.endsWith('.githubusercontent.com');
  let own = false;
  try { own = url.origin === new URL(gameUrl).origin; } catch { /* the url field has its own message */ }
  return attachment || bucket || raw || own ? null : 'Drop the image into the form, or link to one on the same site as the game.';
}

export async function fetchCover(text, gameUrl, options = {}) {
  const file = await safeFetch(coverAddress(text), { accept: 'image/*', maxBytes: MAX_COVER_BYTES, allow: (url) => coverHostProblem(url, gameUrl), ...options });
  if (file.status !== 200) throw new Error(`The image address answered with status ${file.status}.`);
  return makeCover(file.body);
}

export const toJson = (game) => `${JSON.stringify(game, null, 2)}\n`;

const MAX_SHOWN_JSON = 8 * 1024;
const MAX_SHOWN_PROBLEMS = 30;
const showListing = (game) => {
  const json = toJson(game);
  return json.length > MAX_SHOWN_JSON ? 'The listing is too long to show here.' : fence(json, 'json');
};

/** The bot comment. Everything from the form is escaped or inside a fence. */
export function renderComment({ slug, game, problems }) {
  const out = [MARKER];
  if (problems.length) {
    out.push('Thank you for sending a game. These things need a change:', '', ...problems.slice(0, MAX_SHOWN_PROBLEMS).map((p) => `- **${md(short(labelOf(p.field), 60))}**: ${md(short(p.message))}`), '', 'Edit the issue text above to fix them. This comment updates after every edit.');
  } else {
    out.push('The automatic checks passed. A person now reviews the game and decides if it is added.');
  }
  if (game) out.push('', `The listing, \`games/${slug || 'unknown'}/game.json\`:`, '', showListing(game));
  return capped(`${out.join('\n')}\n`);
}

export function renderPullRequest({ slug, game, number }) {
  return capped([
    `Closes #${number}`, '',
    `Adds \`games/${slug}\` from the submission form. The cover was re-encoded and is in this pull request.`, '',
    'Before merging:', '',
    '- [ ] Play the game at the address in the listing',
    '- [ ] The title, text and cover match the game',
    '- [ ] The sender made the game or has the rights to it',
    '- [ ] You pressed "Approve workflows to run" and the `check` job passed', '',
    showListing(game), '',
  ].join('\n'));
}
