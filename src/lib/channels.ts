// A channel of the catalog (one row of the source sheet) and what pages show about it.
import { platformFromUrl, platformGroup, platformName, sortLinks } from './platforms.ts';
import { compareCategories } from './categories.ts';
import { classification, type Activity, type Kind, type Sources, type StoredOrigin, type Style } from './classification.ts';
import { readableQuery } from './catalog-filter.ts';
import { activityStateLabels, isOwn, isWorking, projectActivity, type LastPost } from './activity.ts';

/** Share of explicit content in the channel: all of it or a part (memes, aesthetics and the like besides). */
export type Explicitness = 'full' | 'partial';
/** Content behind a payment (a paid private channel, a subscription): a part of it or all. Donations and commissions are not it. */
export type Paywall = 'partial' | 'full';
/**
 * How explicit the channel's explicit content mostly is. It describes what prevails, not the boldest post: a channel
 * of light erotica stays «light» when one post in twenty is bolder. «none»: a censored YouTube channel, a SFW account.
 */
export type Level = 'none' | MaxLevel;
export type MaxLevel = 'light' | 'erotic' | 'nude' | 'explicit';
/** Whom the pictures are focused on, not everyone in them; several values when there are more. */
export type Depicted = 'women' | 'men' | 'femboys' | 'futa';
/**
 * What happens in the pictures, whoever they are focused on: a woman or a man alone, male/female, male/male, female/female. `solo` is
 * the old «alone» that did not say who: it goes as the moderator names them (namedSolo).
 */
export type Interaction = 'fsolo' | 'msolo' | 'mf' | 'mm' | 'ff' | 'solo';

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
  /** What the link is for the channel, when it is not the content itself (linkRoles). */
  role?: LinkRole;
  /**
   * The level of this resource when it differs from the project's: a censored YouTube beside an explicit Telegram
   * («none»), a SFW account beside a NSFW one. The project's own level is the most explicit of its resources.
   */
  level?: Level;
  /** Seen only after a request is approved (a private Telegram channel, a closed account). See privacyOf(). */
  private?: true;
  /** A YouTube channel whose videos are not gathered (an old one, kept as a tribute): sync:videos passes it by; its name and figures are still read. */
  skipVideos?: true;
  subscribers?: Subscribers;
  /** The project's activity is worked out from it (activity.ts). */
  lastPost?: LastPost;
  /** «Не працює»: since when and why. The address stays as history, but the page does not lead there. */
  inactive?: Inactive;
};

/**
 * Roles of a link, shown beside its name. No role means the content itself, the usual case. Taken from the link roles
 * of KKHUI where they fit (community, support); its store, official and hub roles say nothing here. `foreign` is the one
 * that is not the project's own (isOwn() of activity.ts): a page others keep about it. Everything said of a project — its
 * audience, activity, privacy, platforms, videos — comes from its own links only.
 */
