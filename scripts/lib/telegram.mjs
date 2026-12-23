// Reading public Telegram pages (t.me/<name>): the number of subscribers and the channel's description. Used by
// scripts/sync-telegram.mjs; no network here, so the parsing is tested on saved pages.
import { kyivNow } from './channel-editor.mjs';

export { telegramTarget } from '../../src/lib/addresses.ts';

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** The text of a piece of HTML: line breaks kept, tags dropped, entities decoded. */
export function htmlText(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
      if (code[0] === '#') {
        const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
        return Number.isFinite(point) ? String.fromCodePoint(point) : whole;
      }
      return entities[code.toLowerCase()] ?? whole;
    })
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

const block = (html, name) => new RegExp(`<div class="${name}[^"]*"[^>]*>([\\s\\S]*?)</div>`).exec(html)?.[1];

/**
 * What a t.me page says: the title, the number of subscribers (channels) or members (groups), the description and
 * the address of the picture (the channel's avatar on Telegram's CDN). `count` is null when the page shows none: a
 * person or a bot, or a name nobody has; `image` is null without a picture.
 */
export function parseTelegramPage(html) {
  const title = block(html, 'tgme_page_title');
  const extra = htmlText(block(html, 'tgme_page_extra') ?? '');
  const counted = /([\d][\d\s,.]*)\s+(subscriber|member)s?\b/i.exec(extra.replace(/\u00a0/g, ' '));
  const description = block(html, 'tgme_page_description');
  const text = description ? htmlText(description) : '';
  // Only a real picture: without an avatar, or when Telegram hides it, the page has an SVG with the initials (data:).
  const image = /<img class="tgme_page_photo_image"[^>]*\ssrc="(https:\/\/[^"]+)"/.exec(html)?.[1] ?? null;
  return {
    title: title ? htmlText(title) : null,
    kind: counted ? (counted[2].toLowerCase() === 'member' ? 'group' : 'channel') : null,
    count: counted ? Number(counted[1].replace(/[\s,.]/g, '')) : null,
    // A name nobody has shows Telegram's own invitation instead of a description.
    description: text && !/^If you have Telegram, you can contact @/i.test(text) ? text : null,
    image: image ? htmlText(image) : null,
  };
}

/** The page with the latest posts of a public channel (t.me/s/…); null for invites, which show none. */
export const postsPage = target => (target.kind === 'public' ? `https://t.me/s/${target.name}` : null);

/**
 * The time of the newest post on a t.me/s/ page (ISO), service messages («photo updated» and the like) aside. Null
 * when there are none: Telegram sends groups and channels marked as pornographic to their ordinary page instead.
 */
export function parseLastPost(html) {
  const times = String(html ?? '').split(/(?=<div class="tgme_widget_message[ "])/).slice(1)
    .filter(post => !/^<div class="[^"]*\bservice_message\b/.test(post))
    .flatMap(post => /class="tgme_widget_message_date"[^>]*><time datetime="([^"]+)"/.exec(post)?.[1] ?? [])
    .filter(time => !Number.isNaN(Date.parse(time)));
  return times.toSorted((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;
}

/**
 * What a Telegram link says: its page and the day of the last post. Without the posts the rest of the page is still
 * good (`postsError`). `fetchPage` is the network.
 */
export async function readTelegram(target, fetchPage) {
  const page = parseTelegramPage(await fetchPage(target.page));
  const posts = postsPage(target);
  try {
    const time = posts && parseLastPost(await fetchPage(posts));
    return { ...page, lastPost: time ? kyivNow(new Date(time)).slice(0, 10) : null };
  } catch (error) {
    return { ...page, lastPost: null, postsError: error.message };
  }
}

// The record side is shared with the other platforms (scripts/lib/link-sync.mjs).
export { applyLinkReading as applyTelegram } from './link-sync.mjs';
