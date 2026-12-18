// Editing a channel from a form of the local panel (scripts/editor-panel.mjs): reading the form into a record,
// checking the whole catalog with the same rules as the build, and writing the file. No HTTP or HTML here.
import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { isKnownPlatform, platformFromUrl, platformName, sortLinks } from '../../src/lib/platforms.ts';
import { linkRoles, resourceLevelOrder } from '../../src/lib/channels.ts';
import { validateChannels } from '../validate-data.mjs';
import { channelId, parseTimestamp, slugify, urlHandle, urlKey } from './sheet-import.mjs';
import { descriptionLanguages, detectLanguage } from '../../src/lib/descriptions.ts';
import { sortCategories } from '../../src/lib/categories.ts';

export const levels = ['light', 'erotic', 'explicit'];
export const explicitnessValues = ['full', 'partial'];
export const depictedValues = ['women', 'men', 'futa'];
export const interactionValues = ['solo', 'mf', 'mm', 'ff'];

/** The order of a record's fields in channels.json; fields the panel does not know stay after them. */
const fieldOrder = [
  'id', 'slug', 'name', 'links', 'categories', 'subcategory', 'explicitness', 'level', 'depicted', 'interactions', 'tags',
  'format', 'comment', 'description', 'sourceDescriptions', 'cover', 'coverNsfw', 'inactive', 'verified', 'submittedAt', 'updatedAt',
];

/** A mistake the person can fix in the form: shown on the same page, with what was entered kept. */
export class EditProblem extends Error {
  constructor(message, { status = 422, problems = [], twin = null } = {}) {
    super(message);
    this.status = status;
    this.problems = problems;
    /** The channel that already has the address of a new one. */
    this.twin = twin;
  }
}

/** A fingerprint of a record as it was when the form was opened: saving over someone else's change is refused. */
export const recordVersion = record => createHash('sha256').update(JSON.stringify(record)).digest('hex');

/** The current time in Kyiv as the data stores it: «2026-12-17T21:05:00+02:00». */
export function kyivNow(date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Kyiv', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).map(part => [part.type, part.value]));
  return parseTimestamp(`${parts.day}.${parts.month}.${parts.year} ${parts.hour}:${parts.minute}:${parts.second}`);
}

const text = value => {
  const trimmed = String(value ?? '').replace(/\r\n?/g, '\n').trim();
  return trimmed === '' ? null : trimmed;
};
/** A whole number from a field: nothing for an empty one; what was typed for anything else, so the check names it. */
const whole = value => {
  const raw = String(value ?? '').replace(/[\s\u00a0]/g, '');
  if (raw === '') return undefined;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
};
const chosen = (form, name, allowed) => {
  const picked = new Set(form.getAll(name));
  return allowed.filter(value => picked.has(value));
};

/** The links of the form: rows «link.N.*», empty ones skipped, the platform from the address unless chosen. */
export function linksFromForm(form) {
  const rows = new Set([...form.keys()].map(key => /^link\.(\d+)\./.exec(key)?.[1]).filter(Boolean));
  const links = [];
  for (const row of [...rows].sort((a, b) => a - b)) {
    const field = name => form.get(`link.${row}.${name}`);
    const url = text(field('url'));
    if (!url) continue;
    const picked = text(field('platform'));
    const link = { platform: picked && isKnownPlatform(picked) ? picked : platformFromUrl(url), url };
    // The name of the platform is the default caption (the panel fills it in): it is not stored.
    const label = text(field('label'));
    if (label && label !== platformName(link.platform)) link.label = label;
    const role = text(field('role'));
    if (role && Object.hasOwn(linkRoles, role)) link.role = role;
    const level = text(field('level'));
    if (level && resourceLevelOrder.includes(level)) link.level = level;
    const subscribers = { below: whole(field('below')), count: whole(field('count')) };
    const checkedAt = text(field('checkedAt'));
    if (checkedAt) subscribers.checkedAt = checkedAt;
    for (const key of Object.keys(subscribers)) if (subscribers[key] === undefined) delete subscribers[key];
    if (Object.keys(subscribers).length) link.subscribers = subscribers;
    links.push(link);
  }
  return sortLinks(links);
}

