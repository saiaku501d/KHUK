// One resource, whatever form its address is written in: tells whether a link is in the catalog already. Used by the
// visitors' form, the data validation, the panel and the scripts.

/** Danbooru with its mirrors (safebooru.donmai.us). */
export const isDanbooru = (url: unknown) => /(^|\.)donmai\.us$/i.test(URL.parse(String(url ?? '').trim())?.hostname ?? '');

/** The one tag a Danbooru search is for («https://danbooru.donmai.us/posts?tags=name» → «name»); null for any other page or search. */
export function danbooruTag(url: unknown): string | null {
  if (!isDanbooru(url)) return null;
  const page = URL.parse(String(url).trim())!;
  const tag = page.pathname.replace(/\/+$/, '') === '/posts' ? (page.searchParams.get('tags') ?? '').trim() : '';
  return /^[^\s:*~-][^\s:*]*$/.test(tag) ? tag : null;
}

/** An address as pages show it: no scheme, no «www.», no query; of Danbooru — the tag. */
export function shortAddress(url: string): string {
  const parsed = URL.parse(url);
  if (!parsed) return url;
  const tag = danbooruTag(url);
  const host = parsed.host.replace(/^www\./, '');
  // The rest is a long random id.
  if (host === 'docs.google.com') return `${host}/${parsed.pathname.split('/')[1]}`;
  return tag ? `${host} · ${tag}` : `${host}${parsed.pathname.replace(/\/$/, '')}`;
}

/**
 * No scheme, no «www.», lowercase host and path (Telegram and most social networks ignore the case of names), no
 * trailing slash, query or fragment. Of Danbooru the tag stays: it is all that tells one artist from another there.
 */
export function urlKey(url: unknown): string {
  const value = String(url ?? '').trim();
  const parsed = URL.parse(value);
  if (!parsed) return value.toLowerCase();
  const tag = danbooruTag(value);
  if (tag) return `danbooru.donmai.us/posts?tags=${tag.toLowerCase()}`;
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

/**
 * The plain address of a post of a public channel («https://t.me/<name>/<number>»); null for anything else. A post kept as
 * a link is a page of its own (terms of commissions, an initiative told in one post): the channel's numbers are not its.
 */
export function telegramPost(url: unknown): string | null {
  const target = telegramTarget(url);
  const id = target?.kind === 'public' && /^\/(?:s\/)?[^/]+\/(\d+)\/?$/.exec(URL.parse(String(url).trim())!.pathname)?.[1];
  return id ? `${target.page}/${id}` : null;
}

/** One address in whatever form it is written: a Telegram channel also by t.me/s/…; its post is an address of its own. */
export const addressKey = (url: unknown): string => (telegramPost(url) ?? telegramTarget(url)?.page)?.toLowerCase() ?? urlKey(url);
