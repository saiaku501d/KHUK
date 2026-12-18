// Reading public Telegram pages (t.me/<name>): the number of subscribers and the channel's description. Used by
// scripts/sync-telegram.mjs; no network here, so the parsing is tested on saved pages.
import { detectLanguage } from '../../src/lib/descriptions.ts';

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
 * What a t.me page says: the title, the number of subscribers (channels) or members (groups), the description.
 * `count` is null when the page shows none: a person or a bot, or a name nobody has.
 */
export function parseTelegramPage(html) {
  const title = block(html, 'tgme_page_title');
  const extra = htmlText(block(html, 'tgme_page_extra') ?? '');
  const counted = /([\d][\d\s,.]*)\s+(subscriber|member)s?\b/i.exec(extra.replace(/\u00a0/g, ' '));
  const description = block(html, 'tgme_page_description');
  const text = description ? htmlText(description) : '';
  return {
    title: title ? htmlText(title) : null,
    kind: counted ? (counted[2].toLowerCase() === 'member' ? 'group' : 'channel') : null,
    count: counted ? Number(counted[1].replace(/[\s,.]/g, '')) : null,
    // A name nobody has shows Telegram's own invitation instead of a description.
    description: text && !/^If you have Telegram, you can contact @/i.test(text) ? text : null,
  };
}

/**
 * Applies what was read to a channel: the exact number on the link (with the day it was read; the form's bound
 * stays), and the description of that link among sourceDescriptions — replaced only when its text changed, so the
 * day it was taken stays true. `updatedAt` is not touched: these are the link's own figures with their own dates.
 */
export function applyTelegram(channel, url, page, { today, descriptions = true }) {
  const changes = [];
  let touched = false;
  const links = channel.links.map(link => {
    if (link.url !== url || page.count === null) return link;
    const before = link.subscribers?.count;
    if (before !== page.count) changes.push({ field: 'subscribers', before: before ?? null, after: page.count });
    touched = true;
    return { ...link, subscribers: { ...link.subscribers, count: page.count, checkedAt: today } };
  });
  let sources = channel.sourceDescriptions ?? [];
  if (descriptions && page.description) {
    const current = sources.find(source => source.url === url);
    if (current?.text !== page.description) {
      const next = { url, language: detectLanguage(page.description) || 'other', observedOn: today, text: page.description };
      sources = current ? sources.map(source => (source === current ? next : source)) : [...sources, next];
      changes.push({ field: 'description', before: current?.text ?? null, after: page.description });
    }
  }
  // Nothing read for this link: the record stays the very same object.
  if (!touched && sources === (channel.sourceDescriptions ?? [])) return { channel, changes };
  return { channel: { ...channel, links, sourceDescriptions: sources }, changes };
}
