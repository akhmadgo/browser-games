// Checks listings: node scripts/check.mjs [--online] [--root <dir>] [slug ...]
// --root reads the games/ of another checkout as data, with the rules and config of this one.
import { appendFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { coverProblems } from './lib/images.mjs';
import { loadConfig, readListings } from './lib/listings.mjs';
import { checkOnline } from './lib/online.mjs';
import { md, plain } from './lib/text.mjs';

const home = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values, positionals: slugs } = parseArgs({
  allowPositionals: true,
  options: { online: { type: 'boolean', default: false }, root: { type: 'string', default: home } },
});

const config = await loadConfig(home);
const { listings, problems } = await readListings(path.resolve(values.root), { config, slugs });
for (const game of listings) {
  for (const message of await coverProblems(await readFile(game.coverPath))) problems.push({ slug: game.slug, field: 'cover', message });
  // A paused game may be down, which can be why it is paused.
  if (values.online && game.status === 'live') problems.push(...await checkOnline(game, { storeUrl: config.url }));
}

const bad = new Set(problems.map((p) => p.slug));
const good = listings.filter((g) => !bad.has(g.slug));
const how = values.online ? 'files and live addresses' : 'files';
const count = (n) => `${n} ${n === 1 ? 'listing' : 'listings'}`;

console.log(`Checked ${how}: ${count(good.length)} passed, ${bad.size} with problems.`);
for (const game of good) console.log(`  ok    ${plain(game.slug)}`);
for (const p of problems) console.log(`  error ${plain(`${p.slug} / ${p.field}: ${p.message}`)}`);
if (problems.length) console.log('CONTRIBUTING.md explains every field.');

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [`### Listing check (${how})`, '', `${count(good.length)} passed, ${bad.size} with problems.`, ''];
  if (problems.length) lines.push('| Listing | Field | What to fix |', '| --- | --- | --- |', ...problems.map((p) => `| ${md(p.slug)} | ${md(p.field)} | ${md(p.message)} |`), '');
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `${lines.join('\n')}\n`);
}
process.exitCode = problems.length ? 1 : 0;
