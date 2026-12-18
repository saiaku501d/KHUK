// Refreshes the Telegram links of the catalog from their public pages (t.me): the exact number of subscribers and the
// channel's description. Meant to be run again and again: npm run sync:telegram.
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
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { kyivNow, readChannels, writeChannels } from './lib/channel-editor.mjs';
import { isMain } from './lib/is-main.mjs';
import { applyTelegram, parseTelegramPage, telegramTarget } from './lib/telegram.mjs';
import { validateChannels } from './validate-data.mjs';

const dataFile = fileURLToPath(new URL('../src/data/channels.json', import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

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
export async function syncTelegram(channels, { fetchPage, today, descriptions = true, only = null, delay = 0, log = () => {} }) {
  const report = { read: 0, changed: [], unchanged: 0, noCount: [], failed: [], skipped: [] };
  const result = [];
  let first = true;
  for (const channel of channels) {
    let next = channel;
    if (!only || only.has(channel.slug)) {
      for (const link of channel.links.filter(item => item.platform === 'telegram')) {
        const target = telegramTarget(link.url);
        if (!target) { report.skipped.push({ channel: channel.name, url: link.url }); continue; }
        if (!first && delay) await sleep(delay);
        first = false;
        let html;
        try {
          html = await fetchPage(target.page);
        } catch (error) {
          report.failed.push({ channel: channel.name, url: link.url, reason: error.message });
          log(`✕ ${channel.name} · ${link.url}: ${error.message}`);
          continue;
        }
        report.read++;
        const page = parseTelegramPage(html);
        if (page.count === null) {
          report.noCount.push({ channel: channel.name, url: link.url, title: page.title });
          log(`? ${channel.name} · ${link.url}: на сторінці немає кількості підписників`);
        }
        const applied = applyTelegram(next, link.url, page, { today, descriptions });
        next = applied.channel;
        if (applied.changes.length) {
          report.changed.push({ channel: channel.name, slug: channel.slug, url: link.url, changes: applied.changes });
          log(`✓ ${channel.name} · ${link.url}: ${applied.changes.map(change => change.field === 'subscribers'
            ? `${change.before ?? '—'} → ${change.after}` : 'новий опис').join(', ')}`);
        } else if (page.count !== null) report.unchanged++;
      }
    }
    result.push(next);
  }
  return { channels: result, report };
}

async function main() {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean', default: false },
      'no-descriptions': { type: 'boolean', default: false },
      only: { type: 'string' },
      delay: { type: 'string', default: '1500' },
    },
  });
  const channels = await readChannels(dataFile);
  const only = values.only ? new Set(values.only.split(',').map(slug => slug.trim()).filter(Boolean)) : null;
  const unknown = only ? [...only].filter(slug => !channels.some(channel => channel.slug === slug)) : [];
  if (unknown.length) throw new Error(`Немає каналів: ${unknown.join(', ')}`);
  const today = kyivNow().slice(0, 10);
  const { channels: next, report } = await syncTelegram(channels, {
    fetchPage: page => fetchTelegramPage(page), today, only, descriptions: !values['no-descriptions'],
    delay: Number(values.delay) || 0, log: line => console.log(line),
  });

  console.log(`\nПрочитано сторінок: ${report.read}. Змінилося: ${report.changed.length}, без змін: ${report.unchanged}.`);
  if (report.noCount.length) console.log(`Без кількості підписників (людина, бот або назву вже не використовують): ${report.noCount.length}.`);
  if (report.skipped.length) console.log(`Пропущено посилань, які не ведуть на канал чи групу: ${report.skipped.length}.`);
  if (report.failed.length) console.log(`Не вдалося прочитати: ${report.failed.length}.`);

  const before = new Set(validateChannels(channels));
  const problems = validateChannels(next).filter(line => !before.has(line));
  if (problems.length) {
    console.error(`Дані не записано — нові помилки перевірки:\n${problems.map(line => `  - ${line}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  if (values['dry-run']) console.log('Пробний запуск: файл не змінено.');
  else if (JSON.stringify(next) !== JSON.stringify(channels)) {
    await writeChannels(dataFile, next);
    console.log('Записано src/data/channels.json.');
  }
  // Nothing read at all is a broken network, not a quiet day: a periodic run should notice it.
  if (report.read === 0 && report.failed.length) process.exitCode = 1;
}

if (isMain(import.meta.url)) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
