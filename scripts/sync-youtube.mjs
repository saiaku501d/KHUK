// Refreshes the YouTube links of the catalog through the YouTube Data API v3: the number of subscribers and the
// channel's description. Meant to be run again and again: npm run sync:youtube.
//
//   npm run sync:youtube                        # every YouTube link, writes src/data/channels.json
//   npm run sync:youtube -- --dry-run           # only the report
//   npm run sync:youtube -- --only boberma-games
//   npm run sync:youtube -- --no-descriptions   # numbers only
//
// Needs an API key of a Google Cloud project with the YouTube Data API v3 turned on, in the environment variable
// YOUTUBE_API_KEY or in .env (never in the repository). In the cloud environment the key is a network secret of
// www.googleapis.com that the proxy puts into the X-Goog-Api-Key header: any value of YOUTUBE_API_KEY will do there,
// and Node's fetch needs NODE_USE_ENV_PROXY=1. `updatedAt` is not touched, as with sync:telegram.
import { isMain } from './lib/is-main.mjs';
import { runSyncCli, syncLinks } from './lib/link-sync.mjs';
import { readYoutube, youtubeTarget } from './lib/youtube.mjs';

/** One answer of the API; its own error message (a wrong key, the quota) becomes the reason in the report. */
export async function fetchYoutube(url, { key = process.env.YOUTUBE_API_KEY, timeout = 20000 } = {}) {
  const response = await fetch(url, { headers: { 'X-Goog-Api-Key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(timeout) });
  const json = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`HTTP ${response.status}${json?.error?.message ? `: ${json.error.message}` : ''}`);
  return json;
}

/**
 * Reads every YouTube link of the given channels and returns the refreshed list with a report. `fetchJson` is the
 * network (replaced in the tests).
 */
export function syncYoutube(channels, { fetchJson, ...options }) {
  return syncLinks(channels, {
    ...options, platform: 'youtube', target: youtubeTarget, read: target => readYoutube(target, fetchJson),
  });
}

if (isMain(import.meta.url)) {
  // The same .env the panel reads; a value set in the terminal wins.
  try { process.loadEnvFile(new URL('../.env', import.meta.url)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!process.env.YOUTUBE_API_KEY) {
    console.error('Немає ключа: задайте YOUTUBE_API_KEY (ключ проєкту Google Cloud з увімкненим YouTube Data API v3).');
    process.exitCode = 1;
  } else {
    runSyncCli({
      task: 'youtube',
      sync: (channels, options) => syncYoutube(channels, { ...options, fetchJson: url => fetchYoutube(url) }),
      noCountNote: ' (кількість прихована або канал не знайдено)',
    }).catch(error => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
