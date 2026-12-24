// Materials of the projects (src/data/materials.json): their videos, devlogs and reviews — an address and what is known
// of it, nothing of the material itself. The title, the day and the length are read by the scripts (npm run sync:videos,
// npm run sync:kkhui); what it is, its themes and where it is shown is the moderator's (the panel, «Матеріали»), and the
// scripts never touch that. The page of a project shows its materials, corners (src/lib/corners.ts) the sorted ones.
import { isOwn, isWorking } from './activity.ts';
import { publishedChannels, type Channel } from './channels.ts';
import { linkIssue } from './link-policy.ts';
import { platformFromUrl } from './platforms.ts';

export const materialTypes = ['review', 'playthrough', 'devlog', 'news', 'tutorial', 'other'] as const;
export type MaterialType = typeof materialTypes[number];
export const materialTypeLabels: Record<MaterialType, string> = {
  review: 'Огляд', playthrough: 'Проходження', devlog: 'Девлоґ', news: 'Новина', tutorial: 'Урок чи процес', other: 'Інше',
};

/** Where a material is shown. Not chosen yet — on the page of its project only, like `project`. */
export const materialPlaces = ['corners', 'project', 'hidden'] as const;
export type MaterialPlace = typeof materialPlaces[number];
export const materialPlaceLabels: Record<MaterialPlace, string> = {
  corners: 'Кутки й сторінка проєкту', project: 'Лише сторінка проєкту', hidden: 'Ніде',
};

export type Material = {
  /** The address is the record's own name: one material, one record. */
  url: string;
  /** The id of the project whose resource it is on; without one — `author`. */
  project?: string;
  /** Whose it is when the author is not in the catalog: the name and the address of the very channel it is on. Shown in corners only. */
  author?: { name: string; url: string };
  title: string;
  publishedAt: string;
  seconds?: number;
  /** The day it was found missing at its address. */
  gone?: string;
  /** Taken from the KKHUI catalog, with the game's page there. */
  kkhui?: string;
  // The moderator's.
  show?: MaterialPlace;
  type?: MaterialType;
  tags?: string[];
  game?: string;
  featured?: true;
  /** Picked by its title and description: nobody has looked at the material itself yet. */
  unchecked?: true;
};
/** The fields the scripts leave as they are. */
export const moderatorFields = ['show', 'type', 'tags', 'game', 'featured', 'unchecked'] as const;
export const uncheckedLabel = 'Не перевірено';
export const uncheckedHint = 'Вибрано за назвою й описом: сам матеріал редактори ще не переглянули.';
/** `channel`: its project; none for a guest. */
export type ShownMaterial = Material & { channel?: Channel };

/** The id of a YouTube video by any of its addresses; null for what is not a video. */
export function youtubeId(url: string): string | null {
  const page = URL.parse(String(url ?? '').trim());
  const host = page?.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const id = host === 'youtu.be' ? page!.pathname.slice(1)
    : host === 'youtube.com' ? (page!.pathname === '/watch' ? page!.searchParams.get('v') : /^\/(?:shorts|live|embed)\/([^/]+)/.exec(page!.pathname)?.[1]) : null;
  return id && /^[\w-]{11}$/.test(id) ? id : null;
}
export const videoUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
/** YouTube's own picture of the video, 320×180: shown from there, not kept here. */
export const videoThumbnail = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;

/** YouTube does not say which videos are Shorts; since October 2024 they last up to three minutes. */
export const shortSeconds = 180;
export const isVideo = (material: Pick<Material, 'url'>) => youtubeId(material.url) !== null;
export const isShort = (material: Pick<Material, 'url' | 'seconds'>) => isVideo(material) && (material.seconds ?? Infinity) <= shortSeconds;

/** The title without the hashtags at its end; a title of hashtags alone stays. */
export const materialTitle = (title: string) => title.replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, '').trim() || title.trim();

/** «1:29», «1:06:34». */
export function videoLength(seconds: number) {
  const [hours, minutes, rest] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  const two = (value: number) => String(value).padStart(2, '0');
  return hours ? `${hours}:${two(minutes)}:${two(rest)}` : `${minutes}:${two(rest)}`;
}

/** Whether the project has a YouTube channel that works. */
export const hasYoutube = (channel: Pick<Channel, 'links'>) => channel.links.some(link => link.platform === 'youtube' && isWorking(link) && isOwn(link));

/** Whether the resource it is on still works: with the channel marked as gone its materials are gone too. */
function reachable(material: Material, channel: Channel) {
  const platform = platformFromUrl(material.url);
  const own = channel.links.filter(link => link.platform === platform);
  return !own.length || own.some(isWorking);
}

/** Those chosen by the moderator first, then the newest. */
export const byOrder = (a: Material, b: Material) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt);

/** The materials of the published projects among the given that may be shown, each with its project. */
export function materialsOf(channels: readonly Channel[], materials: readonly Material[]): ShownMaterial[] {
  const projects = new Map(publishedChannels([...channels]).map(channel => [channel.id, channel]));
  return materials.flatMap(material => {
    const channel = projects.get(material.project ?? '');
    return channel && material.show !== 'hidden' && !material.gone && reachable(material, channel) ? [{ ...material, channel }] : [];
  }).sort(byOrder);
}

/** Those of authors out of the catalog that may be shown. */
export const guestMaterials = (materials: readonly Material[]): ShownMaterial[] => materials.filter(material => material.author && material.show !== 'hidden' && !material.gone);

