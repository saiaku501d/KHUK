// Brings the R2 bucket the published site shows covers from to the data (scripts/lib/cover-storage.mjs): puts the new
// covers of the published projects there and takes away those neither the data here nor the published site (main) uses.
//
//   npm run covers:upload                 # run before merging into main: the new covers must be there first
//   npm run covers:upload -- --dry-run    # only says what would be done
//   npm run covers:upload -- --now        # what the data here no longer uses goes at once (a complaint), not after main
//
// The keys come from .env (README, «Обкладинки в Cloudflare R2»). The files stay in public/covers/: the only other copy.
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { localCoverPattern } from '../src/lib/covers.ts';
import { publishedChannels } from '../src/lib/channels.ts';
import { readChannels } from './lib/channel-editor.mjs';
import { coverKey, storedCoversFile, syncCovers } from './lib/cover-storage.mjs';
import { execute } from './lib/control-git.mjs';
import { isMain } from './lib/is-main.mjs';
import { r2Client, r2Settings } from './lib/r2.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));

/** The data of main on GitHub: the site is built from it. Null when it cannot be had fresh — then nothing it may use is removed. */
async function liveChannels() {
  const { code } = await execute('git', ['fetch', '--quiet', 'origin', 'main'], { cwd: root });
  if (code) return null;
  const shown = await execute('git', ['show', 'FETCH_HEAD:src/data/channels.json'], { cwd: root });
  return shown.code ? null : JSON.parse(shown.stdout);
}

async function main() {
  const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean', default: false }, now: { type: 'boolean', default: false } } });
  const dryRun = values['dry-run'];
  try { process.loadEnvFile(fileURLToPath(new URL('../.env', import.meta.url))); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const settings = r2Settings();
  if (settings.missing.length) throw new Error(`У .env бракує: ${settings.missing.join(', ')}. Звідки їх узяти — README, «Обкладинки в Cloudflare R2».`);
  const channels = await readChannels(fileURLToPath(new URL('../src/data/channels.json', import.meta.url)));
  const live = values.now ? null : await liveChannels();
  const plan = await syncCovers({ channels, live, client: r2Client(settings), now: values.now, dryRun, log: line => console.log(line) });

  if (dryRun) for (const [sign, keys] of [['+', plan.upload], ['−', plan.remove]]) for (const key of keys) console.log(`${sign} ${key}`);
  console.log(`\n${dryRun ? 'Пробний запуск, нічого не змінено. Буде викладено' : 'Викладено'}: ${plan.upload.length}, прибрано зі сховища: ${plan.remove.length}. Обкладинок на сайті: ${plan.wanted.size}, з них відвертих: ${channels.filter(channel => channel.coverNsfw && coverKey(channel)).length}.`);
  if (plan.later.length) console.log(live || values.now
    ? `Ще показує опублікований сайт, тож поки лишилися: ${plan.later.length}. Запустіть ще раз після злиття в main або з --now, щоб прибрати одразу.`
    : `Не вдалося дізнатися, що показує опублікований сайт, тож зайве поки не прибрано: ${plan.later.length}.`);
  const remote = publishedChannels(channels).filter(channel => channel.cover && !localCoverPattern.test(channel.cover));
  if (remote.length) console.log(`Обкладинок ще на чужих сайтах: ${remote.length} (${remote.map(channel => channel.name).join(', ')}). Перенести: npm run covers:download.`);
  if (!dryRun) await writeFile(storedCoversFile, `${JSON.stringify({ at: new Date().toISOString(), keys: [...plan.wanted].filter(key => !plan.missing.includes(key)).sort() })}\n`);
  if (plan.missing.length) {
    console.error(`Немає файлів ні тут, ні в сховищі: ${plan.missing.length}\n${plan.missing.map(key => `  public/${key}`).join('\n')}`);
    process.exitCode = 1;
  }
}

if (isMain(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
