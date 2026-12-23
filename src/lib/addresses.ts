// One resource, whatever form its address is written in: tells whether a link is in the catalog already. Used by the
// visitors' form, the data validation, the panel and the scripts.

/**
 * No scheme, no «www.», lowercase host and path (Telegram and most social networks ignore the case of names), no
 * trailing slash, query or fragment.
 */
export function urlKey(url: unknown): string {
  const value = String(url ?? '').trim();
  const parsed = URL.parse(value);
  if (!parsed) return value.toLowerCase();
  return `${parsed.hostname.toLowerCase().replace(/^www\./, '')}${parsed.pathname.replace(/\/+$/, '').toLowerCase()}`;
}

export type TelegramTarget = { kind: 'invite'; page: string; name?: undefined } | { kind: 'public'; name: string; page: string };

// Paths of t.me that are not a channel or a group.
const servicePaths = new Set(['c', 'addstickers', 'addemoji', 'addlist', 'share', 'proxy', 'socks', 'iv', 'login', 'setlanguage', 'boost']);

/**
 * The page to read for a Telegram link: «https://t.me/<name>» for a public channel or group (also from t.me/s/<name>
 * and links to a post), the link itself for an invite (t.me/+… and t.me/joinchat/…), null for anything else.
 */
export function telegramTarget(url: unknown): TelegramTarget | null {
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

/** One address in whatever form it is written: a Telegram channel also by t.me/s/… and by a link to its post. */
export const addressKey = (url: unknown): string => telegramTarget(url)?.page.toLowerCase() ?? urlKey(url);
