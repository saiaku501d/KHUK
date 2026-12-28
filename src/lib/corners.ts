// Corners: pages of a theme (/corners/<id>/). A corner is gathered by a rule, so a new project of its theme is there by
// itself; a project the rule gets wrong is added or left out by hand. What a corner shows besides the list of its
// projects is told here too, and a block with nothing to show is not shown.
import { isOwn, isWorking } from './activity.ts';
import type { Author } from './authors.ts';
import { facetNames, type FacetName, type Selection } from './catalog-filter.ts';
import { publishedChannels, topChannels, type Channel, type Depicted, type Interaction } from './channels.ts';
import { classification, type Activity } from './classification.ts';
import { shortText } from './descriptions.ts';
import { byOrder, guestMaterials, hasYoutube, isVideo, materialsOf, type Material, type ShownMaterial } from './materials.ts';

/** Any of these takes a project in. */
type CornerRule = {
  categories?: string[];
  tags?: string[];
  activities?: Activity[];
  depicted?: Depicted[];
  interactions?: Interaction[];
  /** With a YouTube channel that works. */
  youtube?: boolean;
  /** Of an author who makes games and is in the KKHUI catalog. */
  gameDevelopers?: boolean;
};

/** A project to tell of above the rest, by its id. It is told in the words of its own description; `text` — while it has none. */
export type CornerLink = { project: string; title: string; label: string; action: string; text?: string };

export type Corner = {
  id: string;
  name: string;
  lead: string;
  rule: CornerRule;
  /** Ids of projects the rule does not know about; those it takes in vain are marked in the panel (`notInCorners`). */
  add?: string[];
  /** The main filters of its list, in this order: those that matter for this theme. Any other that tells its projects apart comes by itself under «Ще фільтри». */
  facets: FacetName[];
  links?: CornerLink[];
  /** One filter of its list worth a line of its own at the top: the question it answers and the button with their number. */
  pick?: { facet: FacetName; value: string; text: string; action: string };
};

/**
 * In the order they are shown everywhere: what is done for the community (libraries, wikis, other catalogs) first, then what authors make, themes, and collections
 * of others' work last.
 */
export const corners: Corner[] = [
  {
    id: 'initiatives',
    name: 'Ініціативи',
    lead: 'Читанки, вікі, каталоги та інші справи для спільноти.',
    rule: { categories: ['Ініціативи'] },
    facets: ['kind', 'activity', 'origin', 'tag', 'level', 'platform', 'status'],
  },
  {
    id: 'art',
    name: 'Арт',
    lead: 'Художники та художниці.',
    rule: { categories: ['Арт'] },
    facets: ['activity', 'kind', 'tag', 'depicted', 'level', 'platform', 'paywall', 'status'],
    pick: { facet: 'activity', value: 'commissions', text: 'Потрібен малюнок на замовлення?', action: 'Хто бере замовлення' },
  },
  {
    id: 'animation',
    name: 'Анімації та 3D',
    lead: 'Автори власних анімацій, 3D-моделей і рендерів.',
    rule: { categories: ['Анімації', '3D моделі та анімації'] },
    facets: ['category', 'kind', 'activity', 'tag', 'level', 'platform', 'status'],
  },
  {
    id: 'translations',
    name: 'Переклади',
    lead: 'Хтиве українською: перекладачі манґи, коміксів, ігор і відео.',
    rule: { categories: ['Переклад'], activities: ['translations'] },
    facets: ['kind', 'category', 'tag', 'interactions', 'level', 'platform', 'status'],
  },
  {
    id: 'games',
    name: 'Ігровий куток',
    lead: 'Хтиві ігри, огляди, новини, переклади й вікі.',
    rule: { tags: ['Ігри', 'Ґача-ігри', 'HoYoverse', 'Blue Archive'], gameDevelopers: true },
    facets: ['category', 'activity', 'kind', 'tag', 'platform', 'status'],
    links: [
      {
        title: 'Хтива ігротека', label: 'Сусідній каталог', action: 'До ігротеки', project: 'ch-3725e245',
        text: 'Каталог хтивих українських ігор та їхніх розробників.',
      },
      {
        title: 'Вікі «Ігри Kosmic91»', label: 'Вікі', action: 'Відкрити вікі', project: 'ch-1bde80ee',
      },
    ],
  },
  {
    id: 'video',
    name: 'Відео',
    lead: 'Проєкти з каналом на YouTube і вибрані відео.',
    rule: { youtube: true },
    facets: ['category', 'kind', 'activity', 'tag', 'level', 'status'],
  },
  {
    id: 'gay',
    name: 'Ґеї та фембої',
    lead: 'Чоловіки з чоловіками й фембої: арт, переклади й добірки.',
    rule: { interactions: ['mm'], depicted: ['femboys'] },
    facets: ['depicted', 'category', 'kind', 'origin', 'style', 'level', 'status'],
  },
  {
    id: 'furry',
    name: 'Фурі',
    lead: 'Художники, аніматори й добірки, де фурі — помітна частина вмісту.',
    rule: { tags: ['Фурі'] },
    facets: ['category', 'kind', 'activity', 'tag', 'platform', 'level', 'status'],
  },
  {
    id: 'cosplay',
    name: 'Косплей',
    lead: 'Косплеєри, їхні фото й відео, добірки та все для образів.',
    rule: { categories: ['Косплей'], tags: ['Косплей'] },
    facets: ['origin', 'category', 'kind', 'activity', 'platform', 'paywall', 'level', 'status'],
  },
  {
    id: 'lesbian',
    name: 'Лезбійство',
    lead: 'Проєкти, де є жінки з жінками.',
    rule: { interactions: ['ff'] },
    facets: ['category', 'kind', 'origin', 'style', 'level', 'status'],
  },
  {
    id: 'kinbaku',
    name: 'Кінбаку й шибарі',
    lead: 'Японське мистецтво звʼязування мотузками: спільноти, практика й фото.',
    rule: { tags: ['Кінбаку/шибарі'] },
    facets: ['category', 'activity', 'level', 'depicted', 'paywall', 'status'],
  },
  {
    id: 'education',
    name: 'Просвіта',
    lead: 'Сексуальна освіта українською: здоровʼя, стосунки, практики.',
    rule: { categories: ['Просвіта'] },
    facets: ['kind', 'activity', 'platform', 'status'],
  },
  {
    id: 'collections',
    name: 'Добірки',
    lead: 'Канали, що збирають чужі роботи: арт, фото й відео за темою чи настроєм.',
    rule: { categories: ['Добірки'] },
    facets: ['style', 'kind', 'tag', 'depicted', 'interactions', 'level', 'status'],
  },
];