/** The first of a list for a row of `size`: at most three of one project or author while others have something to show; the chosen ones always. */
export function firstRow<T extends Pick<Material, 'project' | 'author' | 'featured'>>(materials: readonly T[], size: number, perProject = 3): T[] {
  const counts = new Map<string, number>();
  const extra = new Set(materials.filter(({ project, author, featured }) => {
    const owner = project ?? author?.url ?? '';
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
    return !featured && counts.get(owner)! > perProject;
  }));
  const chosen = new Set([...materials.filter(material => !extra.has(material)), ...extra].slice(0, size));
  return materials.filter(material => chosen.has(material));
}

export type MaterialBlock = { id: string; title: string; video: boolean; list: ShownMaterial[] };
/** What a page shows of a list, a block for each sort of it; the empty ones are left out. */
export function materialBlocks(list: readonly ShownMaterial[]): MaterialBlock[] {
  const posts = list.filter(material => !isVideo(material));
  const long = list.filter(material => isVideo(material) && !isShort(material));
  return [
    { id: 'videos', title: 'Відео', video: true, list: long },
    { id: 'shorts', title: 'Короткі відео', video: true, list: list.filter(isShort) },
    { id: 'reviews', title: 'Текстові огляди', video: false, list: posts.filter(material => material.type === 'review') },
    { id: 'posts', title: 'Девлоґи й дописи', video: false, list: posts.filter(material => material.type !== 'review') },
  ].filter(block => block.list.length > 0);
}

export function materialsProblems(materials: unknown, { projects, tags }: { projects: readonly string[]; tags: readonly string[] }): string[] {
  if (!Array.isArray(materials)) return ['materials.json: потрібен список'];
  const [seen, known, dictionary] = [new Set<string>(), new Set(projects), new Set(tags)];
  return materials.flatMap((material: Partial<Material> | null, index) => {
    if (!material || typeof material !== 'object') return [`materials.json[${index}]: не запис`];
    const problems: string[] = [];
    const { url = '', project = '', author, title, publishedAt = '', seconds, gone, kkhui, show, type, game, featured, unchecked } = material;
    const id = youtubeId(url);
    const issue = linkIssue(url);
    if (issue) problems.push(`url: ${issue}`);
    else if (id && url !== videoUrl(id)) problems.push(`url: має бути ${videoUrl(id)}`);
    if (seen.has(url)) problems.push('url двічі');
    seen.add(url);
    if (author === undefined) {
      if (!known.has(project)) problems.push(`project: проєкту «${project}» немає`);
    } else {
      if (material.project !== undefined) problems.push('author: лише без project');
      if (typeof author?.name !== 'string' || !author.name.trim()) problems.push('author.name: порожнє імʼя');
      const wrong = linkIssue(author?.url ?? '');
      if (wrong) problems.push(`author.url: ${wrong}`);
      if (show === 'project') problems.push('show: сторінки проєкту в автора поза каталогом немає');
    }
    if (typeof title !== 'string' || !title.trim()) problems.push('title: порожня назва');
    if (!/^\d{4}-\d{2}-\d{2}/.test(publishedAt) || Number.isNaN(Date.parse(publishedAt))) problems.push('publishedAt: дата');
    if (seconds !== undefined && (!Number.isInteger(seconds) || seconds <= 0)) problems.push('seconds: ціле число секунд');
    if (gone !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(gone)) problems.push('gone: YYYY-MM-DD');
    if (kkhui !== undefined && linkIssue(kkhui)) problems.push('kkhui: адреса сторінки гри');
    if (show !== undefined && !materialPlaces.includes(show)) problems.push(`show: ${materialPlaces.join(', ')} або без поля`);
    if (type !== undefined && !materialTypes.includes(type)) problems.push(`type: ${materialTypes.join(', ')} або без поля`);
    if (material.tags !== undefined && (!Array.isArray(material.tags) || !material.tags.length || material.tags.some(tag => !dictionary.has(tag)) || new Set(material.tags).size !== material.tags.length))
      problems.push('tags: теги словника без повторів або без поля');
    if (game !== undefined && (typeof game !== 'string' || !game.trim())) problems.push('game: назва або без поля');
    if (featured !== undefined && featured !== true) problems.push('featured: true або без поля');
    if (unchecked !== undefined && unchecked !== true) problems.push('unchecked: true або без поля');
    return problems.map(problem => `materials.json[${index}] ${url}: ${problem}`);
  });
}

/** src/data/materials-removed.json: what the moderator took out, kept so that the scripts do not bring it back. */
export function removedProblems(out: unknown, materials: readonly Pick<Material, 'url'>[], known: { projects: readonly string[]; tags: readonly string[] }): string[] {
  const { withoutShorts, removed } = (out ?? {}) as { withoutShorts?: unknown; removed?: unknown };
  if (!Array.isArray(withoutShorts) || !Array.isArray(removed)) return ['materials-removed.json: потрібні списки withoutShorts і removed'];
  const here = new Set(materials.map(material => material.url));
  return [
    ...withoutShorts.filter(id => !known.projects.includes(id)).map(id => `materials-removed.json: проєкту «${id}» немає`),
    ...materialsProblems(removed, known).map(problem => problem.replace('materials.json', 'materials-removed.json')),
    ...removed.filter(item => here.has(item?.url)).map(item => `materials-removed.json: ${item.url} є і серед матеріалів`),
  ];
}
