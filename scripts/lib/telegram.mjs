// Reading public Telegram pages (t.me/<name>): the number of subscribers and the channel's description. Used by
// scripts/sync-telegram.mjs; no network here, so the parsing is tested on saved pages.
// Paths of t.me that are not a channel or a group.
const servicePaths = new Set(['c', 'addstickers', 'addemoji', 'addlist', 'share', 'proxy', 'socks', 'iv', 'login', 'setlanguage', 'boost']);

/**
 * The page to read for a Telegram link: «https://t.me/<name>» for a public channel or group (also from t.me/s/<name>
 * and links to a post), the link itself for an invite (t.me/+… and t.me/joinchat/…), null for anything else.
 */
export function telegramTarget(url) {
  const page = URL.parse(String(url ?? '').trim());
  if (!page || !/^(www\.)?(t\.me|telegram\.me)$/i.test(page.hostname)) return null;
  const parts = page.pathname.split('/').filter(Boolean);
  if (parts[0] === 's') parts.shift();
  const [first = '', second = ''] = parts;
  if (first.startsWith('+')) return { kind: 'invite', page: `https://t.me/${first}` };
  if (first === 'joinchat' && second) return { kind: 'invite', page: `https://t.me/joinchat/${second}` };
  const name = first.replace(/^@/, '');
  if (servicePaths.has(name.toLowerCase()) || !/^[A-Za-z0-9_]{4,32}$/.test(name)) return null;
  return { kind: 'public', name, page: `https://t.me/${name}` };
}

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

// The record side is shared with the other platforms (scripts/lib/link-sync.mjs).
export { applyLinkReading as applyTelegram } from './link-sync.mjs';