export const cornersPath = '/corners/';
export const cornerPath = (corner: Pick<Corner, 'id'>) => `${cornersPath}${corner.id}/`;

/** A list of two or three is seen at a glance: filters come with the fourth project. */
export const filtersFrom = 4;

type Developers = readonly Pick<Author, 'id' | 'kkhuiDeveloper'>[];
/** Whether the corner takes the project in, by its rule or by hand; what is marked on the project itself aside. */
export function fitsCorner(corner: Corner, channel: Channel, authors: Developers = []): boolean {
  const { categories = [], tags = [], activities = [], depicted = [], interactions = [], youtube = false, gameDevelopers = false } = corner.rule;
  const full = classification(channel);
  return Boolean(corner.add?.includes(channel.id))
    || channel.categories.some(category => categories.includes(category))
    || full.tags.some(tag => tags.includes(tag))
    || full.activities.some(activity => activities.includes(activity))
    || channel.depicted.some(who => depicted.includes(who))
    || channel.interactions.some(interaction => interactions.includes(interaction))
    || (youtube && hasYoutube(channel))
    || (gameDevelopers && authors.some(author => author.kkhuiDeveloper && channel.authorIds.includes(author.id)));
}

/** The published projects of a corner. */
export const cornerProjects = (corner: Corner, channels: readonly Channel[], authors: Developers = []): Channel[] =>
  publishedChannels([...channels]).filter(channel => !channel.notInCorners?.includes(corner.id) && fitsCorner(corner, channel, authors));

/** The facets of the corner's list; none while it is short. */
export const cornerFacets = (corner: Corner, projects: readonly Channel[]): FacetName[] => (projects.length < filtersFrom ? [] : corner.facets);

const collections = 'Добірки';
/** A channel that collects others' work. */
export const isCollection = (channel: Pick<Channel, 'categories'>) => channel.categories.includes(collections);
/**
 * What the corner's list leaves out until the visitor asks for it: channels that collect others' work. They get into a corner
 * gathered by a theme (a tag, who is depicted, the activity) along with those who make it, and there are more of them. A corner of
 * categories alone has only what was put there on purpose, so nothing is left out.
 */
export function cornerExclusions(corner: Pick<Corner, 'rule'>, projects: readonly Channel[]): Selection['exclude'] {
  const byTheme = Object.keys(corner.rule).some(axis => axis !== 'categories');
  // A short list has no filters to bring them back with.
  const some = projects.length >= filtersFrom && projects.some(isCollection) && !projects.every(isCollection);
  return byTheme && !corner.rule.categories?.includes(collections) && some ? { category: [collections] } : {};
}
/** The projects for the preview of a corner: the same, and those it tells of above the rest stay. */
export const cornerFirst = (corner: Pick<Corner, 'rule' | 'links'>, projects: readonly Channel[]) =>
  (cornerExclusions(corner, projects).category
    ? projects.filter(channel => !isCollection(channel) || corner.links?.some(link => link.project === channel.id)) : [...projects]);