export const linkRoles = {
  announcements: 'Анонси',
  community: 'Чат',
  support: 'Підтримка',
  sales: 'Продаж і замовлення',
  backup: 'Резерв',
  foreign: 'Неофіційний ресурс',
} as const;
export type LinkRole = keyof typeof linkRoles;
export const linkRoleDescriptions: Record<LinkRole, string> = {
  announcements: 'Новини й анонси вмісту, що виходить на іншому ресурсі',
  community: 'Чат, група чи сервер для спілкування',
  support: 'Підтримка автора: підписки, донати',
  sales: 'Мерч, замовлення робіт, продаж',
  backup: 'Запасний канал на випадок блокування',
  foreign: 'Сторінка про проєкт, яку ведуть не його автори: профіль перекладача на читанці, тег художника на Danbooru, стаття у вікі, сторінка в іншому каталозі',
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
  /** Other names it is known or searched by; absent when there are none. */
  aliases?: string[];
  /** The authors of the project (src/data/authors.json); empty when the project needs no separate author. */
  authorIds: string[];
  /** In the display order: see sortLinks in platforms.ts. */
  links: ChannelLink[];
  /** In the order of src/lib/classification.ts; a channel is listed in each of them. */
  categories: string[];
  /**
   * The other axes of classification.ts: only what the categories do not already mean (see classification() for the
   * full set). Lists in the order of their axes.
   */
  kinds: Kind[];
  origin: StoredOrigin | null;
  /** Only with others' work. */
  sources: Sources | null;
  ai: boolean;
  /** Both when the project has real and stylized content. */
  styles: Style[];
  selfDepicted: boolean;
  activities: Activity[];
  /** Terms, prices or whom to write to: only with the activity `commissions`, and only when known. */
  commissionsUrl?: string;
  explicitness: Explicitness | null;
  /** Absent when there is none, or nobody has noted it. */
  paywall?: Paywall;
  level: Level | null;
  /** The boldest content met at all, however rare; absent when nobody has noted it. See maxLevelOf(). */
  maxLevel?: MaxLevel;
  depicted: Depicted[];
  interactions: Interaction[];
  /** Names from the dictionary src/data/tags.json, in its order. */
  tags: string[];
  comment: string | null;
  /** The catalog's own description of the channel. */
  description: string | null;
  /** Descriptions from the channel's own resources, each a tab beside the catalog's own (DescriptionTabs). */
  sourceDescriptions: SourceDescription[];
  /** An image address. */
  cover: string | null;
  /** The picture is explicit. Belongs to this very cover: another one needs its own mark. Without a cover: the avatar is explicit but not collected yet. See coverView(). */
  coverNsfw: boolean;
  /** The moderator's own mark; what pages show is projectActivity() of activity.ts. */
  inactive?: Inactive;
  verified: boolean;
  /** Ids of corners (corners.ts) whose rule takes the project in vain: a YouTube channel about something else. */
  notInCorners?: string[];
  /** Run in Russian: kept in the data and marked, not shown on the site for now. */
  inRussian?: true;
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
  full: 'Проєкт повністю присвячений відвертому вмісту.',
  partial: 'Відверте — лише частина вмісту.',
};

export const paywallLabels: Record<Paywall, string> = {
  partial: 'Частина за плату',
  full: 'Лише за плату',
};
/** The badge on the card, beside the level: short enough for half of the cover. */
export const paywallBadges: Record<Paywall, string> = { partial: '₴ Частково', full: '₴ Платний' };

export const paywallDescriptions: Record<Paywall, string> = {
  partial: 'Частину вмісту видно вільно, решта — за плату: приватний канал, підписка, окремі дописи.',
  full: 'Сам вміст — лише за плату; вільно видно хіба що анонси чи уривки.',
};

export const levelLabels: Record<Level, string> = {
  none: 'Без відвертого',
  light: 'Легка еротика',
  erotic: 'Еротика',
  nude: 'Оголеність',
  explicit: 'Порно',
};

export const levelDescriptions: Record<Level, string> = {
  none: 'Відвертого не видно: цензурований YouTube, SFW-акаунт, перелік без зображень.',
  light: 'Щонайбільше еротичний одяг і пози.',
  erotic: 'Щонайбільше оголені груди.',
  nude: 'Видно геніталії, але без статевих дій: естетичний арт, оголена натура.',
  explicit: 'Статеві дії — акт, мастурбація, іграшки, зокрема наодинці — або геніталії як головне в кадрі.',
};

/** From the mildest to the most explicit: a resource is never more explicit than its project. */
export const levelOrder = Object.keys(levelLabels) as Level[];
/** What «the boldest» can be: when nothing explicit is met at all, the level itself says so. */
export const maxLevelOrder = levelOrder.filter((level): level is MaxLevel => level !== 'none');

/** The resources whose level differs from the project's, for the hint of the level badge: «YouTube — без відвертого». */
export function resourceLevelNote(channel: Pick<Channel, 'links'>) {
  const differing = channelLinks(channel).filter(link => link.level && isWorking(link));
  return differing.length
    ? `${differing.map(link => `${link.name} — ${levelLabels[link.level!].toLocaleLowerCase('uk-UA')}`).join(', ')}.`
    : '';
}

export const levelNote = 'Рівень показує, що переважає на найвідвертішому ресурсі проєкту, а не найвідвертіший окремий допис.';
export const maxLevelNote = 'Найвідвертіше, що трапляється в проєкті, хай навіть зрідка.';

/** The boldest content of a project: as noted, or «explicit» when that already prevails (nothing goes further). */
export const maxLevelOf = (channel: Pick<Channel, 'level' | 'maxLevel'>): MaxLevel | null =>
  channel.maxLevel ?? (channel.level === 'explicit' ? 'explicit' : null);

