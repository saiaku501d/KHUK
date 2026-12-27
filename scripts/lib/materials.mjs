// src/data/materials.json for the scripts and the panel: putting together what was read with what the moderator chose,
// the forms of the panel, a new material by its address. No HTML here (scripts/lib/material-pages.mjs).
import { isOwn } from '../../src/lib/activity.ts';
import { kkhuiSite } from '../../src/lib/authors.ts';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { telegramPost, telegramTarget } from '../../src/lib/addresses.ts';
import { linkIssue } from '../../src/lib/link-policy.ts';
import { isShort, isVideo, materialPlaces, materialTypes, moderatorFields, videoUrl, youtubeId } from '../../src/lib/materials.ts';
import { cleanLine } from '../../src/lib/suggestions.ts';
import { sortedMaterials as sorted } from '../merge-materials.mjs';
import { EditProblem, kyivNow } from './channel-editor.mjs';
import { urlKey } from './sheet-import.mjs';
import { warnOfCandidate } from './candidates.mjs';
import { htmlText, parseTelegramPage } from './telegram.mjs';
import { readVideo } from './youtube.mjs';

export const materialsFile = fileURLToPath(new URL('../../src/data/materials.json', import.meta.url));

/** A broken file (a trace of a merge) stops the work; no file yet is an empty list. */
export async function readMaterials(file = materialsFile) {
  try {
    const list = JSON.parse(await readFile(file, 'utf8'));
    if (Array.isArray(list)) return list;
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    if (!(error instanceof SyntaxError)) throw error;
  }
  throw new EditProblem(`Файл ${file} з помилками: не список JSON.`);
}

/**
 * What the moderator took out, src/data/materials-removed.json, so that the scripts do not bring it back: `removed` —
 * the records as they were (the panel can return them), `withoutShorts` — projects whose new short videos are not taken.
 */
export const removedFile = fileURLToPath(new URL('../../src/data/materials-removed.json', import.meta.url));
export async function readRemoved(file = removedFile) {
  try {
    const { withoutShorts = [], removed = [] } = JSON.parse(await readFile(file, 'utf8'));
    if (Array.isArray(withoutShorts) && Array.isArray(removed)) return { withoutShorts, removed };
  } catch (error) {
    if (error.code === 'ENOENT') return { withoutShorts: [], removed: [] };
    if (!(error instanceof SyntaxError || error instanceof TypeError)) throw error;
  }
  throw new EditProblem(`Файл ${file} з помилками.`);
}
const nothingRemoved = { withoutShorts: [], removed: [] };

/**
 * The file after the channels were read. `found`: a project's id → all the videos of its channel; a project that is not
 * there was not read, and its materials stay as they were. What the moderator chose is kept; a video that is no longer
 * on the channel is marked as gone, not deleted, and comes back when it does. What was taken out (`out`) is not added.
 * `guests`: address → a video of an author out of the catalog as it is now, null when it is gone.
 * `partial`: the projects with a channel that was passed by, where a video that is not found may simply be of that one.
 */
export function withVideos(materials, found, { today, out = nothingRemoved, partial = new Set(), guests = new Map() }) {
  const videos = new Map([...found].flatMap(([project, list]) => list.map(({ id, title, publishedAt, seconds }) => [videoUrl(id), { project, title, publishedAt, seconds }])));
  const known = new Set([...materials, ...out.removed].map(material => material.url));
  const taken = (url, video) => !known.has(url) && !(out.withoutShorts.includes(video.project) && isShort({ url, ...video }));
  return sorted([
    ...materials.map(material => {
      const { gone, author, ...rest } = material;
      const video = videos.get(material.url);
      // An author who has come to the catalog since: the material is of the project now.
      if (video) return { ...rest, ...video };
      if (author) {
        const { title, publishedAt, seconds } = guests.get(material.url) ?? {};
        return title ? { ...rest, author, title, publishedAt, seconds } : guests.get(material.url) === null && !gone ? { ...material, gone: today } : material;
      }
      return isVideo(material) && !material.kkhui && found.has(material.project) && !partial.has(material.project) && !gone ? { ...rest, gone: today } : material;
    }),
    ...[...videos].filter(([url, video]) => taken(url, video)).map(([url, video]) => ({ url, ...video })),
  ]);
}

/** The project a post of a public Telegram channel is of. */
const projectOfPost = (url, channels) => {
  const page = telegramTarget(url)?.page.toLowerCase();
  return page ? channels.find(channel => channel.links.some(link => isOwn(link) && !telegramPost(link.url) && telegramTarget(link.url)?.page.toLowerCase() === page)) : undefined;
};

/** One address of a channel, however it is written. */
const channelKey = url => telegramTarget(url)?.page.toLowerCase() ?? urlKey(url);
/** The materials of authors out of the catalog whose channel is a project's resource now: they become the project's. The same list when there are none. */
export function withOwners(materials, channels) {
  if (!materials.some(material => material.author)) return materials;
  const owners = new Map(channels.flatMap(channel => channel.links.filter(link => isOwn(link) && !telegramPost(link.url)).map(link => [channelKey(link.url), channel.id])));
  let found = false;
  const next = materials.map(material => {
    const project = material.author && owners.get(channelKey(material.author.url));
    if (!project) return material;
    found = true;
    const { author, ...rest } = material;
    return { ...rest, project };
  });
  return found ? sorted(next) : materials;
}

