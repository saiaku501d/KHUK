/**
 * Shared platform registry: display names, icons and the fixed order of links (taken from the KKHUI catalog).
 * The order of a channel's links follows the groups, then the registry order within a group: Telegram first, then
 * link hubs and sites, social networks, art platforms, support, communities (Discord: about a community rather than
 * the author), everything else.
 */
export type PlatformGroup = 'channel' | 'hub' | 'site' | 'social' | 'art' | 'support' | 'community' | 'other';

/**
 * icon: a file in public/platform-icons (Simple Icons, CC0); color: the brand colour, lightened where it is too dark
 * for the site's dark background. Platforms without an icon show their first letter in that colour. foreign: a page
 * there is an unofficial resource — `always` (nobody runs one of their own) or `usually` (filled in, may be changed).
 * `support` is also where the author sells: shops and pages of games.
 */
type Platform = { name: string; group: PlatformGroup; icon?: string; color?: string; hosts?: string[]; foreign?: 'always' | 'usually' };

const groupOrder: PlatformGroup[] = ['channel', 'hub', 'site', 'social', 'art', 'support', 'community', 'other'];

const platforms: Record<string, Platform> = {
  telegram: { name: 'Telegram', group: 'channel', icon: 'telegram', color: '#26a5e4', hosts: ['t.me', 'telegram.me'] },
  linktree: { name: 'LinkTree', group: 'hub', icon: 'linktree', color: '#43e55e', hosts: ['linktr.ee'] },
  carrd: { name: 'Carrd', group: 'hub', icon: 'carrd', color: '#8f9ee0', hosts: ['carrd.co'] },
  beacons: { name: 'Beacons', group: 'hub', color: '#b9a5ff', hosts: ['beacons.ai'] },
  allmylinks: { name: 'AllMyLinks', group: 'hub', color: '#5bb8ff', hosts: ['allmylinks.com'] },
  website: { name: 'Сайт', group: 'site' },
  twitter: { name: 'Twitter', group: 'social', icon: 'x', color: '#e7e9ea', hosts: ['x.com', 'twitter.com'] },
  bluesky: { name: 'Bluesky', group: 'social', icon: 'bluesky', color: '#3b9bff', hosts: ['bsky.app', 'bsky.social'] },
  instagram: { name: 'Instagram', group: 'social', icon: 'instagram', color: '#ff3d8a', hosts: ['instagram.com'] },
  youtube: { name: 'YouTube', group: 'social', icon: 'youtube', color: '#ff3b3b', hosts: ['youtube.com', 'youtu.be'] },
  tiktok: { name: 'TikTok', group: 'social', icon: 'tiktok', color: '#ff2d6f', hosts: ['tiktok.com'] },
  tumblr: { name: 'Tumblr', group: 'social', icon: 'tumblr', color: '#9fb6d6', hosts: ['tumblr.com'] },
  threads: { name: 'Threads', group: 'social', icon: 'threads', color: '#e7e9ea', hosts: ['threads.net', 'threads.com'] },
  facebook: { name: 'Facebook', group: 'social', icon: 'facebook', color: '#3b8bff', hosts: ['facebook.com', 'fb.com'] },
  twitch: { name: 'Twitch', group: 'social', icon: 'twitch', color: '#a970ff', hosts: ['twitch.tv'] },
  reddit: { name: 'Reddit', group: 'social', icon: 'reddit', color: '#ff4500', hosts: ['reddit.com'] },
  pixiv: { name: 'Pixiv', group: 'art', icon: 'pixiv', color: '#3aa9ff', hosts: ['pixiv.net'] },
  deviantart: { name: 'DeviantArt', group: 'art', icon: 'deviantart', color: '#05cc47', hosts: ['deviantart.com'] },
  artstation: { name: 'ArtStation', group: 'art', icon: 'artstation', color: '#13aff0', hosts: ['artstation.com'] },
  vgen: { name: 'VGen', group: 'art', color: '#5ed69a', hosts: ['vgen.co'] },
  cara: { name: 'Cara', group: 'art', color: '#e8e8e8', hosts: ['cara.app'] },
  artfight: { name: 'Art Fight', group: 'art', color: '#ff6b6b', hosts: ['artfight.net'] },
  furaffinity: { name: 'Fur Affinity', group: 'art', icon: 'furaffinity', color: '#faaf3a', hosts: ['furaffinity.net'] },
  mangadex: { name: 'MangaDex', group: 'art', color: '#ff6740', hosts: ['mangadex.org'] },
  honeymanga: { name: 'Honey Manga', group: 'art', color: '#ffb938', hosts: ['honey-manga.com.ua'] },
  mangashelter: { name: 'MangaShelter', group: 'art', color: '#7fb2ff', hosts: ['mangashelter.com'], foreign: 'usually' },
  nnhentai: { name: 'NN Hentai', group: 'art', color: '#ff6b8f', hosts: ['nb-hentai.com'], foreign: 'usually' },
  newgrounds: { name: 'Newgrounds', group: 'art', icon: 'newgrounds', color: '#fda238', hosts: ['newgrounds.com'] },
  cults: { name: 'Cults3D', group: 'art', color: '#23d2a0', hosts: ['cults3d.com'] },
  patreon: { name: 'Patreon', group: 'support', icon: 'patreon', color: '#ff424d', hosts: ['patreon.com'] },
  boosty: { name: 'Boosty', group: 'support', icon: 'boosty', color: '#f15f2c', hosts: ['boosty.to'] },
  onlyfans: { name: 'OnlyFans', group: 'support', icon: 'onlyfans', color: '#00aff0', hosts: ['onlyfans.com'] },
  fansly: { name: 'Fansly', group: 'support', color: '#4aa8ff', hosts: ['fansly.com'] },
  subscribestar: { name: 'SubscribeStar', group: 'support', color: '#f5b301', hosts: ['subscribestar.adult', 'subscribestar.com'] },
  fanbox: { name: 'Fanbox', group: 'support', color: '#fdc52c', hosts: ['fanbox.cc'] },
  fantia: { name: 'Fantia', group: 'support', color: '#ea4c89', hosts: ['fantia.jp'] },
  kofi: { name: 'Ko-fi', group: 'support', icon: 'kofi', color: '#ff6433', hosts: ['ko-fi.com'] },
  buymeacoffee: { name: 'Buy Me a Coffee', group: 'support', icon: 'buymeacoffee', color: '#ffdd00', hosts: ['buymeacoffee.com'] },
  donatello: { name: 'Donatello', group: 'support', color: '#ffa94d', hosts: ['donatello.to'] },
  kickstarter: { name: 'Kickstarter', group: 'support', icon: 'kickstarter', color: '#05ce78', hosts: ['kickstarter.com'] },
  ych: { name: 'YCH.commishes', group: 'support', color: '#ff7a59', hosts: ['ych.commishes.com'] },
  gumroad: { name: 'Gumroad', group: 'support', icon: 'gumroad', color: '#ff90e8', hosts: ['gumroad.com'] },
  booth: { name: 'BOOTH', group: 'support', color: '#fc6d6d', hosts: ['booth.pm'] },
  itch: { name: 'itch.io', group: 'support', icon: 'itchdotio', color: '#fa5c5c', hosts: ['itch.io'] },
  steam: { name: 'Steam', group: 'support', icon: 'steam', color: '#c7d5e0', hosts: ['store.steampowered.com', 'steamcommunity.com'] },
  discord: { name: 'Discord', group: 'community', icon: 'discord', color: '#7984f5', hosts: ['discord.gg', 'discord.com'] },
  github: { name: 'GitHub', group: 'other', icon: 'github', color: '#e6edf3', hosts: ['github.com'] },
  redbubble: { name: 'Redbubble', group: 'other', icon: 'redbubble', color: '#ff4b4b', hosts: ['redbubble.com'] },
  wikipedia: { name: 'Вікіпедія', group: 'other', icon: 'wikipedia', color: '#c8ccd1', hosts: ['wikipedia.org'], foreign: 'always' },
  fandom: { name: 'Fandom', group: 'other', icon: 'fandom', color: '#fa005a', hosts: ['fandom.com'], foreign: 'usually' },
  danbooru: { name: 'Danbooru', group: 'other', color: '#4fa3ff', hosts: ['donmai.us'], foreign: 'always' },
  other: { name: 'Інший ресурс', group: 'other' },
};

