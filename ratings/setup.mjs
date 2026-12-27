// Turns ratings on:  node ratings/setup.mjs
// Installs the locked Cloudflare tool, asks you to sign in if needed, and creates the database, the Worker and a random
// hash key. The key goes straight to Cloudflare and is never shown or saved here. It is safe to run again.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const run = (command, args, { input, show } = {}) => {
  const r = spawnSync(command, args, { cwd: here, input, stdio: show ? 'inherit' : 'pipe', encoding: 'utf8', env: { ...process.env, ...(show ? {} : { CI: 'true' }), WRANGLER_SEND_METRICS: 'false' } });
  // status is null when the program was killed or never started, and that must not pass for success.
  if (r.error || r.status !== 0) throw new Error(`${command} ${args[0]} failed.\n${r.error?.message ?? ''}${r.stdout ?? ''}${r.stderr ?? ''}`);
  return `${r.stdout ?? ''}${r.stderr ?? ''}`;
};
const tool = path.join(here, 'node_modules/.bin/wrangler');
const wrangler = (args, input = '') => run(tool, args, { input });

run('npm', ['ci', '--ignore-scripts']);
if (/not authenticated/i.test(wrangler(['whoami']))) run(tool, ['login'], { show: true });
const conf = path.join(here, 'wrangler.json');
const settings = JSON.parse(await readFile(conf, 'utf8'));
const db = settings.d1_databases[0];
if (/^0{8}/.test(db.database_id)) {
  const out = wrangler(['d1', 'create', db.database_name]);
  db.database_id = out.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)?.[0];
  if (!db.database_id) throw new Error(`No database id in:\n${out}`);
  await writeFile(conf, `${JSON.stringify(settings, null, 2)}\n`);
  console.log('Database created.');
}
wrangler(['d1', 'migrations', 'apply', db.database_name, '--remote']);
const address = wrangler(['deploy']).match(/https:\/\/[a-z0-9.-]+\.workers\.dev/)?.[0];
if (!address) throw new Error('No Worker address in the deploy output.');
// A new key would let everyone vote again, so an existing one stays.
if (!wrangler(['secret', 'list']).includes('HASH_KEY')) wrangler(['secret', 'put', 'HASH_KEY'], randomBytes(32).toString('hex'));
const siteFile = path.resolve(here, '../config/site.json');
const site = JSON.parse(await readFile(siteFile, 'utf8'));
site.ratingsUrl = address;
await writeFile(siteFile, `${JSON.stringify(site, null, 2)}\n`);
console.log(`Ratings run on ${address}. Commit config/site.json and ratings/wrangler.json to show them in the store.`);
