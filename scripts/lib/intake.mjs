// The two halves of the submission intake. They run in separate jobs.
// `prepare` opens addresses and decodes the image that a stranger sent, in a job that can only read.
// `finish` runs in the job that can write. It builds the listing again from the event with the rules on
// main, and takes only two things from the first job, as untrusted data: the messages and the cover bytes.
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isStoredCover } from './images.mjs';
import { readListings } from './listings.mjs';
import { checkOnline } from './online.mjs';
import { LIMITS, isSlug, validateListing } from './rules.mjs';
import { buildListing, fetchCover, parseForm, toJson } from './submission.mjs';
import { short } from './text.mjs';

const RESULT = 'result.json';
const COVER = 'cover.webp';
const MAX_RESULT = 64 * 1024;
const MAX_PROBLEMS = 50;

/** Everything that can be judged from the issue text and the repository alone. */
async function readIssue({ root, issue, config, today }) {
  const parsed = parseForm(issue.body);
  if (!parsed.values) return { problems: parsed.problems };
  const { slug, game, problems } = buildListing(parsed.values, { login: issue.user.login, today });
  const add = (field, message) => problems.push({ field, message });
  problems.push(...validateListing(game, { slug, siteUrl: config.url, trustedSameOrigin: config.trustedSameOrigin }));
  if (isSlug(slug) && await lstat(path.join(root, 'games', slug)).catch(() => null)) {
    add('title', 'A game with this name is already in the store. Choose another title. To change a game that is listed, open a pull request.');
  }
  // Trust in the store's own origin goes by slug, so a form must not be able to claim a trusted one.
  if (config.trustedSameOrigin.includes(slug)) add('title', 'This name is reserved. Choose another title.');
  const { listings } = await readListings(root, { config });
  if (listings.some((g) => g.url.replace(/\/$/, '') === game.url.replace(/\/$/, ''))) add('url', 'This address is already in the store.');
  return { slug, game, problems, coverText: parsed.values.cover };
}

/** Job 1. Writes result.json, and cover.webp when the cover is good, into the empty folder `out`. */
export async function prepare({ root, issue, config, today, out, net = {} }) {
  const { slug, game, problems, coverText } = await readIssue({ root, issue, config, today });
  await mkdir(out, { recursive: true });
  if (game) {
    try { await writeFile(path.join(out, COVER), await fetchCover(coverText, game.url, net)); } catch (error) { problems.push({ field: 'cover', message: error.message }); }
    if (!problems.some((p) => p.field === 'url')) problems.push(...await checkOnline({ slug, ...game }, { storeUrl: config.url, ...net }));
  }
  const kept = problems.slice(0, MAX_PROBLEMS).map(({ field, message }) => ({ field, message: short(message) }));
  await writeFile(path.join(out, RESULT), `${JSON.stringify({ problems: kept })}\n`);
  return kept;
}

/** Reads the folder that job 1 made. Throws when anything in it is not exactly what `prepare` writes. */
export async function readArtifact(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isFile() || (entry.name !== RESULT && entry.name !== COVER)) throw new Error('unexpected file');
  }
  const read = async (name, max) => {
    const file = path.join(dir, name);
    if ((await lstat(file)).size > max) throw new Error('file too large');
    return readFile(file);
  };
  const { problems } = JSON.parse(await read(RESULT, MAX_RESULT));
  if (!Array.isArray(problems) || problems.length > MAX_PROBLEMS || !problems.every((p) => typeof p?.field === 'string' && typeof p?.message === 'string')) throw new Error('bad result');
  let cover = null;
  if (entries.some((e) => e.name === COVER)) {
    cover = await read(COVER, LIMITS.cover.maxBytes);
    if (!isStoredCover(cover)) throw new Error('bad cover');
  }
  return { problems: problems.map(({ field, message }) => ({ field, message: short(message) })), cover };
}

/** Job 2. Returns { slug, game, problems }, and with `write` also creates games/<slug>/ when there are no problems. */
export async function finish({ root, issue, config, today, from, write = false }) {
  const { slug, game, problems } = await readIssue({ root, issue, config, today });
  let artifact;
  try { artifact = await readArtifact(from); } catch {
    artifact = { problems: [{ field: 'form', message: 'The checks could not finish. Edit the issue to run them again. If this stays, a maintainer will look at it.' }] };
  }
  const known = new Set(problems.map((p) => `${p.field}\n${short(p.message)}`));
  problems.push(...artifact.problems.filter((p) => !known.has(`${p.field}\n${p.message}`)));
  if (!problems.length && !artifact.cover) problems.push({ field: 'cover', message: 'The cover is missing.' });
  if (write && !problems.length) {
    const dir = path.join(root, 'games', slug);
    await mkdir(path.dirname(dir), { recursive: true });
    await mkdir(dir); // fails if it exists
    await writeFile(path.join(dir, 'game.json'), toJson(game), { flag: 'wx' });
    await writeFile(path.join(dir, COVER), artifact.cover, { flag: 'wx' });
  }
  return { slug, game, problems };
}