const aliases: Record<string, string> = { tg: 'telegram', bsky: 'bluesky', yt: 'youtube', x: 'twitter', site: 'website' };

export function platformKey(platform: string | null | undefined) {
  const key = String(platform ?? '').trim().toLowerCase();
  return aliases[key] ?? key;
}

export function platformName(platform: string | null | undefined) {
  const key = platformKey(platform);
  return Object.hasOwn(platforms, key) ? platforms[key].name : String(platform ?? '').trim();
}

export function platformIcon(platform: string | null | undefined) {
  const key = platformKey(platform);
  return (Object.hasOwn(platforms, key) && platforms[key].icon) || 'link';
}

/** Whether the platform has its own icon; without one it is shown by its first letter. */
export function platformHasIcon(platform: string | null | undefined) {
  const key = platformKey(platform);
  return Object.hasOwn(platforms, key) && Boolean(platforms[key].icon);
}

const neutralColor = '#aab6c8';

/** Brand colour of a platform; the site, «other» and unknown platforms get a neutral one. */
export function platformColor(platform: string | null | undefined) {
  const key = platformKey(platform);
  return (Object.hasOwn(platforms, key) && platforms[key].color) || neutralColor;
}

/** Every platform of the registry in display order, for choosing one (the local editing panel). */
export function platformList() {
  return Object.entries(platforms).map(([key, platform]) => ({ key, name: platform.name, hosts: platform.hosts ?? [], ...linkDefaults(key) }));
}

