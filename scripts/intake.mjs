// Handles a "Submit a game" issue. Reads the event file that GitHub Actions writes, never the command line.
//   node scripts/intake.mjs prepare --dir <folder>
//     Needs sharp and the network. Leaves its result in the folder. Bad submissions still exit with 0.
//   node scripts/intake.mjs finish --dir <folder> --comment <file> [--write --pr-body <file>]
//     Needs only Node. With --write it creates games/<slug>/, or exits with 1 when something needs a change.
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { finish, prepare } from './lib/intake.mjs';
import { loadConfig } from './lib/listings.mjs';
import { renderComment, renderPullRequest } from './lib/submission.mjs';
import { plain } from './lib/text.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values: args, positionals: [command] } = parseArgs({
  allowPositionals: true,
  options: { dir: { type: 'string' }, comment: { type: 'string' }, write: { type: 'boolean', default: false }, 'pr-body': { type: 'string' } },
});
const { issue } = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'));
const input = { root, issue, config: await loadConfig(root), today: new Date().toISOString().slice(0, 10) };

let problems;
if (command === 'prepare') problems = await prepare({ ...input, out: args.dir });
else if (command === 'finish') {
  const result = await finish({ ...input, from: args.dir, write: args.write });
  ({ problems } = result);
  if (args.comment) await writeFile(args.comment, renderComment(result));
  if (args.write && problems.length) process.exitCode = 1;
  else if (args.write) {
    if (args['pr-body']) await writeFile(args['pr-body'], renderPullRequest({ ...result, number: Number(issue.number) }));
    if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `slug=${result.slug}\n`);
    console.log(`Wrote games/${result.slug}.`);
  }
} else throw new Error('Use prepare or finish.');

for (const p of problems) console.log(`  ${plain(`${p.field}: ${p.message}`)}`);
console.log(problems.length ? 'The submission needs changes.' : 'The submission passed.');