/** The boldest level when it goes beyond what prevails: the «+» of the card's badge and its hint. */
export function bolderLevel(channel: Pick<Channel, 'level' | 'maxLevel'>) {
  const max = maxLevelOf(channel);
  return max && channel.level && max !== channel.level ? max : null;
}

export const depictedLabels: Record<Depicted, string> = { women: 'Жінки', men: 'Чоловіки', femboys: 'Фембої', futa: 'Фута' };
export const depictedOrder = Object.keys(depictedLabels) as Depicted[];
export const interactionLabels: Record<Interaction, string> = { fsolo: 'Жіноче соло', msolo: 'Чоловіче соло', mf: 'Ч/Ж', mm: 'Ч/Ч', ff: 'Ж/Ж', solo: 'Соло' };
export const interactionOrder = Object.keys(interactionLabels) as Interaction[];
export const depictedDescriptions: Record<Depicted, string> = {
  women: 'Жінки чи жіночі персонажі.', men: 'Чоловіки чи чоловічі персонажі. Якщо партнер у кадрі лише для дії, досить «Ч/Ж».',
  femboys: 'Хлопці з підкреслено жіночною зовнішністю чи одягом. «Чоловіки» — окремо, лише якщо є й інші.', futa: 'Персонажі з жіночим тілом і чоловічими геніталіями.',
};
export const interactionDescriptions: Record<Interaction, string> = {
  fsolo: 'У кадрі лише одна жінка.', msolo: 'У кадрі лише один чоловік чи фембой.', mf: 'Чоловік і жінка, навіть якщо його майже не видно.', mm: 'Чоловік і чоловік.', ff: 'Жінка й жінка.',
  solo: 'Один персонаж у кадрі; чи це жінка, чи чоловік, ще не уточнено.',
};
/** The old «solo» named by whom the pictures are focused on, when they are all of one sex or a named one stands beside it. */
export function namedSolo(interactions: readonly Interaction[], depicted: readonly Depicted[]): Interaction[] {
  if (!interactions.includes('solo')) return [...interactions];
  const female = depicted.some(who => who === 'women' || who === 'futa');
  const male = depicted.some(who => who === 'men' || who === 'femboys');
  const known = interactions.includes('fsolo') || interactions.includes('msolo');
  const alone: Interaction[] = known ? [] : female === male ? ['solo'] : [female ? 'fsolo' : 'msolo'];
  return interactionOrder.filter(value => alone.includes(value) || (value !== 'solo' && interactions.includes(value)));
}

/** Whether the site shows the project: checked by the editors and not run in Russian. */
export const isPublished = (channel: Pick<Channel, 'verified' | 'inRussian'>) => channel.verified && !channel.inRussian;

export function publishedChannels(channels: readonly Channel[]) {
  return channels.filter(isPublished);
}

/**
 * The audience of one link as a number: the exact one, else the lower edge of the form's bucket plus one («до 3 000»
 * means more than 1 000, so it goes below an exact 2 521). No audience is 0.
 */
export function audienceValue(subscribers: Subscribers | null | undefined) {
  if (subscribers?.count) return subscribers.count;
  if (!subscribers?.below) return 0;
  return (subscriberBounds.filter(bound => bound < subscribers.below!).at(-1) ?? 0) + 1;
}

/** Followers there are gathered much more easily than anywhere else: they say little of a project's audience. */
const easyAudience = new Set(['tiktok']);

/**
 * The link whose audience the catalog shows (card, filter, sorting): the largest one, wherever it is — an artist may
 * have several times more followers outside Telegram (TikTok is left out, its number is on the project's page only). On a tie the first in the display order.
 */
export function primarySubscribers(channel: Pick<Channel, 'links'>) {
  let best: ChannelLink | undefined;
  for (const link of channel.links.filter(link => isWorking(link) && isOwn(link) && !easyAudience.has(link.platform))) if (audienceValue(link.subscribers) > audienceValue(best?.subscribers)) best = link;
  return best ? { link: best, ...best.subscribers! } : null;
}

