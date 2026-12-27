// Reads games/ from disk as data. Nothing in there is ever run.
import { constants } from 'node:fs';
import { lstat, open, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { inspectImage } from './images.mjs';
import { LIMITS, isSlug, validateListing } from './rules.mjs';

const COVERS = ['cover.jpg', 'cover.png', 'cover.webp'];
const MAX_JSON = 16 * 1024;
// Finder writes this file on a Mac. A checkout in CI never has a reason to contain it.
const isFinderFile = (entry) => entry.name === '.DS_Store' && entry.isFile() && !process.env.CI;

export async function loadConfig(root) {
  return JSON.parse(await readFile(path.join(root, 'config', 'site.json'), 'utf8'));
}

/** JSON.parse keeps the last of two equal keys, so a reviewer could read one value and the site use another. */
function repeatedKey(text) {
  const seen = new Set();
  for (const [, string, colon] of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?/g)) {
    if (!colon) continue;
    const key = JSON.parse(string);
    if (seen.has(key)) return key;
    seen.add(key);
  }
  return null;
}

/** The bytes of a regular file, or null when it is larger than `max`. One handle, so the file that is measured is the file that is read. */
export async function readCapped(file, max) {
  const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error('not a regular file');
    return info.size > max ? null : await handle.readFile();
  } finally { await handle.close(); }
}

async function readOne(root, slug, config) {
  const dir = path.join(root, 'games', slug);
  const problems = [];
  const add = (field, message) => problems.push({ slug, field, message });
  const listing = { slug, dir };

  const info = await lstat(dir).catch(() => null);
  if (!info) return add('folder', 'There is no such folder in games/.'), { problems };
  if (!info.isDirectory()) return add('folder', 'games/ may only contain one folder per game. Remove this file or link.'), { problems };
  if (!isSlug(slug)) return add('folder', 'Name the folder with 2 to 40 lower case letters, digits and single dashes, for example my-game.'), { problems };

  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (isFinderFile(entry)) continue;
    if (!entry.isFile()) add('files', `Remove ${JSON.stringify(entry.name)}. Links and folders are not allowed here.`);
    else if (entry.name !== 'game.json' && !COVERS.includes(entry.name)) add('files', `Remove ${JSON.stringify(entry.name)}. A listing is game.json and one cover image.`);
    else files.push(entry.name);
  }

  let game;
  if (!files.includes('game.json')) add('game.json', 'This file is missing.');
  else {
    const bytes = await readCapped(path.join(dir, 'game.json'), MAX_JSON);
    if (!bytes) add('game.json', 'This file is too large. The limit is 16 KB.');
    else {
      try {
        const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
        game = JSON.parse(text);
        const repeated = repeatedKey(text);
        if (repeated !== null) add('game.json', `The field ${JSON.stringify(repeated.slice(0, 40))} appears twice. Keep one.`);
      } catch {
        game = undefined;
        add('game.json', 'This is not valid JSON in UTF-8. Look for a missing comma or quote.');
      }
    }
  }
  if (game !== undefined) {
    for (const p of validateListing(game, { slug, siteUrl: config.url, trustedSameOrigin: config.trustedSameOrigin })) problems.push({ slug, ...p });
  }

  const covers = files.filter((f) => COVERS.includes(f));
  if (covers.length !== 1) add('cover', covers.length ? 'Keep one cover image and remove the others.' : 'Add a cover image named cover.jpg, cover.png or cover.webp.');
  else {
    listing.coverPath = path.join(dir, covers[0]);
    const bytes = await readCapped(listing.coverPath, LIMITS.cover.maxBytes);
    if (!bytes) add('cover', 'The cover is larger than 3 MB. Save it as a smaller file.');
    else {
      const image = inspectImage(bytes);
      if (!image) add('cover', 'The cover is not a JPEG, PNG or WebP image.');
      else if (image.format !== path.extname(covers[0]).slice(1)) add('cover', `The cover is a ${image.format} file. Name it cover.${image.format}.`);
      else if (image.animated) add('cover', 'The cover is animated. Use a still image.');
    }
  }
  return { problems, listing: problems.length ? undefined : { ...listing, ...game, slug } };
}

/** Reads every listing, or only `slugs`. Returns the valid ones and all problems. */
export async function readListings(root, { config, slugs } = {}) {
  config ??= await loadConfig(root);
  const games = path.join(root, 'games');
  const info = await lstat(games).catch(() => null);
  if (!info) return { listings: [], problems: [] };
  if (!info.isDirectory()) return { listings: [], problems: [{ slug: 'games', field: 'folder', message: 'games/ must be a real folder, not a file or a link.' }] };

  const names = slugs?.length ? slugs : (await readdir(games, { withFileTypes: true })).filter((entry) => !isFinderFile(entry)).map((entry) => entry.name).sort();
  const listings = [];
  const problems = [];
  for (const name of names) {
    const result = await readOne(root, name, config);
    problems.push(...result.problems);
    if (result.listing) listings.push(result.listing);
  }
  const urls = new Map();
  for (const { slug, url } of listings) {
    const key = url.replace(/\/$/, '');
    if (urls.has(key)) problems.push({ slug, field: 'url', message: `This address is already listed as ${urls.get(key)}.` });
    else urls.set(key, slug);
  }
  listings.sort((a, b) => b.added.localeCompare(a.added) || a.title.localeCompare(b.title, 'en') || a.slug.localeCompare(b.slug));
  return { listings, problems };
}

/** All listings, newest first. Throws one error that names every problem. */
export async function loadListings(root) {
  const { listings, problems } = await readListings(root);
  if (problems.length) {
    throw new Error(`The listings have problems:\n${problems.map((p) => `  ${JSON.stringify(p.slug)} ${p.field}: ${p.message}`).join('\n')}`);
  }
  return listings;
}