/**
 * Descriptions from the channel's resources: rows «source.N.*», those with an empty text dropped (that is how one is
 * removed). An unchosen language is guessed from the text, an empty date is the day of the change.
 */
export function sourceDescriptionsFromForm(form, now = kyivNow()) {
  const rows = new Set([...form.keys()].map(key => /^source\.(\d+)\./.exec(key)?.[1]).filter(Boolean));
  return [...rows].sort((a, b) => a - b).flatMap(row => {
    const field = name => form.get(`source.${row}.${name}`);
    const body = text(field('text'));
    if (!body) return [];
    const picked = field('language');
    const language = Object.hasOwn(descriptionLanguages, picked ?? '') ? picked : detectLanguage(body) || 'other';
    return [{ url: text(field('url')) ?? '', language, observedOn: text(field('observedOn')) ?? now.slice(0, 10), text: body }];
  });
}

/** A date field shows only the day: a stored time of the same day stays, so an untouched form changes nothing. */
function keepTimes(links, before) {
  return links.map(link => {
    const stored = before.find(item => item.url === link.url)?.subscribers?.checkedAt;
    const day = link.subscribers?.checkedAt;
    return day && stored?.startsWith(day) ? { ...link, subscribers: { ...link.subscribers, checkedAt: stored } } : link;
  });
}

/** The record the form describes, on top of the original (fields the form has no place for are kept). */
export function channelFromForm(form, original, { tagGroups, now = kyivNow() } = {}) {
  const dictionary = tagGroups.flatMap(group => group.tags);
  const level = form.get('level');
  const explicitness = form.get('explicitness');
  const picked = new Set([...form.getAll('format'), ...String(form.get('formatOther') ?? '').split(',')]
    .map(value => value.trim()).filter(Boolean));
  // The record's own order first (the form lists formats in its own order), then the new ones.
  const format = [...(original.format ?? []).filter(value => picked.has(value)), ...picked]
    .filter((value, index, list) => list.indexOf(value) === index);
  // Categories are stored in the order of categories.ts, whatever order they were ticked or typed in.
  const categories = sortCategories([...new Set([...form.getAll('categories'), ...String(form.get('categoriesOther') ?? '').split(',')]
    .map(value => value.trim()).filter(Boolean))]);
  const inactive = form.get('inactive') === '1'
    // Since the last activity; when that is unknown, since the record was changed (docs/decisions.md).
    ? { since: text(form.get('inactiveSince')) ?? now.slice(0, 10), note: text(form.get('inactiveNote')) ?? undefined }
    : undefined;
  if (inactive && inactive.note === undefined) delete inactive.note;
  if (inactive && original.inactive?.since?.startsWith(inactive.since)) inactive.since = original.inactive.since;
  const cover = text(form.get('cover'));
  const next = {
    ...original,
    slug: text(form.get('slug')) ?? original.slug,
    name: text(form.get('name')) ?? '',
    links: keepTimes(linksFromForm(form), original.links ?? []),
    categories,
    subcategory: text(form.get('subcategory')),
    explicitness: explicitnessValues.includes(explicitness) ? explicitness : null,
    level: levels.includes(level) ? level : null,
    depicted: chosen(form, 'depicted', depictedValues),
    interactions: chosen(form, 'interactions', interactionValues),
    tags: chosen(form, 'tags', dictionary),
    format,
    comment: text(form.get('comment')),
    description: text(form.get('description')),
    sourceDescriptions: sourceDescriptionsFromForm(form, now),
    cover,
    coverNsfw: form.get('coverNsfw') === '1',
    inactive,
    verified: form.get('verified') === '1',
  };
  if (!next.inactive) delete next.inactive;
  // A resource level equal to the project's says nothing: «as the project».
  next.links = next.links.map(link => {
    if (link.level !== next.level) return link;
    const { level, ...rest } = link;
    return rest;
  });
  return ordered(next);
}