/** A number for sorting channels: the audience of primarySubscribers. */
export function subscribersValue(channel: Pick<Channel, 'links'>) {
  return audienceValue(primarySubscribers(channel));
}

/** «1 підписник», «2 підписники», «5 підписників», «21 підписник». */
export function subscribersWord(count: number) {
  const ten = count % 10;
  const hundred = count % 100;
  if (ten === 1 && hundred !== 11) return 'підписник';
  if (ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14)) return 'підписники';
  return 'підписників';
}

/** «7 проєктів». */
export function projectsCount(count: number) {
  const [ten, hundred] = [count % 10, count % 100];
  return `${count} ${ten === 1 && hundred !== 11 ? 'проєкт' : ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? 'проєкти' : 'проєктів'}`;
}

/** «3 121 підписник» for an exact number, «до 3 000 підписників» for the form's bound. */
export function subscribersLabel(subscribers: Subscribers | null | undefined) {
  if (subscribers?.count) return `${subscribers.count.toLocaleString('uk-UA')} ${subscribersWord(subscribers.count)}`;
  if (subscribers?.below) return `до ${subscribers.below.toLocaleString('uk-UA')} підписників`;
  return null;
}

/**
 * The audience of a link as a number badge: the exact number («2 481»), the form's bound («<3 000»). `label` is what
 * a screen reader says, `title` adds the date of the count.
 */
export function subscribersBadge(subscribers: Subscribers | null | undefined) {
  const label = subscribersLabel(subscribers);
  if (!label) return null;
  const text = subscribers!.count ? subscribers!.count.toLocaleString('uk-UA') : `<${subscribers!.below!.toLocaleString('uk-UA')}`;
  const checked = subscribers!.count ? formatDate(subscribers!.checkedAt) : null;
  return { text, label, title: checked ? `${label}, перевірено ${checked}` : `${label} (за формою)` };
}

/** What pages say about a project gone silent («Затишшя з 13 серпня 2026», with the reason); null for the others. */
export function silenceLabel(channel: Pick<Channel, 'links' | 'inactive'>) {
  const { state, since, checkedAt, note } = projectActivity(channel);
  if (state !== 'quiet' && state !== 'inactive') return null;
  const name = activityStateLabels[state];
  return { state, name, text: `${name} з ${formatDate(since)}`, detail: note ?? (checkedAt ? `Останній допис; перевірено ${formatDate(checkedAt)}` : undefined) };
}

export type Privacy = 'partial' | 'full';
export const skipVideosLabel = 'Без збору відео';
export const skipVideosNote = 'npm run sync:videos пропускає відео цього каналу. Підписники й опис оновлюються, окреме відео можна додати за адресою в «Матеріалах».';
export const privateLinkLabel = 'Приватний';
export const privateLinkNote = 'Вміст видно лише після схвалення заявки: приватний канал чи закритий акаунт.';
export const privacyLabels: Record<Privacy, string> = { partial: 'Частково приватний', full: 'Приватний' };
/** The badge on the card: short enough for half of the cover. */
export const privacyBadges: Record<Privacy, string> = { partial: '🔒 Частково', full: '🔒 Приватний' };
export const privacyDescriptions: Record<Privacy, string> = {
  partial: 'Деякі ресурси з вмістом відкриваються лише після схвалення заявки, решта — вільно.',
  full: 'Увесь вміст видно лише після схвалення заявки: приватний канал чи закритий акаунт.',
};

/**
 * Whether the content is behind a request, by the marks of the links: all of the working ones with content or some.
 * Links with a role and link hubs hold no content, so they do not make a private project an open one.
 */