/** Cards in the row of a preview (CardRow.astro). */
export const previewSize = 7;
/**
 * Which corner a project of several is first of all in: the first of these that has it. From what says the most of a project
 * to what says the least: a rare craft or theme before a common one, one's own work before others' (translations, collections).
 * Not the order the corners are shown in.
 */
export const mainOrder: readonly string[] = [
  'kinbaku', 'animation', 'education', 'initiatives', 'cosplay', 'furry', 'games', 'gay', 'lesbian', 'art', 'translations', 'video', 'collections',
];
/**
 * The previews of all the corners at once, by the corner's id: every project is in one of them at most. Each takes the projects it is
 * the main corner of; a row that is not full is filled up with those of its projects no preview shows.
 */
export function cornerPreviews(blocks: readonly { corner: Corner; projects: readonly Channel[] }[], size = previewSize): Map<string, Channel[]> {
  const pools = blocks.map(({ corner, projects }) => ({ id: corner.id, pool: topChannels(cornerFirst(corner, projects)) }))
    .sort((a, b) => mainOrder.indexOf(a.id) - mainOrder.indexOf(b.id));
  const main = new Map<string, string>();
  for (const { id, pool } of pools) for (const channel of pool) if (!main.has(channel.id)) main.set(channel.id, id);
  const previews = new Map(pools.map(({ id, pool }) => [id, pool.filter(channel => main.get(channel.id) === id).slice(0, size)]));
  const shown = new Set([...previews.values()].flat());
  for (const { id, pool } of pools) {
    const row = previews.get(id)!;
    const more = pool.filter(channel => !shown.has(channel)).slice(0, size - row.length);
    for (const channel of more) shown.add(channel);
    row.push(...more);
  }
  return previews;
}

/** The filters of the catalog that mean the theme of a corner, `<facet>=<value>`: choosing one, a visitor is told of the corner. */
export function cornerFilters({ rule }: Pick<Corner, 'rule'>): string[] {
  const values: Partial<Record<FacetName, string[]>> = {
    category: rule.categories, tag: rule.tags, activity: rule.activities, depicted: rule.depicted, interactions: rule.interactions, platform: rule.youtube ? ['youtube'] : [],
  };
  return Object.entries(values).flatMap(([facet, list]) => (list ?? []).map(value => `${facet}=${value}`));
}

/** Whether a material chosen for corners is of this one: by its themes; the corner of YouTube takes every video. */
export const takesMaterial = (corner: Corner, material: Pick<Material, 'show' | 'tags' | 'url'>) => material.show === 'corners'
  && (corner.rule.youtube ? isVideo(material) : Boolean(material.tags?.some(tag => corner.rule.tags?.includes(tag))));

/** The materials of a corner, whatever corner their projects are in, and those of authors out of the catalog: the chosen ones first, then the newest. */
export const cornerMaterials = (corner: Corner, channels: readonly Channel[], materials: readonly Material[]): ShownMaterial[] =>
  [...materialsOf(channels, materials), ...guestMaterials(materials)].filter(material => takesMaterial(corner, material)).sort(byOrder);

/** The projects a corner tells of above the rest: each with a living link of its own, in the words of its description. */
export const cornerLinks = (corner: Pick<Corner, 'links'>, projects: readonly Channel[]) => (corner.links ?? []).flatMap(link => {
  const channel = projects.find(item => item.id === link.project);
  const url = channel?.links.find(item => isWorking(item) && isOwn(item))?.url;
  return channel && url ? [{ ...link, channel, url, text: shortText(channel.description) || link.text }] : [];
});

/** The corners that have projects, with them. */
export const livingCorners = (channels: readonly Channel[], authors: Developers = []) =>
  corners.map(corner => ({ corner, projects: cornerProjects(corner, channels, authors) })).filter(item => item.projects.length > 0);

/** What is wrong with the list of corners; the tests ask. */
export function cornersProblems(list: readonly Corner[], channels: readonly Channel[], categories: readonly string[], tags: readonly string[]) {
  const ids = new Set(channels.map(channel => channel.id));
  return list.flatMap(corner => [
    ...(list.filter(other => other.id === corner.id).length > 1 ? ['id двічі'] : []),
    ...(corner.rule.categories ?? []).filter(name => !categories.includes(name)).map(name => `категорії «${name}» немає`),
    ...(corner.rule.tags ?? []).filter(name => !tags.includes(name)).map(name => `тега «${name}» немає`),
    ...corner.facets.filter(name => !facetNames.includes(name)).map(name => `фільтра «${name}» немає`),
    ...[...(corner.add ?? []), ...(corner.links ?? []).map(link => link.project)]
      .filter(id => !ids.has(id)).map(id => `проєкту ${id} немає`),
  ].map(problem => `${corner.id}: ${problem}`));
}
