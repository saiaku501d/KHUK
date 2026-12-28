// The bucket of covers is a mirror of the data: what the site shows is there, the rest is not. So a cover is taken away by
// changing the project in the panel, never by hand in the bucket. No network and no command line here: scripts/upload-covers.mjs.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverView, publishedChannels } from '../../src/lib/channels.ts';
import { coversDir, imageTypeOf, localCoverPattern } from './covers.mjs';

/** What the last upload left in the bucket, for the panel: { at, keys }. Local, not in git. */
export const storedCoversFile = fileURLToPath(new URL('../../data/r2-covers.json', import.meta.url));
export const readStoredCovers = (file = storedCoversFile) => readFile(file, 'utf8').then(text => new Set(JSON.parse(text).keys), error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});

/**
 * An object that says whose bucket it is. KKHUI's bucket has covers/ too: with its name in .env by mistake, everything there
 * would look superfluous. A bucket with something in it but without this mark is not touched.
 */
export const bucketMark = 'khtyvyi-kataloh.txt';

/** The object of a project's cover, «covers/…»; null when the site shows no picture of ours (not published, censored, on another site). */
export function coverKey(channel) {
  const view = publishedChannels([channel]).length ? coverView(channel) : null;
  return view?.kind === 'image' && localCoverPattern.test(view.src) ? view.src.slice(1) : null;
}
export const coverKeys = channels => new Set(channels.map(coverKey).filter(Boolean));

/**
 * What to do with the bucket. `stored` — what is in it (key → MD5), `files` — what is on this computer (the same), `live` — the
 * data the published site is built from, or null when it is not known. What the site still shows stays until the new data
 * is published; with `now` it goes at once, and the site shows the letter in its place meanwhile.
 */
export function planCovers({ channels, live, stored, files, now = false }) {
  const wanted = coverKeys(channels);
  const shown = live ? coverKeys(live) : null;
  const extra = [...stored.keys()].filter(key => key.startsWith('covers/') && !wanted.has(key)).sort();
  const removable = key => now || (shown !== null && !shown.has(key));
  return {
    wanted,
    upload: [...wanted].filter(key => files.has(key) && stored.get(key) !== files.get(key)).sort(),
    missing: [...wanted].filter(key => !files.has(key) && !stored.has(key)).sort(),
    remove: extra.filter(removable),
    later: extra.filter(key => !removable(key)),
  };
}

const contentTypes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

/** Brings the bucket to the data; returns the plan. Pictures go in first and only then the superfluous go out. */
export async function syncCovers({ channels, live, client, dir = coversDir, now = false, dryRun = false, log = () => {} }) {
  const stored = await client.list();
  if (stored.size && !stored.has(bucketMark))
    throw new Error('У цьому бакеті вже є файли, і це не бакет каталогу (немає його мітки). Нічого не змінено: перевірте R2_BUCKET у .env — потрібен окремий порожній бакет.');
  const files = new Map();
  for (const key of coverKeys(channels)) {
    const bytes = await readFile(join(dir, key.slice('covers/'.length))).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)));
    if (bytes) files.set(key, createHash('md5').update(bytes).digest('hex'));
  }
  const plan = planCovers({ channels, live, stored, files, now });
  // A broken or empty file of data must not empty the bucket.
  if (!plan.wanted.size) throw new Error('У даних немає жодної обкладинки: схоже на помилку, тож у сховищі нічого не змінено.');
  if (dryRun) return plan;
  if (!stored.size) await client.put(bucketMark, Buffer.from('Обкладинки Хтивого каталогу: npm run covers:upload\n'), 'text/plain; charset=utf-8');
  for (const key of plan.upload) {
    const bytes = await readFile(join(dir, key.slice('covers/'.length)));
    const type = imageTypeOf(bytes);
    if (!type) throw new Error(`${key}: це не зображення JPEG, PNG, WebP чи GIF.`);
    await client.put(key, bytes, contentTypes[type]);
    log(`+ ${key}`);
  }
  for (const key of plan.remove) {
    await client.remove(key);
    log(`− ${key}`);
  }
  return plan;
}