/** Where the pages of the KKHUI games are. */
export { kkhuiSite };

/**
 * The news of games that KKHUI's editors picked from the developers' channels, for the channels that are here. New ones
 * come as devlogs shown in corners; later runs refresh the title and the day only.
 */
export function withKkhuiNews(materials, news, games, channels, out = nothingRemoved) {
  const byUrl = new Map(materials.map(material => [material.url, material]));
  const added = [];
  for (const item of news) {
    const channel = projectOfPost(item.url, channels);
    const game = games.find(entry => entry.id === item.gameId);
    if (!channel || !game || out.removed.some(material => material.url === item.url)) continue;
    const read = { url: item.url, project: channel.id, title: item.title, publishedAt: item.date, kkhui: `${kkhuiSite}/games/${game.slug}/` };
    const { author, ...before } = byUrl.get(item.url) ?? {};
    if (!before.url) added.push(item.title);
    // One found by hand earlier keeps the exact time it has.
    byUrl.set(item.url, before.url
      ? { ...before, ...read, publishedAt: before.publishedAt.startsWith(item.date) ? before.publishedAt : item.date }
      : { ...read, show: 'corners', type: 'devlog', tags: ['Ігри'], game: game.title || game.originalTitle });
  }
  return { materials: sorted([...byUrl.values()]), added };
}

/** What the moderator chose, as one string: tells whether a row of the form was changed, and whether by someone else meanwhile. */
export const choiceOf = material => JSON.stringify(moderatorFields.map(field => material[field] ?? null));

/** A row of the panel's form, `m.<i>.…`, over the material it is of. */
function rowChoice(form, prefix, tagOrder) {
  const own = name => form.get(`${prefix}.${name}`) ?? '';
  const tags = tagOrder.filter(tag => form.getAll(`${prefix}.tag`).includes(tag));
  const [show, type, game] = [own('show'), own('type'), cleanLine(own('game'))];
  return {
    show: materialPlaces.includes(show) ? show : undefined, type: materialTypes.includes(type) ? type : undefined,
    tags: tags.length ? tags : undefined, game: game || undefined, featured: own('featured') ? true : undefined, unchecked: own('unchecked') ? true : undefined,
  };
}

/**
 * Saves the rows of the list that were changed and takes out the ones marked «Видалити». `rest` is the quick way through
 * many: `project` puts every row without a place on the page of its project only, `delete` takes out the untouched ones.
 */
export function saveChoices(materials, form, { tagOrder, out = nothingRemoved }) {
  const byUrl = new Map(materials.map(material => [material.url, material]));
  const removed = [];
  let changed = 0;
  for (const key of new Set([...form.keys()].flatMap(name => /^(m\.\d+)\./.exec(name)?.[1] ?? []))) {
    const material = byUrl.get(form.get(`${key}.url`));
    if (!material) throw new EditProblem('Матеріалу вже немає у файлі. Відкрийте список знову.', { status: 409 });
    const choice = rowChoice(form, key, tagOrder);
    // An author out of the catalog has no page here.
    if (form.get('rest') === 'project' && !choice.show && !material.author) choice.show = 'project';
    if (material.author && choice.show === 'project') choice.show = undefined;
    const away = Boolean(form.get(`${key}.delete`)) || (form.get('rest') === 'delete' && choiceOf(choice) === choiceOf({}));
    if (!away && choiceOf(choice) === form.get(`${key}.was`)) continue;
    if (choiceOf(material) !== form.get(`${key}.was`)) throw new EditProblem(`«${material.title}» тим часом змінено в іншому вікні. Відкрийте список знову.`, { status: 409 });
    if (away) {
      byUrl.delete(material.url);
      removed.push(material);
      continue;
    }
    byUrl.set(material.url, { ...material, ...choice });
    changed++;
  }
  return { materials: changed || removed.length ? sorted([...byUrl.values()]) : materials, changed, removed: removed.length, out: { ...out, removed: sorted([...out.removed, ...removed]) } };
}

/** The time and the first line of a post, from its page for other sites; null when Telegram does not show it. */
export function parsePost(html) {
  const time = /class="tgme_widget_message_date"[^>]*><time datetime="([^"]+)"/.exec(html)?.[1];
  if (!time) return null;
  const text = htmlText(/<div class="tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '');
  const line = text.split('\n').map(cleanLine).find(Boolean) ?? '';
  return { publishedAt: kyivNow(new Date(time)), title: line.length > 100 ? `${line.slice(0, 99).trimEnd()}…` : line };
}

