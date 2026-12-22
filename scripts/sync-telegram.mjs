// Refreshes the Telegram links of the catalog from their public pages (t.me): the exact number of subscribers, the
// channel's description and the day of the last post, which tells silent projects (src/lib/activity.ts). Meant to be run again and again: npm run sync:telegram.
//
//   npm run sync:telegram                       # every Telegram link, writes src/data/channels.json
//   npm run sync:telegram -- --dry-run          # only the report
//   npm run sync:telegram -- --only liiol,berh  # some channels (by slug)
//   npm run sync:telegram -- --no-descriptions  # numbers only
//   npm run sync:telegram -- --delay 3000       # pause between pages, ms (default 1500)
//
// The data is checked like before the build and written only when the check passes. `updatedAt` is not touched: the
// numbers carry the day they were read (checkedAt), descriptions the day they were taken (observedOn).
// In the cloud environment Node's fetch needs NODE_USE_ENV_PROXY=1 and the host t.me allowed.
import { kyivNow } from './lib/channel-editor.mjs';
import { isMain } from './lib/is-main.mjs';
import { runSyncCli, sleep, syncLinks } from './lib/link-sync.mjs';
import { parseLastPost, parseTelegramPage, postsPage, telegramTarget } from './lib/telegram.mjs';

/** One page of t.me, with patience: Telegram answers 429 when asked too often. */
export async function fetchTelegramPage(page, { retries = 3, timeout = 20000 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetch(page, {
        // Telegram writes «subscribers»/«members» in the language asked for; the parser reads the English words.
        headers: { 'Accept-Language': 'en', 'User-Agent': 'Mozilla/5.0 (compatible; catalog-sync/1.0)' },
        signal: AbortSignal.timeout(timeout),
        redirect: 'follow',
      });
      if (response.status === 429 && attempt < retries) {
        await sleep((Number(response.headers.get('retry-after')) || 30) * 1000);
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.text();
    } catch (error) {
      if (attempt >= retries || error.message?.startsWith('HTTP ')) throw error;
      await sleep(2000 * (attempt + 1));
    }
  }
}

/**
 * Reads every Telegram link of the given channels and returns the refreshed list with a report. `fetchPage` is the
 * network (replaced in the tests); `only` limits it to some slugs.
 */
export function syncTelegram(channels, { fetchPage, ...options }) {
  return syncLinks(channels, {
    ...options, platform: 'telegram', target: telegramTarget,
    read: async target => {
      const page = parseTelegramPage(await fetchPage(target.page));
      const posts = postsPage(target);
      // Without the posts the rest of the page is still good; the date read before stays.
      try {
        const time = posts && parseLastPost(await fetchPage(posts));
        return { ...page, lastPost: time ? kyivNow(new Date(time)).slice(0, 10) : null };
      } catch (error) {
        return { ...page, lastPost: null, postsError: error.message };
      }
    },
  });
}

if (isMain(import.meta.url)) {
  runSyncCli({
    sync: (channels, options) => syncTelegram(channels, { ...options, fetchPage: page => fetchTelegramPage(page) }),
    delay: 1500, noCountNote: ' (людина, бот або назву вже не використовують)',
  }).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
