// Opens every live game and writes a report: node scripts/health.mjs [--out report.md]
// Exit code 0: all up. 1: at least one game has a problem. Other codes: the check itself failed.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadConfig, loadListings } from './lib/listings.mjs';
import { checkOnline } from './lib/online.mjs';
import { capped, md, plain } from './lib/text.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { values } = parseArgs({ options: { out: { type: 'string' } } });

try {
  const { url: storeUrl } = await loadConfig(root);
  const live = (await loadListings(root)).filter((g) => g.status === 'live');
  const check = async (games) => {
    const results = [];
    for (let i = 0; i < games.length; i += 5) {
      results.push(...await Promise.all(games.slice(i, i + 5).map(async (game) => ({ game, problems: await checkOnline(game, { storeUrl }) }))));
    }
    return results.filter((r) => r.problems.length);
  };
  let down = await check(live);
  if (down.length) {
    await wait(20_000);
    down = await check(down.map((r) => r.game));
  }

  console.log(`${live.length - down.length} of ${live.length} live games work.`);
  const lines = down.flatMap((r) => r.problems.map((p) => ({ slug: r.game.slug, text: `${r.game.title} (${r.game.slug}): ${p.message}` })));
  for (const l of lines) console.log(`  error ${plain(l.text)}`);
  if (values.out) {
    await writeFile(values.out, down.length ? capped([
      'These games failed the daily check twice.', '',
      'To take a game off the store, set `"status": "paused"` in its `game.json`. This issue is updated every day and closes when all games work again.', '',
      ...lines.map((l) => `- ${md(l.text)}`),
    ].join('\n')) : 'All live games work again.\n');
  }
  process.exitCode = down.length ? 1 : 0;
} catch (error) {
  console.error(plain(error?.message ?? error));
  process.exitCode = 2;
}