/**
 * A new material by its address: a video of YouTube or a post of a public Telegram channel fills in its title and day
 * itself and is of the project with that channel; anything else has them typed. With «Автора немає в каталозі» (`guest`)
 * a video or a post of another channel is taken with the name and the address of that channel, for corners at once;
 * the first time a candidate (`candidates`) is warned about: their names are not public. Read before the queue of writes, not to hold it.
 */
export async function materialFromForm(form, { channels, candidates = [], fetchPage, fetchJson }) {
  const typed = String(form.get('url') ?? '').trim();
  const [id, telegram] = [youtubeId(typed), telegramTarget(typed)];
  const url = id ? videoUrl(id) : telegram?.kind === 'public' ? `${telegram.page}/${/\/(\d+)\/?$/.exec(URL.parse(typed).pathname)?.[1] ?? ''}` : typed;
  const issue = linkIssue(url);
  if (issue) throw new EditProblem(`Адреса: ${issue}.`);
  if (telegram && !/\/\d+$/.test(url)) throw new EditProblem('Потрібна адреса самого допису відкритого каналу: https://t.me/назва/123.');
  let read = null;
  try {
    if (id) read = await readVideo(id, fetchJson);
    else if (telegram) read = parsePost(await fetchPage(`${url}?embed=1&mode=tme`));
  } catch (error) {
    if (id || !cleanLine(form.get('title')) || !form.get('date')) throw new EditProblem(`Не вдалося прочитати: ${error.message}`);
  }
  // A video or a post is of the project whose channel it is on: only the authors' own resources are shown.
  const project = id ? channels.find(channel => channel.links.some(link => isOwn(link) && read?.pages.map(urlKey).includes(urlKey(link.url))))
    : telegram ? projectOfPost(url, channels) : channels.find(channel => channel.id === form.get('project'));
  if (!project && !id && !telegram) throw new EditProblem('Виберіть проєкт, чий це матеріал.');
  if (!project && form.get('guest') !== '1')
    throw new EditProblem(`Каналу${read?.channel ? ` «${read.channel}»` : ''} немає серед ресурсів проєктів каталогу. Щоб додати лише цей матеріал, позначте «Автора немає в каталозі».`);
  const title = cleanLine(form.get('title')) || read?.title;
  const publishedAt = /^\d{4}-\d{2}-\d{2}$/.test(form.get('date') ?? '') ? form.get('date') : read?.publishedAt;
  if (!title) throw new EditProblem('Назви в матеріалу немає: впишіть її.');
  if (!publishedAt) throw new EditProblem('Дату прочитати не вдалося: вкажіть її.');
  const known = { title, publishedAt, ...(read?.seconds ? { seconds: read.seconds } : {}) };
  if (project) return { url, project: project.id, ...known };
  const pages = id ? read.pages : [telegram.page];
  warnOfCandidate(pages.map(page => ({ url: page })), candidates, form.getAll('candidate'), 'Додати');
  const name = id ? read.channel : parseTelegramPage(await fetchPage(telegram.page).catch(() => '')).title;
  if (!pages[0] || (id && !name)) throw new EditProblem('Не вдалося прочитати, чий це канал.');
  return { url, author: { name: cleanLine(name) || `@${telegram.name}`, url: pages[0] }, ...known, show: 'corners' };
}

export function addMaterial(materials, material) {
  if (materials.some(item => item.url === material.url)) throw new EditProblem(`Цей матеріал уже є: «${materials.find(item => item.url === material.url).title}».`, { status: 409 });
  return sorted([...materials, material]);
}

/** One that was taken out comes back as it was. */
export function restoreMaterial(materials, out, url) {
  const material = out.removed.find(item => item.url === url);
  if (!material) throw new EditProblem('Серед видалених цього матеріалу вже немає. Відкрийте список знову.', { status: 409 });
  return { material, materials: addMaterial(materials, material), out: withoutUrl(out, url) };
}
/** The list of what is out without an address that is a material again. */
export const withoutUrl = (out, url) => ({ ...out, removed: out.removed.filter(item => item.url !== url) });

/** The short videos of a project that go when they are not to be taken: all but the ones picked for corners. */
export const spareShorts = (materials, project) => materials.filter(item => item.project === project && isShort(item) && item.show !== 'corners');
/** Stops taking the short videos of a project and takes out the ones that are there, or takes them again (the next sync:videos brings them). */
export function takeShorts(materials, out, project, take) {
  const others = out.withoutShorts.filter(id => id !== project);
  const spare = new Set(take ? [] : spareShorts(materials, project));
  return { materials: materials.filter(item => !spare.has(item)), out: { ...out, withoutShorts: take ? others : [...others, project].sort() }, removed: spare.size };
}

/** A deleted project: its materials go with the links to another one, or away. */
export const withoutProject = (materials, project, target) =>
  materials.flatMap(material => (material.project !== project ? [material] : target ? [{ ...material, project: target }] : []));
/** The same for what was taken out. */
export const outWithoutProject = (out, project, target) => ({
  withoutShorts: [...new Set(out.withoutShorts.flatMap(id => (id !== project ? [id] : target ? [target] : [])))].sort(),
  removed: withoutProject(out.removed, project, target),
});