function ordered(record) {
  const known = fieldOrder.filter(key => Object.hasOwn(record, key)).map(key => [key, record[key]]);
  const rest = Object.entries(record).filter(([key]) => !fieldOrder.includes(key));
  return Object.fromEntries([...known, ...rest]);
}

const withoutStamp = ({ updatedAt, ...rest }) => JSON.stringify(rest);

/** Problems the edit brings: those of the new catalog that the old one did not have. */
function newProblems(before, after, tagGroups) {
  const old = new Set(validateChannels(before, tagGroups));
  return validateChannels(after, tagGroups).filter(line => !old.has(line));
}

/**
 * Saves the form over a channel of the list. Returns the new list and the record, or throws EditProblem: the record
 * was changed since the form was opened (409), or the result breaks a rule of the data (422).
 * `updatedAt` changes only when something in the record did.
 */
export function updateChannel(list, form, { tagGroups, now = kyivNow() }) {
  const id = form.get('id');
  const index = list.findIndex(channel => channel.id === id);
  if (index < 0) throw new EditProblem('Канал не знайдено: можливо, його вже видалили з файла.', { status: 404 });
  const original = list[index];
  if (form.get('version') !== recordVersion(original))
    throw new EditProblem('Запис змінився після того, як ви відкрили форму (в іншій вкладці чи у файлі). Відкрийте його знову й повторіть зміни.', { status: 409 });
  let channel = channelFromForm(form, original, { tagGroups, now });
  if (withoutStamp(channel) === withoutStamp(original)) return { list, channel: original, changed: false };
  channel = { ...channel, updatedAt: now };
  const next = list.with(index, channel);
  const problems = newProblems(list, next, tagGroups);
  if (problems.length) throw new EditProblem('Зміни не збережено: виправте помилки.', { problems });
  return { list: next, channel, changed: true };
}

/** A free address for a new channel: from the name, else from the main link's name, with «-2», «-3»… if taken. */
export function freeSlug(list, name, url) {
  const base = slugify(name) || slugify(urlHandle(url)) || 'kanal';
  const taken = new Set(list.map(channel => channel.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** Adds a channel from the form of a new one. The same address in another channel is refused. */
export function createChannel(list, form, { tagGroups, now = kyivNow() }) {
  const links = linksFromForm(form);
  if (!links.length) throw new EditProblem('Додайте хоча б одне посилання на проєкт.');
  const keys = new Set(links.map(link => urlKey(link.url)));
  const twin = list.find(channel => channel.links.some(link => keys.has(urlKey(link.url))));
  if (twin) throw new EditProblem(`Таке посилання вже є в проєкті «${twin.name}».`, { status: 409, twin });
  let id = channelId(links[0].url);
  for (let n = 2; list.some(channel => channel.id === id); n++) id = channelId(`${links[0].url}#${n}`);
  const draft = { id, slug: '', name: '', submittedAt: now, updatedAt: now };
  const channel = channelFromForm(form, draft, { tagGroups, now });
  if (!text(form.get('slug'))) channel.slug = freeSlug(list, channel.name, links[0].url);
  const next = [...list, channel];
  const problems = newProblems(list, next, tagGroups);
  if (problems.length) throw new EditProblem('Канал не додано: виправте помилки.', { problems });
  return { list: next, channel, changed: true };
}

export async function readChannels(file) {
  return JSON.parse(await readFile(file, 'utf8'));
}

/** Writes the catalog in the format of the repository; a temporary file first, so a failure leaves the old one. */
export async function writeChannels(file, list) {
  const temporary = `${file}.tmp`;
  await writeFile(temporary, `${JSON.stringify(list, null, 2)}\n`);
  await rename(temporary, file);
}
