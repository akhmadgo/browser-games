// Turns ratings on. Run once after `npx wrangler@4.177.0 login`:  node ratings/setup.mjs
// Creates the database, a random hash key and the Worker, then writes the Worker's address to config/site.json.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const wrangler = (args, input) => {
  const r = spawnSync('npx', ['--yes', 'wrangler@4.177.0', ...args], { cwd: here, input: input ?? '', encoding: 'utf8', env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' } });
  if (r.status) throw new Error(`wrangler ${args[0]} failed:\n${r.stdout}${r.stderr}`);
  return r.stdout + r.stderr;
};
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
if (!wrangler(['secret', 'list']).includes('HASH_KEY')) wrangler(['secret', 'put', 'HASH_KEY'], randomBytes(32).toString('hex'));
const siteFile = path.resolve(here, '../config/site.json');
const site = JSON.parse(await readFile(siteFile, 'utf8'));
site.ratingsUrl = address;
await writeFile(siteFile, `${JSON.stringify(site, null, 2)}\n`);
console.log(`Ratings run on ${address}. Commit config/site.json and ratings/wrangler.json to show them in the store.`);
