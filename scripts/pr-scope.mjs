// Says what a branch changes: node scripts/pr-scope.mjs --root <checkout> --base <commit> [--head <commit>]
// Writes notices for the reviewer to the job summary, and the changed games to GITHUB_OUTPUT.
import { execFileSync } from 'node:child_process';
import { appendFile, readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { scopeOf } from './lib/scope.mjs';
import { md, plain } from './lib/text.mjs';

const { values } = parseArgs({ options: { root: { type: 'string' }, base: { type: 'string' }, head: { type: 'string', default: 'HEAD' } } });
const git = (...args) => execFileSync('git', ['-C', values.root, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
const event = process.env.GITHUB_EVENT_PATH ? JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8')) : {};

const files = git('diff', '--name-only', '--no-renames', '--no-ext-diff', '-z', values.base, values.head).split('\0').filter(Boolean);
const authorAt = (commit) => (slug) => {
  try { return String(JSON.parse(git('show', `${commit}:games/${slug}/game.json`)).author.github); } catch { return null; }
};
const { slugs, notices } = scopeOf({ files, author: event.pull_request?.user.login, before: authorAt(values.base), after: authorAt(values.head) });

for (const n of notices) console.log(`  notice ${plain(n)}`);
console.log(`Changed games: ${slugs.join(', ') || 'none'}`);
if (process.env.GITHUB_STEP_SUMMARY && notices.length) {
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Look closely\n\n${notices.map((n) => `- ${md(n)}`).join('\n')}\n\n`);
}
if (notices.length && process.env.GITHUB_ACTIONS) console.log(`::warning title=Look closely::${notices.length} notices for the reviewer are in the job summary.`);
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `slugs=${slugs.join(' ')}\n`);
