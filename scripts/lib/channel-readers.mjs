// Channels whose public page (Telegram) or official API (YouTube) the panel can read: what a new link says of itself —
// the subscribers, the description, the day of the last post — goes into the record at once, the same way the sync
// scripts refresh it later. The network is given by the caller: `fetchPage` reads t.me, `fetchJson` — the YouTube API.
import { isOwn } from '../../src/lib/activity.ts';
import { telegramPost } from '../../src/lib/addresses.ts';
import { platformName } from '../../src/lib/platforms.ts';
import { applyLinkReading } from './link-sync.mjs';
import { readTelegram, telegramTarget } from './telegram.mjs';
import { readYoutube, youtubePage, youtubeTarget } from './youtube.mjs';

/** The channel an address leads to: its platform and plain address (`page`); null when it is of no channel to read. */
export function channelAt(url) {
  const telegram = telegramTarget(url);
  if (telegram) return { platform: 'telegram', page: telegram.page, handle: telegram.name, target: telegram };
  const youtube = youtubeTarget(url);
  if (youtube) return { platform: 'youtube', page: youtubePage(url), handle: youtube.by === 'id' ? undefined : youtube.value, target: youtube };
  return null;
}

export const readChannel = ({ platform, target }, { fetchPage, fetchJson }) =>
  (platform === 'telegram' ? readTelegram(target, fetchPage) : readYoutube(target, fetchJson));

/** The link a project is best filled in from: its Telegram, else its YouTube. */
export const mainChannelLink = links => ['telegram', 'youtube'].flatMap(platform => links.filter(link => channelAt(link.url)?.platform === platform))[0] ?? null;

const samePage = url => (telegramPost(url) ? undefined : channelAt(url)?.page.toLowerCase());

/**
 * Reads the channels of the links, each once; those that `except` already lead to are left out, and so are links to a post
 * (the numbers are the channel's). A channel that does not open is a reading with an `error`: the link is good without it.
 */
export async function readLinks(links, { except = [], ...network }) {
  const seen = new Set(except.map(link => samePage(link.url)));
  const fresh = links.filter(({ url }) => {
    const page = samePage(url);
    return page && !seen.has(page) && Boolean(seen.add(page));
  });
  return Promise.all(fresh.map(async ({ url }) => {
    try {
      return { url, page: await readChannel(channelAt(url), network) };
    } catch (error) {
      return { url, error: error.message };
    }
  }));
}

/** The record with what was read on its links; `read` — the platforms, `notes` — what did not work, in words. */
export function withReadings(record, readings, { today }) {
  const [read, notes] = [[], []];
  let channel = record;
  for (const { url, page, error } of readings) {
    const link = channel.links.find(item => item.url === url && !item.inactive && isOwn(item));
    if (!link) continue;
    if (error) notes.push(`${url} не прочитано: ${error}`);
    else if (!page.title) notes.push(`${url}: каналу за цією адресою не знайдено`);
    else {
      channel = applyLinkReading(channel, url, page, { today }).channel;
      read.push(platformName(link.platform));
      if (page.postsError) notes.push(`${url}: дату останнього допису не прочитано (${page.postsError})`);
    }
  }
  return { channel, read, notes };
}
