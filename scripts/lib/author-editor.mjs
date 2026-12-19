// Editing authors from the local panel (scripts/editor-panel.mjs): the form into a record, moving the author's shared
// resources out of their projects, checking projects and authors together and writing src/data/authors.json.
// No HTTP or HTML here (docs/authors-and-projects.md).
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { authorTypes } from '../../src/lib/authors.ts';
import { platformGroup } from '../../src/lib/platforms.ts';
import {
  EditProblem, keepTimes, kyivNow, linksFromForm, newProblems, recordVersion, sourceDescriptionsFromForm, text,
} from './channel-editor.mjs';
import { slugify, urlKey } from './sheet-import.mjs';

/** The order of an author's fields in authors.json; fields the panel does not know stay after them. */
const fieldOrder = [
  'id', 'slug', 'name', 'aliases', 'type', 'links', 'description', 'sourceDescriptions', 'avatar', 'kkhuiDeveloper',
  'createdAt', 'updatedAt',
];

function ordered(record) {
  const known = fieldOrder.filter(key => Object.hasOwn(record, key)).map(key => [key, record[key]]);
  return Object.fromEntries([...known, ...Object.entries(record).filter(([key]) => !fieldOrder.includes(key))]);
}

const withoutStamp = ({ updatedAt, ...rest }) => JSON.stringify(rest);

/** A new author as the form starts it. */
export const emptyAuthor = () => ({
  id: '', slug: '', name: '', aliases: [], type: 'person', links: [], description: null, sourceDescriptions: [],
  avatar: null, kkhuiDeveloper: null, createdAt: null, updatedAt: null,
});

/**
 * The links of a project an author usually shares with their other projects (docs/decisions.md): link hubs, support
 * (Patreon and the like) and sales. The form of an author made from a project offers them to move.
 */
export const sharedLinks = links => links.filter(link => ['hub', 'support'].includes(platformGroup(link.platform))
  || ['support', 'sales'].includes(link.role));

/** The record the form describes, on top of the original. An author's links have no level of their own. */
export function authorFromForm(form, original, { now = kyivNow() } = {}) {
  const type = form.get('type');
  const aliases = String(form.get('aliases') ?? '').split(',').map(value => value.trim()).filter(Boolean)
    .filter((value, index, list) => list.indexOf(value) === index);
  return ordered({
    ...original,
    slug: text(form.get('slug')) ?? original.slug,
    name: text(form.get('name')) ?? '',
    aliases,
    type: Object.hasOwn(authorTypes, type) ? type : 'person',
    links: keepTimes(linksFromForm(form), original.links ?? []).map(({ level, ...link }) => link),
    description: text(form.get('description')),
    sourceDescriptions: sourceDescriptionsFromForm(form, now),
    avatar: text(form.get('avatar')),
    kkhuiDeveloper: text(form.get('kkhuiDeveloper')),
  });
}

/**
 * An address of the author that one of the author's projects also has moves to the author: the project loses the link
 * and its descriptions, the author gets the descriptions it does not have yet. Projects of other authors are not
 * touched (the check then names the address that is in two places). A project is never left without links.
 */
export function moveSharedLinks(author, channels, now) {
  const keys = new Map(author.links.map(link => [urlKey(link.url), link.url]));
  let sources = author.sourceDescriptions;
  const next = channels.map(channel => {
    if (!channel.authorIds.includes(author.id)) return channel;
    const leaving = channel.links.filter(link => keys.has(urlKey(link.url)));
    if (!leaving.length) return channel;
    if (leaving.length === channel.links.length)
      throw new EditProblem(`У проєкту «${channel.name}» не лишиться жодного посилання: залиште йому хоча б одне.`);
    const urls = new Set(leaving.map(link => link.url));
    for (const source of channel.sourceDescriptions.filter(item => urls.has(item.url))) {
      const url = keys.get(urlKey(source.url));
      if (!sources.some(item => item.url === url && item.language === source.language)) sources = [...sources, { ...source, url }];
    }
    return {
      ...channel,
      links: channel.links.filter(link => !urls.has(link.url)),
      sourceDescriptions: channel.sourceDescriptions.filter(source => !urls.has(source.url)),
      updatedAt: now,
    };
  });
  return { author: sources === author.sourceDescriptions ? author : { ...author, sourceDescriptions: sources }, channels: next };
}

