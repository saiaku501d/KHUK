// Corners: pages of a theme (/corners/<id>/). A corner is gathered by a rule, so a new project of its theme is there by
// itself; a project the rule gets wrong is added or left out by hand. What a corner shows besides the list of its
// projects is told here too, and a block with nothing to show is not shown.
import type { Author } from './authors.ts';
import { facetNames, type FacetName } from './catalog-filter.ts';
import { publishedChannels, type Channel } from './channels.ts';
import { activityLabels, classification, type Activity } from './classification.ts';
import { hasYoutube, isShort, videosOf, type Video } from './videos.ts';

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
  /** Ids of projects the rule does not know about, and of those it takes in vain. */
  add?: string[];
  without?: string[];
  /** The filters of its list, in this order: those that tell the projects of this theme apart. */
  facets: FacetName[];
  links?: CornerLink[];
  /** The videos of its projects, and the ones that are not about the theme (ids). */
  videos?: 'long' | 'all';
  withoutVideos?: string[];
  /** A block of the projects that do one of these: who to read and watch about the theme. */
  writers?: { title: string; activities: Activity[] };
};

export const corners: Corner[] = [
  {
    id: 'games',
    name: 'Ігровий куток',
    lead: 'Хтиві ігри українською: огляди й новини, переклади, вікі, проєкти розробників і добірки за персонажами ігор.',
    rule: { categories: ['Огляди'], tags: ['Ігри', 'Ґача-ігри', 'HoYoverse', 'Blue Archive'], gameDevelopers: true },
    facets: ['activity', 'kind', 'tag', 'platform', 'status'],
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
    videos: 'long',
    // About anime; DOTA, Project Zomboid, Prehistoric Kingdom, The Isle: games, but not of this catalog.
    withoutVideos: ['FpGCnvjq0uw', 'b-tMLtLJ97w', 'mlgnf8BAw5A', 'M5OU5jjtYDw', 'RrAygcCxyfM'],
    writers: { title: 'Огляди, новини, трансляції', activities: ['reviews', 'news', 'streams'] },
  },
  {
    id: 'video',
    name: 'Відео',
    lead: 'Проєкти, що мають канал на YouTube, і їхні останні відео.',
    rule: { youtube: true },
    facets: ['category', 'kind', 'activity', 'tag', 'level', 'status'],
    videos: 'all',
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
    facets: ['category', 'kind', 'activity', 'platform', 'paywall', 'level', 'status'],
  },
];

export const cornersPath = '/corners/';
export const cornerPath = (corner: Pick<Corner, 'id'>) => `${cornersPath}${corner.id}/`;

/** A list of two or three is seen at a glance: filters come with the fourth project. */
export const filtersFrom = 4;

/** The published projects of a corner. */
export function cornerProjects(corner: Corner, channels: readonly Channel[], authors: readonly Pick<Author, 'id' | 'kkhuiDeveloper'>[] = []): Channel[] {
  const { categories = [], tags = [], activities = [], youtube = false, gameDevelopers = false } = corner.rule;
  const developers = new Set(gameDevelopers ? authors.filter(author => author.kkhuiDeveloper).map(author => author.id) : []);
  const fits = (channel: Channel) => {
    const full = classification(channel);
    return channel.categories.some(category => categories.includes(category))
      || full.tags.some(tag => tags.includes(tag))
      || full.activities.some(activity => activities.includes(activity))
      || (youtube && hasYoutube(channel))
      || channel.authorIds.some(id => developers.has(id));
  };
  return publishedChannels([...channels]).filter(channel => corner.add?.includes(channel.id) || (!corner.without?.includes(channel.id) && fits(channel)));
}

/** The facets of the corner's list; none while it is short. */
export const cornerFacets = (corner: Corner, projects: readonly Channel[]): FacetName[] => (projects.length < filtersFrom ? [] : corner.facets);

/** The latest videos of the corner's projects: the usual ones and, when it wants all, the short ones. */
export function cornerVideos(corner: Corner, projects: readonly Channel[], videos: readonly Video[]) {
  if (!corner.videos) return { long: [], short: [] };
  const own = videosOf(projects, videos).filter(video => !corner.withoutVideos?.includes(video.id));
  return { long: own.filter(video => !isShort(video)), short: corner.videos === 'all' ? own.filter(isShort) : [] };
}

/** Those of the corner's projects who write and film about its theme, and what they do. */
export function cornerWriters(corner: Corner, projects: readonly Channel[]) {
  const wanted = corner.writers?.activities ?? [];
  return projects.flatMap(channel => {
    const own = classification(channel).activities.filter(activity => wanted.includes(activity));
    return own.length ? [{ channel, does: own.map(activity => activityLabels[activity]) }] : [];
  });
}

/** The corners that have projects, with them. */
export const livingCorners = (channels: readonly Channel[], authors: readonly Pick<Author, 'id' | 'kkhuiDeveloper'>[] = []) =>
  corners.map(corner => ({ corner, projects: cornerProjects(corner, channels, authors) })).filter(item => item.projects.length > 0);

/** What is wrong with the list of corners; the tests ask. */
export function cornersProblems(list: readonly Corner[], channels: readonly Channel[], categories: readonly string[], tags: readonly string[]) {
  const ids = new Set(channels.map(channel => channel.id));
  return list.flatMap(corner => [
    ...(list.filter(other => other.id === corner.id).length > 1 ? ['id двічі'] : []),
    ...(corner.rule.categories ?? []).filter(name => !categories.includes(name)).map(name => `категорії «${name}» немає`),
    ...(corner.rule.tags ?? []).filter(name => !tags.includes(name)).map(name => `тега «${name}» немає`),
    ...corner.facets.filter(name => !facetNames.includes(name)).map(name => `фільтра «${name}» немає`),
    ...[...(corner.add ?? []), ...(corner.without ?? []), ...(corner.links ?? []).flatMap(link => ('project' in link ? [link.project] : []))]
      .filter(id => !ids.has(id)).map(id => `проєкту ${id} немає`),
  ].map(problem => `${corner.id}: ${problem}`));
}