export function privacyOf(channel: Pick<Channel, 'links'>): Privacy | null {
  const content = channel.links.filter(link => isWorking(link) && !link.role && platformGroup(link.platform) !== 'hub');
  if (!content.some(link => link.private)) return null;
  return content.every(link => link.private) ? 'full' : 'partial';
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
  | { kind: 'nsfw' }
  | { kind: 'none'; letter: string };

/** Explicit covers are shown. `true` hides all of them at once behind the placeholder: the pages do not mention the pictures then. */
export const censorNsfwCovers: boolean = false;

/** What stands in the cover's place: the image, the NSFW placeholder (censored or not collected yet), or the first letter of the name. */
export function coverView(channel: Pick<Channel, 'cover' | 'coverNsfw' | 'name'>, censor = censorNsfwCovers): CoverView {
  if (channel.cover && !(censor && channel.coverNsfw)) return { kind: 'image', src: channel.cover };
  if (channel.coverNsfw) return { kind: 'nsfw' };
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

/** «04.09.2026» in Kyiv time: the compact date of the technical row. */
export function shortDate(iso: string | null | undefined) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('uk-UA', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Kyiv' }).format(date);
}

/**
 * The record's dates for the technical row: when it was added and, if it changed on a later day, when it was last
 * changed. Both are dates of the record in the catalog, not of the channel's own activity.
 */
export function recordStamp(channel: Pick<Channel, 'submittedAt' | 'updatedAt'>) {
  const added = channel.submittedAt ?? null;
  const later = (date: string) => !added || (Date.parse(date) > Date.parse(added) && shortDate(date) !== shortDate(added));
  const updated = channel.updatedAt && later(channel.updatedAt) ? channel.updatedAt : null;
  return added || updated ? { added, updated } : null;
}

/** The values of a channel in each facet of the catalog's filters (see catalog-filter.ts). */
/** The bounds of the form's question «Кількість підписників (менше за)»: the buckets of the «Підписників» filter. */
export const subscriberBounds = [200, 500, 1000, 3000, 5000, 10000, 25000];

/**
 * The filter's bucket of an audience: the form's bound as it is, an exact number in the smallest bound above it
 * («до 500» for 320), «25000+» above the largest bound.
 */
export function subscribersBucket(subscribers: Subscribers | null | undefined) {
  if (subscribers?.count) {
    const bound = subscriberBounds.find(value => value > subscribers.count!);
    return bound ? String(bound) : `${subscriberBounds.at(-1)}+`;
  }
  return subscribers?.below ? String(subscribers.below) : null;
}

export function channelFacets(channel: Channel) {
  const { state } = projectActivity(channel);
  const full = classification(channel);
  const subscribers = subscribersBucket(primarySubscribers(channel));
  return {
    category: channel.categories,
    kind: full.kinds,
    origin: full.origins,
    sources: full.sources ? [full.sources] : [],
    style: full.styles,
    activity: full.activities,
    trait: full.traits,
    platform: [...new Set(channel.links.filter(link => isWorking(link) && isOwn(link)).map(link => link.platform))],
    subscribers: subscribers ? [subscribers] : [],
    level: channel.level ? [channel.level] : [],
    maxlevel: [maxLevelOf(channel)].filter(level => level !== null),
    depicted: channel.depicted,
    interactions: channel.interactions,
    tag: full.tags,
    explicitness: channel.explicitness ? [channel.explicitness] : [],
    paywall: channel.paywall ? [channel.paywall] : [],
    privacy: [privacyOf(channel)].filter(value => value !== null),
    status: state === 'quiet' || state === 'inactive' ? [state] : [],
    // Known with the list of authors only: projectFacets (authors.ts).
    author: [] as string[],
  };
}

/** The channels added or changed last: by the date of the latest change, newest first. */
export function latestChannels(channels: readonly Channel[], count: number) {
  return [...channels]
    .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')) || a.name.localeCompare(b.name, 'uk'))
    .slice(0, count);
}

/** Categories with the number of their channels (a channel counts in each of its categories), in the order of categories.ts; the catalog filtered by each. */
export function categorySummary(channels: readonly Channel[]) {
  const counts = new Map<string, number>();
  for (const channel of channels) for (const category of channel.categories) counts.set(category, (counts.get(category) ?? 0) + 1);
  return [...counts.keys()]
    .sort(compareCategories(counts))
    .map(category => ({ category, count: counts.get(category)!, href: `/projects/?${readableQuery(new URLSearchParams({ category }))}` }));
}

/**
 * The top of a category: active channels first, then the largest audience, then the latest change. The categories
 * page shows as many of them as fit in a row.
 */
export function topChannels(channels: readonly Channel[]) {
  const silent = (channel: Channel) => Number(projectActivity(channel).state === 'inactive');
  return [...channels].sort((a, b) => silent(a) - silent(b)
    || subscribersValue(b) - subscribersValue(a)
    || String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? ''))
    || a.name.localeCompare(b.name, 'uk'));
}

