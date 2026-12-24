// Corners: pages of a theme (/corners/<id>/). A corner is gathered by a rule, so a new project of its theme is there by
// itself; a project the rule gets wrong is added or left out by hand. What a corner shows besides the list of its
// projects is told here too, and a block with nothing to show is not shown.
import type { Author } from './authors.ts';
import { facetNames, type FacetName } from './catalog-filter.ts';
import { publishedChannels, type Channel } from './channels.ts';
import { activityLabels, classification, type Activity } from './classification.ts';
import { byOrder, guestMaterials, hasYoutube, isVideo, materialsOf, type Material, type ShownMaterial } from './materials.ts';

/** Any of these takes a project in. */
type CornerRule = {
  categories?: string[];
  tags?: string[];
  activities?: Activity[];
  /** With a YouTube channel that works. */
  youtube?: boolean;
  /** Of an author who makes games and is in the KKHUI catalog. */
  gameDevelopers?: boolean;
};

/** A thing to tell about: a site next to the catalog (`url`), or a project of the catalog (`project`, its id). */
export type CornerLink = { title: string; text: string; action: string; label: string } & ({ url: string } | { project: string });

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
  /** A block of the projects that do one of these: who to read and watch about the theme. */
  writers?: { title: string; activities: Activity[] };
};

export const corners: Corner[] = [
  {
    id: 'games',
    name: 'Ігровий куток',
    lead: 'Хтиві ігри українською: огляди й новини, переклади, вікі, проєкти розробників і добірки за персонажами ігор.',
    rule: { tags: ['Ігри', 'Ґача-ігри', 'HoYoverse', 'Blue Archive'], gameDevelopers: true },
    facets: ['category', 'activity', 'kind', 'tag', 'platform', 'status'],
    links: [
      {
        title: 'Хтива ігротека', label: 'Сусідній каталог', action: 'До ігротеки', url: 'https://khtyva-ihroteka.saik0.workers.dev/',
        text: 'Каталог хтивих українських ігор: самі ігри та їхні розробники. Тут, у Хтивому каталозі, — канали й спільноти довкола них.',
      },
      {
        title: 'Вікі «Ігри Kosmic91»', label: 'Вікі', action: 'Відкрити вікі', project: 'ch-1bde80ee',
        text: 'Майже пів тисячі статей українською про ігри Kosmic91: локації, вороги, предмети й персонажі Vivid Dead.',
      },
    ],
    writers: { title: 'Огляди, новини, трансляції', activities: ['reviews', 'news', 'streams'] },
  },
  {
    id: 'video',
    name: 'Відео',
    lead: 'Проєкти, що мають канал на YouTube, і вибрані відео з них.',
    rule: { youtube: true },
    facets: ['category', 'kind', 'activity', 'tag', 'level', 'status'],
  },
  {
    id: 'furry',
    name: 'Фурі',
    lead: 'Художники, аніматори й добірки, де фурі — помітна частина вмісту.',
    rule: { tags: ['Фурі'] },
    facets: ['category', 'kind', 'activity', 'tag', 'platform', 'level', 'status'],
  },
  {
    id: 'kinbaku',
    name: 'Кінбаку й шибарі',
    lead: 'Японське мистецтво звʼязування мотузками: спільноти, практика й фото.',
    rule: { tags: ['Кінбаку/шибарі'] },
    facets: ['category', 'activity', 'level', 'depicted', 'paywall', 'status'],
  },
  {
    id: 'cosplay',
    name: 'Косплей',
    lead: 'Косплеєри, їхні фото й відео, добірки та все для образів.',
    rule: { categories: ['Косплей'], tags: ['Косплей'] },
    facets: ['origin', 'category', 'kind', 'activity', 'platform', 'paywall', 'level', 'status'],
  },
];

export const cornersPath = '/corners/';
export const cornerPath = (corner: Pick<Corner, 'id'>) => `${cornersPath}${corner.id}/`;

/** A list of two or three is seen at a glance: filters come with the fourth project. */
export const filtersFrom = 4;

type Developers = readonly Pick<Author, 'id' | 'kkhuiDeveloper'>[];
/** Whether the corner takes the project in, by its rule or by hand; what is marked on the project itself aside. */
export function fitsCorner(corner: Corner, channel: Channel, authors: Developers = []): boolean {
  const { categories = [], tags = [], activities = [], youtube = false, gameDevelopers = false } = corner.rule;
  const full = classification(channel);
  return Boolean(corner.add?.includes(channel.id))
    || channel.categories.some(category => categories.includes(category))
    || full.tags.some(tag => tags.includes(tag))
    || full.activities.some(activity => activities.includes(activity))
    || (youtube && hasYoutube(channel))
    || (gameDevelopers && authors.some(author => author.kkhuiDeveloper && channel.authorIds.includes(author.id)));
}

/** The published projects of a corner. */
export const cornerProjects = (corner: Corner, channels: readonly Channel[], authors: Developers = []): Channel[] =>
  publishedChannels([...channels]).filter(channel => !channel.notInCorners?.includes(corner.id) && fitsCorner(corner, channel, authors));

/** The facets of the corner's list; none while it is short. */
export const cornerFacets = (corner: Corner, projects: readonly Channel[]): FacetName[] => (projects.length < filtersFrom ? [] : corner.facets);

/** The filters of the catalog that mean the theme of a corner, `<facet>=<value>`: choosing one, a visitor is told of the corner. */
export function cornerFilters({ rule }: Pick<Corner, 'rule'>): string[] {
  const values: Partial<Record<FacetName, string[]>> = { category: rule.categories, tag: rule.tags, activity: rule.activities, platform: rule.youtube ? ['youtube'] : [] };
  return Object.entries(values).flatMap(([facet, list]) => (list ?? []).map(value => `${facet}=${value}`));
}

/** Whether a material chosen for corners is of this one: by its themes; the corner of YouTube takes every video. */
export const takesMaterial = (corner: Corner, material: Pick<Material, 'show' | 'tags' | 'url'>) => material.show === 'corners'
  && (corner.rule.youtube ? isVideo(material) : Boolean(material.tags?.some(tag => corner.rule.tags?.includes(tag))));

/** The materials of a corner, whatever corner their projects are in, and those of authors out of the catalog: the chosen ones first, then the newest. */
export const cornerMaterials = (corner: Corner, channels: readonly Channel[], materials: readonly Material[]): ShownMaterial[] =>
  [...materialsOf(channels, materials), ...guestMaterials(materials)].filter(material => takesMaterial(corner, material)).sort(byOrder);

/** Those of the corner's projects who write and film about its theme, and what they do. */
export function cornerWriters(corner: Corner, projects: readonly Channel[]) {
  const wanted = corner.writers?.activities ?? [];
  return projects.flatMap(channel => {
    const own = classification(channel).activities.filter(activity => wanted.includes(activity));
    return own.length ? [{ channel, does: own.map(activity => activityLabels[activity]) }] : [];
  });
}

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
    ...[...(corner.add ?? []), ...(corner.links ?? []).flatMap(link => ('project' in link ? [link.project] : []))]
      .filter(id => !ids.has(id)).map(id => `проєкту ${id} немає`),
  ].map(problem => `${corner.id}: ${problem}`));
}