/** The group of a platform (channel, hub, site, social, art, support, community, other). */
export function platformGroup(platform: string | null | undefined): PlatformGroup {
  const key = platformKey(platform);
  return Object.hasOwn(platforms, key) ? platforms[key].group : 'other';
}

/**
 * What a new link of the platform gets by itself, until the moderator says otherwise: the role of an unofficial resource;
 * «Без відвертого» for a link hub, which holds only links.
 */
export function linkDefaults(platform: string | null | undefined): { role?: 'foreign'; level?: 'none' } {
  const key = platformKey(platform);
  const known = Object.hasOwn(platforms, key) ? platforms[key] : undefined;
  return { ...(known?.foreign ? { role: 'foreign' as const } : {}), ...(known?.group === 'hub' ? { level: 'none' as const } : {}) };
}

/** Whether links of the platform always have the role `foreign`. */
export function isForeignPlatform(platform: string | null | undefined) {
  const key = platformKey(platform);
  return Object.hasOwn(platforms, key) && platforms[key].foreign === 'always';
}

/** Whether the registry knows the platform (the data may name only these). */
export function isKnownPlatform(platform: string | null | undefined) {
  return Object.hasOwn(platforms, platformKey(platform));
}

/** Platform of a URL by its host, e.g. «t.me» → «telegram»; an unknown host is «website». */
export function platformFromUrl(url: string) {
  const host = URL.parse(url)?.hostname.toLowerCase().replace(/^www\./, '');
  if (!host) return 'other';
  return Object.entries(platforms).find(([, platform]) =>
    platform.hosts?.some(item => host === item || host.endsWith(`.${item}`)))?.[0] ?? 'website';
}

function rank(platform: string) {
  const key = platformKey(platform);
  const known = Object.hasOwn(platforms, key) ? platforms[key] : undefined;
  const keys = Object.keys(platforms);
  return [groupOrder.indexOf(known?.group ?? 'other'), known ? keys.indexOf(key) : keys.length];
}

/** Stable display order of links by their platforms; the input array is not changed. */
export function sortLinks<T extends { platform: string; url: string }>(links: readonly T[]): T[] {
  return links
    .map((link, index) => ({ link, index, rank: rank(link.platform) }))
    .sort((a, b) => a.rank[0] - b.rank[0] || a.rank[1] - b.rank[1] || a.index - b.index)
    .map(({ link }) => link);
}
