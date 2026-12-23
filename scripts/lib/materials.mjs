// src/data/materials.json for the scripts and the panel: putting together what was read with what the moderator chose,
// the forms of the panel, a new material by its address. No HTML here (scripts/lib/material-pages.mjs).
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { telegramTarget } from '../../src/lib/addresses.ts';
import { linkIssue } from '../../src/lib/link-policy.ts';
import { isVideo, materialPlaces, materialTypes, moderatorFields, videoUrl, youtubeId } from '../../src/lib/materials.ts';
import { cleanLine } from '../../src/lib/suggestions.ts';
import { EditProblem, kyivNow } from './channel-editor.mjs';
import { urlKey } from './sheet-import.mjs';
import { htmlText } from './telegram.mjs';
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

const fields = ['url', 'project', 'title', 'publishedAt', 'seconds', 'gone', 'kkhui', ...moderatorFields];
/** The fields in one order and without the empty ones; the newest materials first. */
const ordered = material => Object.fromEntries(fields.filter(field => material[field] !== undefined).map(field => [field, material[field]]));
const sorted = list => list.map(ordered).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.url.localeCompare(b.url));

/**
 * The file after the channels were read. `found`: a project's id → all the videos of its channel; a project that is not
 * there was not read, and its materials stay as they were. What the moderator chose is kept; a video that is no longer
 * on the channel is marked as gone, not deleted, and comes back when it does.
 */
export function withVideos(materials, found, { today }) {
  const videos = new Map([...found].flatMap(([project, list]) => list.map(({ id, title, publishedAt, seconds }) => [videoUrl(id), { project, title, publishedAt, seconds }])));
  const known = new Set(materials.map(material => material.url));
  return sorted([
    ...materials.map(material => {
      const { gone, ...rest } = material;
      const video = videos.get(material.url);
      if (video) return { ...rest, ...video };
      return isVideo(material) && !material.kkhui && found.has(material.project) && !gone ? { ...rest, gone: today } : material;
    }),
    ...[...videos].filter(([url]) => !known.has(url)).map(([url, video]) => ({ url, ...video })),
  ]);
}

/** The project a post of a public Telegram channel is of. */
const projectOfPost = (url, channels) => {
  const page = telegramTarget(url)?.page.toLowerCase();
  return page ? channels.find(channel => channel.links.some(link => telegramTarget(link.url)?.page.toLowerCase() === page)) : undefined;
};

/** Where the pages of the KKHUI games are. */
export const kkhuiSite = 'https://khtyva-ihroteka.saik0.workers.dev';

/**
 * The news of games that KKHUI's editors picked from the developers' channels, for the channels that are here. New ones
 * come as devlogs shown in corners; later runs refresh the title and the day only.
 */
export function withKkhuiNews(materials, news, games, channels) {
  const byUrl = new Map(materials.map(material => [material.url, material]));
  const added = [];
  for (const item of news) {
    const channel = projectOfPost(item.url, channels);
    const game = games.find(entry => entry.id === item.gameId);
    if (!channel || !game) continue;
    const read = { url: item.url, project: channel.id, title: item.title, publishedAt: item.date, kkhui: `${kkhuiSite}/games/${game.slug}/` };
    const before = byUrl.get(item.url);
    if (!before) added.push(item.title);
    // One found by hand earlier keeps the exact time it has.
    byUrl.set(item.url, before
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
    tags: tags.length ? tags : undefined, game: game || undefined, featured: own('featured') ? true : undefined,
  };
}

/**
 * Saves the rows of the list that were changed. `rest` puts every row without a choice on the page of its project only:
 * the quick way through many short videos.
 */
export function saveChoices(materials, form, { tagOrder }) {
  const byUrl = new Map(materials.map(material => [material.url, material]));
  let changed = 0;
  for (const key of new Set([...form.keys()].flatMap(name => /^(m\.\d+)\./.exec(name)?.[1] ?? []))) {
    const material = byUrl.get(form.get(`${key}.url`));
    if (!material) throw new EditProblem('Матеріалу вже немає у файлі. Відкрийте список знову.', { status: 409 });
    const choice = rowChoice(form, key, tagOrder);
    if (form.get('rest') === 'project' && !choice.show) choice.show = 'project';
    if (choiceOf(choice) === form.get(`${key}.was`)) continue;
    if (choiceOf(material) !== form.get(`${key}.was`)) throw new EditProblem(`«${material.title}» тим часом змінено в іншому вікні. Відкрийте список знову.`, { status: 409 });
    byUrl.set(material.url, { ...material, ...choice });
    changed++;
  }
  return { materials: changed ? sorted([...byUrl.values()]) : materials, changed };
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
 * itself and is of the project with that channel; anything else has them typed. Read before the queue of writes, not to hold it.
 */
export async function materialFromForm(form, { channels, fetchPage, fetchJson }) {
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
  const project = id ? channels.find(channel => channel.links.some(link => read?.pages.map(urlKey).includes(urlKey(link.url))))
    : telegram ? projectOfPost(url, channels) : channels.find(channel => channel.id === form.get('project'));
  if (!project) throw new EditProblem(id || telegram ? `Каналу${read?.channel ? ` «${read.channel}»` : ''} немає серед ресурсів проєктів каталогу.` : 'Виберіть проєкт, чий це матеріал.');
  const title = cleanLine(form.get('title')) || read?.title;
  const publishedAt = /^\d{4}-\d{2}-\d{2}$/.test(form.get('date') ?? '') ? form.get('date') : read?.publishedAt;
  if (!title) throw new EditProblem('Назви в матеріалу немає: впишіть її.');
  if (!publishedAt) throw new EditProblem('Дату прочитати не вдалося: вкажіть її.');
  return { url, project: project.id, title, publishedAt, ...(read?.seconds ? { seconds: read.seconds } : {}) };
}

export function addMaterial(materials, material) {
  if (materials.some(item => item.url === material.url)) throw new EditProblem(`Цей матеріал уже є: «${materials.find(item => item.url === material.url).title}».`, { status: 409 });
  return sorted([...materials, material]);
}

/** A deleted project: its materials go with the links to another one, or away. */
export const withoutProject = (materials, project, target) =>
  materials.flatMap(material => (material.project !== project ? [material] : target ? [{ ...material, project: target }] : []));
