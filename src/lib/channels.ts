// A channel of the catalog (one row of the source sheet) and what pages show about it.
import { platformFromUrl, platformName, sortLinks } from './platforms.ts';

/** Share of explicit content in the channel: all of it or a part (memes, aesthetics and the like besides). */
export type Explicitness = 'full' | 'partial';
/**
 * How explicit the channel's explicit content mostly is. It describes what prevails, not the boldest post: a channel
 * of light erotica stays «light» when one post in twenty is bolder.
 */
export type Level = 'light' | 'erotic' | 'explicit';
/** Who is depicted; several values when the channel shows more than one. */
export type Depicted = 'women' | 'men' | 'futa';
/** Interactions shown: solo, male/female, male/male, female/female. */
export type Interaction = 'solo' | 'mf' | 'mm' | 'ff';

export type Subscribers = {
  /** The form's bound: «fewer than N». */
  below?: number;
  /** An exact number read from the resource. */
  count?: number;
  /** When the number was read (ISO date). */
  checkedAt?: string;
};

export type ChannelLink = {
  platform: string;
  url: string;
  /** Tells apart two links of one platform (e.g. two Telegram channels of an author). */
  label?: string;
  subscribers?: Subscribers;
};

export type Inactive = {
  /** Since when: the last activity when known, otherwise the date the record was changed. */
  since: string;
  note?: string;
};

/** The language of a text taken from a resource; Russian ones are kept in the data but never shown. */
export type DescriptionLanguage = 'uk' | 'en' | 'ru' | 'other';

/** A description copied from one of the channel's own links (its Telegram bio, a Patreon «About» and the like). */
export type SourceDescription = {
  /** The address of one of the channel's links: its platform and the «Джерело» link come from it. */
  url: string;
  language: DescriptionLanguage;
  /** When the text was taken (YYYY-MM-DD). */
  observedOn: string;
  text: string;
};

export type Channel = {
  id: string;
  slug: string;
  name: string;
  /** In the display order: see sortLinks in platforms.ts. */
  links: ChannelLink[];
  category: string | null;
  subcategory: string | null;
  explicitness: Explicitness | null;
  level: Level | null;
  depicted: Depicted[];
  interactions: Interaction[];
  /** Names from the dictionary src/data/tags.json, in its order. */
  tags: string[];
  format: string[];
  comment: string | null;
  /** The catalog's own description of the channel. */
  description: string | null;
  /** Descriptions from the channel's own resources, each a tab beside the catalog's own (DescriptionTabs). */
  sourceDescriptions: SourceDescription[];
  /** An image address; null with coverNsfw = true means «show the NSFW placeholder». */
  cover: string | null;
  coverNsfw: boolean;
  inactive?: Inactive;
  verified: boolean;
  /** When the channel was added to the catalog. */
  submittedAt: string | null;
  /** When the record last changed. */
  updatedAt: string | null;
};

export const explicitnessLabels: Record<Explicitness, string> = {
  full: 'Увесь вміст',
  partial: 'Частина вмісту',
};

export const explicitnessDescriptions: Record<Explicitness, string> = {
  full: 'Канал повністю присвячений відвертому контенту.',
  partial: 'Відвертий контент — лише частина вмісту каналу.',
};

export const levelLabels: Record<Level, string> = {
  light: 'Легка еротика',
  erotic: 'Еротика',
  explicit: 'Відверто',
};

export const levelDescriptions: Record<Level, string> = {
  light: 'Еротичний одяг і пози, але не більше.',
  erotic: 'Щонайбільше оголені груди.',
  explicit: 'Геніталії, статеві акти та подібне.',
};

export const levelNote = 'Рівень показує, що переважає на каналі, а не найвідвертіший окремий допис.';

export const depictedLabels: Record<Depicted, string> = { women: 'Жінки', men: 'Чоловіки', futa: 'Фута' };
export const interactionLabels: Record<Interaction, string> = { solo: 'Соло', mf: 'Ч/Ж', mm: 'Ч/Ч', ff: 'Ж/Ж' };

/** Only channels checked by the editors are published. */
export function publishedChannels(channels: readonly Channel[]) {
  return channels.filter(channel => channel.verified);
}

/** The link whose audience the catalog shows: the first one with a number (Telegram for most channels). */
export function primarySubscribers(channel: Pick<Channel, 'links'>) {
  const link = channel.links.find(item => item.subscribers?.count || item.subscribers?.below);
  return link ? { link, ...link.subscribers! } : null;
}

/** A number for sorting and filtering: the exact one, else the form's bound. */
export function subscribersValue(channel: Pick<Channel, 'links'>) {
  const primary = primarySubscribers(channel);
  return primary?.count ?? primary?.below ?? 0;
}

/** «3 120 підписників» for an exact number, «до 3 000 підписників» for the form's bound. */
export function subscribersLabel(subscribers: Subscribers | null | undefined) {
  if (subscribers?.count) return `${subscribers.count.toLocaleString('uk-UA')} підписників`;
  if (subscribers?.below) return `до ${subscribers.below.toLocaleString('uk-UA')} підписників`;
  return null;
}

/** Links of a channel in the display order, with their names. */
export function channelLinks(channel: Pick<Channel, 'links'>) {
  return sortLinks(channel.links).map(link => ({ ...link, name: link.label ?? platformName(link.platform) }));
}

/** A link of the given address with its platform; the order of a channel's links is kept by sortLinks. */
export function linkFromUrl(url: string): ChannelLink {
  return { platform: platformFromUrl(url), url };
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

/**
 * The record's stamp for the technical row: «Запис оновлено» when it changed after being added, else «Додано до
 * каталогу». Both are dates of the record in the catalog, not of the channel's own activity.
 */
export function recordStamp(channel: Pick<Channel, 'submittedAt' | 'updatedAt'>) {
  const added = channel.submittedAt;
  const updated = channel.updatedAt;
  if (updated && added && updated.slice(0, 10) > added.slice(0, 10)) return { kind: 'updated' as const, date: updated, label: 'Запис оновлено' };
  if (added ?? updated) return { kind: 'added' as const, date: (added ?? updated)!, label: 'Додано до каталогу' };
  return null;
}

/** The values of a channel in each facet of the catalog's filters (see catalog-filter.ts). */
export function channelFacets(channel: Channel) {
  const subscribers = primarySubscribers(channel)?.below;
  return {
    category: channel.category ? [channel.category] : [],
    subcategory: channel.subcategory ? [channel.subcategory] : [],
    platform: [...new Set(channel.links.map(link => link.platform))],
    subscribers: subscribers ? [String(subscribers)] : [],
    level: channel.level ? [channel.level] : [],
    depicted: channel.depicted,
    interactions: channel.interactions,
    tag: channel.tags,
    explicitness: channel.explicitness ? [channel.explicitness] : [],
    format: channel.format,
    status: channel.inactive ? ['inactive'] : [],
  };
}

/** The channels added or changed last: by the date of the latest change, newest first. */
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
