// A channel of the catalog (one row of the source sheet) and what pages show about it.
import { platformFromUrl, platformName, sortLinks } from './platforms.ts';

export type Explicitness = 'full' | 'partial';

export type Channel = {
  id: string;
  slug: string;
  name: string;
  url: string;
  links: string[];
  category: string | null;
  subcategory: string | null;
  /** The form asks for a bound: «fewer than N subscribers». */
  subscribersBelow: number | null;
  explicitness: Explicitness | null;
  format: string[];
  level: string | null;
  comment: string | null;
  /** An image address; null with coverNsfw = true means «show the NSFW placeholder». */
  cover: string | null;
  coverNsfw: boolean;
  verified: boolean;
  submittedAt: string | null;
  updatedAt: string | null;
};

export const explicitnessLabels: Record<Explicitness, string> = {
  full: 'Повністю відвертий',
  partial: 'Частково відвертий',
};

export const explicitnessDescriptions: Record<Explicitness, string> = {
  full: 'Канал повністю присвячений відвертому контенту.',
  partial: 'Відвертий контент — лише частина вмісту каналу.',
};

/** Only channels checked by the editors are published. */
export function publishedChannels(channels: readonly Channel[]) {
  return channels.filter(channel => channel.verified);
}

/** «до 3 000 підписників»: the form's bound, with a thin space between thousands. */
export function subscribersLabel(below: number | null | undefined) {
  if (!below) return null;
  return `до ${below.toLocaleString('uk-UA')} підписників`;
}

/** The platform of the main link: Telegram for most channels. */
export function mainPlatform(channel: Pick<Channel, 'url'>) {
  return platformFromUrl(channel.url);
}

/** All links of a channel with their platforms: the main one first, then the others in the registry order. */
export function channelLinks(channel: Pick<Channel, 'url' | 'links'>) {
  const main = { url: channel.url, platform: platformFromUrl(channel.url), main: true };
  const others = sortLinks(channel.links.map(url => ({ url, platform: platformFromUrl(url), main: false })));
  return [main, ...others].map(link => ({ ...link, label: platformName(link.platform) }));
}

export type CoverView =
  | { kind: 'image'; src: string }
  | { kind: 'nsfw'; src: string }
  | { kind: 'none'; letter: string };

export const nsfwPlaceholder = '/nsfw-placeholder.svg';

/** What stands in the cover's place: the image, the NSFW placeholder, or the first letter of the name. */
export function coverView(channel: Pick<Channel, 'cover' | 'coverNsfw' | 'name'>): CoverView {
  if (channel.cover) return { kind: 'image', src: channel.cover };
  if (channel.coverNsfw) return { kind: 'nsfw', src: nsfwPlaceholder };
  const letter = [...channel.name.normalize('NFKC')].find(ch => /\p{L}|\p{N}/u.test(ch)) ?? '•';
  return { kind: 'none', letter: letter.toLocaleUpperCase('uk') };
}

/** «14 грудня 2026» in Kyiv time. */
export function formatDate(iso: string | null | undefined) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Kyiv' })
    .format(date).replace(/\s*р\.$/, '');
}

/** The values of a channel in each facet of the catalog's filters (see catalog-filter.ts). */
export function channelFacets(channel: Channel) {
  return {
    category: channel.category ? [channel.category] : [],
    subcategory: channel.subcategory ? [channel.subcategory] : [],
    platform: [...new Set([channel.url, ...channel.links].map(platformFromUrl))],
    subscribers: channel.subscribersBelow ? [String(channel.subscribersBelow)] : [],
    explicitness: channel.explicitness ? [channel.explicitness] : [],
    format: channel.format,
    level: channel.level ? [channel.level] : [],
  };
}

/** The channels added or changed last: by the date of the latest form answer, newest first. */
export function latestChannels(channels: readonly Channel[], count: number) {
  return [...channels]
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')) || a.name.localeCompare(b.name, 'uk'))
    .slice(0, count);
}

/** Categories with the number of their channels, largest first; the address of the catalog filtered by each. */
export function categorySummary(channels: readonly Channel[]) {
  const counts = new Map<string, number>();
  for (const channel of channels) if (channel.category) counts.set(channel.category, (counts.get(channel.category) ?? 0) + 1);
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'uk'))
    .map(([category, count]) => ({ category, count, href: `/channels/?${new URLSearchParams({ category })}` }));
}