function freeAuthorSlug(authors, name) {
  const base = slugify(name) || 'avtor';
  const taken = new Set(authors.map(author => author.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

function checked(channels, nextChannels, authors, nextAuthors, tagGroups, message) {
  const problems = newProblems(channels, nextChannels, tagGroups, authors, nextAuthors);
  if (problems.length) throw new EditProblem(message, { problems });
}

/**
 * Adds an author from the form. With `from` (a project's id) the author is made from that project: the project gets
 * the author, and the links kept in the author's form move from the project to the author.
 */
export function createAuthor(authors, channels, form, { tagGroups, now = kyivNow(), makeId = () => `au-${randomBytes(4).toString('hex')}` }) {
  let id = makeId();
  while (authors.some(author => author.id === id)) id = makeId();
  let author = authorFromForm(form, { ...emptyAuthor(), id, createdAt: now, updatedAt: now }, { now });
  if (!author.name) throw new EditProblem('Вкажіть імʼя автора.');
  if (!text(form.get('slug'))) author.slug = freeAuthorSlug(authors, author.name);
  let nextChannels = channels;
  const from = text(form.get('from'));
  if (from) {
    const index = channels.findIndex(channel => channel.id === from);
    if (index < 0) throw new EditProblem('Проєкт, з якого створюється автор, не знайдено.', { status: 404 });
    const project = channels[index];
    nextChannels = channels.with(index, { ...project, authorIds: [...project.authorIds, id], updatedAt: now });
  }
  ({ author, channels: nextChannels } = moveSharedLinks(author, nextChannels, now));
  const nextAuthors = [...authors, author];
  checked(channels, nextChannels, authors, nextAuthors, tagGroups, 'Автора не додано: виправте помилки.');
  return { authors: nextAuthors, channels: nextChannels, author, changed: true, channelsChanged: nextChannels.some((channel, i) => channel !== channels[i]) };
}

/** Saves the form over an author. Like updateChannel: 404, 409 for a changed record, 422 for broken rules. */
export function updateAuthor(authors, channels, form, { tagGroups, now = kyivNow() }) {
  const index = authors.findIndex(author => author.id === form.get('id'));
  if (index < 0) throw new EditProblem('Автора не знайдено: можливо, його вже видалили з файла.', { status: 404 });
  const original = authors[index];
  if (form.get('version') !== recordVersion(original))
    throw new EditProblem('Запис змінився після того, як ви відкрили форму (в іншій вкладці чи у файлі). Відкрийте його знову й повторіть зміни.', { status: 409 });
  let author = authorFromForm(form, original, { now });
  let nextChannels;
  ({ author, channels: nextChannels } = moveSharedLinks(author, channels, now));
  const channelsChanged = nextChannels.some((channel, i) => channel !== channels[i]);
  if (withoutStamp(author) === withoutStamp(original) && !channelsChanged) return { authors, channels, author: original, changed: false, channelsChanged: false };
  author = { ...author, updatedAt: now };
  const nextAuthors = authors.with(index, author);
  checked(channels, nextChannels, authors, nextAuthors, tagGroups, 'Зміни не збережено: виправте помилки.');
  return { authors: nextAuthors, channels: channelsChanged ? nextChannels : channels, author, changed: true, channelsChanged };
}

/** Removes an author no project names any more. */
export function deleteAuthor(authors, channels, form) {
  const author = authors.find(item => item.id === form.get('id'));
  if (!author) throw new EditProblem('Автора не знайдено.', { status: 404 });
  if (form.get('version') !== recordVersion(author)) throw new EditProblem('Запис змінився після того, як ви відкрили форму.', { status: 409 });
  const projects = channels.filter(channel => channel.authorIds.includes(author.id));
  if (projects.length)
    throw new EditProblem(`Спершу відʼєднайте автора від проєктів: ${projects.map(channel => `«${channel.name}»`).join(', ')}.`);
  return { authors: authors.filter(item => item !== author), author, changed: true };
}

/** The authors' file; none yet is an empty list. */
export async function readAuthors(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}
