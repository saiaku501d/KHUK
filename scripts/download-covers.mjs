// Brings the covers that still live on other sites (postimg.cc) into the catalog's own: each is downloaded into
// public/covers/ and the data gets its path, «/covers/<slug>-<hash>.<ext>», as the panel does for new covers. From
// there they go to R2 with the rest (npm run covers:upload). Safe to run again: a cover that is already local is skipped,
// one that failed keeps its address and is tried the next time.
//
//   npm run covers:download                         # every remote cover, writes src/data/channels.json
//   npm run covers:download -- --dry-run            # downloads, but leaves the data as it is
//   npm run covers:download -- --only liiol,berh    # some projects (by slug)
//   npm run covers:download -- --delay 2000         # pause between images, ms (default 1000)
//
// The data is checked like before the build and written only when the check passes. `updatedAt` is not touched: the
// picture is the same, only where it is kept changes. The NSFW mark is not touched either.
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { coversDir, localCoverPattern, saveCover } from './lib/covers.mjs';
import { readChannels, writeRefreshed } from './lib/channel-editor.mjs';
import { isMain } from './lib/is-main.mjs';
import { sleep } from './lib/link-sync.mjs';
import { validateChannels } from './validate-data.mjs';

const dataFile = fileURLToPath(new URL('../src/data/channels.json', import.meta.url));

/** Errors not worth trying again: the image is gone (HTTP 4xx), or the address gives no image, or too big a one. */
const final = error => /HTTP 4\d\d|не зображення|завелике|потрібна адреса/.test(error.message);

/**
 * Downloads one cover, trying again after a network failure or a server error (postimg.cc stumbles); returns its
 * local path. `save` is saveCover, replaced in the tests.
 */
export async function downloadWithRetries(url, name, { save, retries = 2, pause = 2000 }) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await save(url, { name });
    } catch (error) {
      if (attempt >= retries || final(error)) throw error;
      await sleep(pause * (attempt + 1));
    }
  }
}

/**
 * Downloads every remote cover of the given channels and returns the list with local paths and a report:
 * saved [{ slug, from, to }], failed [{ slug, url, error }]. `save` is the download (replaced in the tests).
 */
export async function downloadCovers(channels, { save, only = null, delay = 0, retries = 2, pause = 2000, log = () => {} }) {
  const report = { saved: [], failed: [], local: 0 };
  const next = [];
  let first = true;
  for (const channel of channels) {
    const remote = channel.cover && !localCoverPattern.test(channel.cover);
    if (!remote || (only && !only.has(channel.slug))) {
      if (channel.cover && !remote) report.local++;
      next.push(channel);
      continue;
    }
    if (!first && delay) await sleep(delay);
    first = false;
    try {
      const path = await downloadWithRetries(channel.cover, channel.slug, { save, retries, pause });
      report.saved.push({ slug: channel.slug, from: channel.cover, to: path });
      log(`✓ ${channel.slug}: ${path}`);
      next.push({ ...channel, cover: path });
    } catch (error) {
      report.failed.push({ slug: channel.slug, url: channel.cover, error: error.message });
      log(`✗ ${channel.slug}: ${error.message}`);
      next.push(channel);
    }
  }
  return { channels: next, report };
}

/** A browser's request: some image hosts answer a bare script with an error page. */
const browserFetch = (url, init = {}) => fetch(url, {
  ...init,
  headers: { 'User-Agent': 'Mozilla/5.0 (compatible; catalog-covers/1.0)', Accept: 'image/avif,image/webp,image/png,image/*;q=0.8' },
});

async function main() {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean', default: false },
      only: { type: 'string' },
      delay: { type: 'string', default: '1000' },
    },
  });
  const channels = await readChannels(dataFile);
  const only = values.only ? new Set(values.only.split(',').map(slug => slug.trim()).filter(Boolean)) : null;
  const unknown = only ? [...only].filter(slug => !channels.some(channel => channel.slug === slug)) : [];
  if (unknown.length) throw new Error(`Немає проєктів: ${unknown.join(', ')}`);

  const { channels: next, report } = await downloadCovers(channels, {
    save: (url, { name }) => saveCover(url, { name, fetcher: browserFetch, timeout: 30000 }),
    only, delay: Number(values.delay) || 0, log: line => console.log(line),
  });
  console.log(`\nЗавантажено: ${report.saved.length}. Не вдалося: ${report.failed.length}. Уже локальних: ${report.local}.`);
  if (report.failed.length) console.log(`Не завантажені лишилися зі старою адресою; можна запустити ще раз.`);
  console.log(`Файли — у ${coversDir}`);

  const before = new Set(validateChannels(channels));
  const problems = validateChannels(next).filter(line => !before.has(line));
  if (problems.length) {
    console.error(`Дані не записано — нові помилки перевірки:\n${problems.map(line => `  - ${line}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  if (values['dry-run']) console.log('Пробний запуск: src/data/channels.json не змінено.');
  else if (report.saved.length) {
    const kept = await writeRefreshed(dataFile, channels, next);
    console.log('Записано src/data/channels.json.');
    if (kept.length) console.log(`Тим часом змінено в панелі, тож лишилися як є (запустіть ще раз): ${kept.join(', ')}.`);
  }
  if (report.failed.length && !report.saved.length) process.exitCode = 1;
}

if (isMain(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
