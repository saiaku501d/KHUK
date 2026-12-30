// Editing a channel from a form of the local panel (scripts/editor-panel.mjs): reading the form into a record,
// checking the whole catalog with the same rules as the build, and writing the file. No HTTP or HTML here.
import { createHash } from 'node:crypto';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { isForeignPlatform, isKnownPlatform, platformFromUrl, platformName, sortLinks } from '../../src/lib/platforms.ts';
import { depictedOrder, interactionOrder, levelOrder, linkRoles, maxLevelOrder, namedSolo } from '../../src/lib/channels.ts';
import { validateChannels } from '../validate-data.mjs';
import { channelId, parseTimestamp, slugify, urlHandle, urlKey } from './sheet-import.mjs';
import { descriptionLanguages, detectLanguage } from '../../src/lib/descriptions.ts';
import { sortCategories } from '../../src/lib/categories.ts';
import { corners } from '../../src/lib/corners.ts';
import { activities, categoryOrder, kinds, origins, sourcesValues, styles, storedOrigin, withoutImplied } from '../../src/lib/classification.ts';

export const levels = levelOrder;
export const explicitnessValues = ['full', 'partial'];
export const paywallValues = ['partial', 'full'];
export const depictedValues = depictedOrder;
export const interactionValues = interactionOrder;

/** The order of a record's fields in channels.json; fields the panel does not know stay after them. */
export const channelFields = [
  'id', 'slug', 'name', 'aliases', 'authorIds', 'links', 'categories', 'kinds', 'origin', 'sources', 'ai', 'styles', 'selfDepicted', 'activities', 'commissionsUrl',
  'explicitness', 'paywall', 'level', 'maxLevel', 'depicted', 'interactions', 'tags', 'comment', 'description', 'sourceDescriptions', 'cover', 'coverNsfw', 'inactive', 'verified', 'notInCorners', 'inRussian', 'submittedAt', 'updatedAt',
];

/** A mistake the person can fix in the form: shown on the same page, with what was entered kept. */
export class EditProblem extends Error {
  constructor(message, { status = 422, problems = [], twin = null, candidate = null } = {}) {
    super(message);
    this.status = status;
    this.problems = problems;
    /** The channel that already has the address of a new one. */
    this.twin = twin;
    /** The candidate that has it (scripts/lib/candidates.mjs). */
    this.candidate = candidate;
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

export const text = value => {
  const trimmed = String(value ?? '').replace(/\r\n?/g, '\n').trim();
  return trimmed === '' ? null : trimmed;
};
/** A whole number from a field: nothing for an empty one; what was typed for anything else, so the check names it. */
const whole = value => {
  const raw = String(value ?? '').replace(/[\s\u00a0]/g, '');
  if (raw === '') return undefined;
  return /^\d+$/.test(raw) ? Number(raw) : raw;
};
/** Names typed with commas between them, each once. */
export const namesFromText = value => [...new Set(String(value ?? '').split(',').map(name => name.trim()).filter(Boolean))];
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
    if (isForeignPlatform(link.platform)) link.role = 'foreign';
    else if (role && Object.hasOwn(linkRoles, role)) link.role = role;
    const level = text(field('level'));
    if (level && levelOrder.includes(level)) link.level = level;
    if (field('private') === '1') link.private = true;
    if (field('skipVideos') === '1' && link.platform === 'youtube') link.skipVideos = true;
    const subscribers = { below: whole(field('below')), count: whole(field('count')) };
    if (Number.isInteger(subscribers.count)) delete subscribers.below;
    const checkedAt = text(field('checkedAt'));
    if (checkedAt) subscribers.checkedAt = checkedAt;
    for (const key of Object.keys(subscribers)) if (subscribers[key] === undefined) delete subscribers[key];
    if (Object.keys(subscribers).length) link.subscribers = subscribers;
    // Looked up on the day of the change unless said otherwise (keepTimes knows what was stored).
    const lastPost = text(field('lastPost'));
    if (lastPost) link.lastPost = { date: lastPost, checkedAt: text(field('lastPostChecked')) ?? '' };
    if (field('inactive') === '1') {
      const note = text(field('inactiveNote'));
      link.inactive = { since: text(field('inactiveSince')) ?? '', ...(note ? { note } : {}) };
    }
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

/**
 * A date field shows only the day: a stored time of the same day stays, so an untouched form changes nothing. A new
 * day of the last post was looked up today, unless the day of the check was changed as well. A link marked «не працює»
 * without a day does not work since today.
 */
export function keepTimes(links, before, now = kyivNow()) {
  return links.map(link => {
    const old = before.find(item => item.url === link.url);
    const post = link.lastPost;
    if (!post || (post.checkedAt && (post.date === old?.lastPost?.date || post.checkedAt !== old?.lastPost?.checkedAt))) return link;
    return { ...link, lastPost: { ...post, checkedAt: now.slice(0, 10) } };
  }).map(link => (link.inactive && !link.inactive.since ? { ...link, inactive: { ...link.inactive, since: now.slice(0, 10) } } : link)).map(link => {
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
  // Categories are a closed list (src/lib/classification.ts), stored in its order whatever order they were ticked in.
  const categories = sortCategories(chosen(form, 'categories', categoryOrder));
  const one = (name, allowed) => allowed.includes(form.get(name)) ? form.get(name) : null;
  const inactive = form.get('inactive') === '1'
    // Since the last activity; when that is unknown, since the record was changed (docs/decisions.md).
    ? { since: text(form.get('inactiveSince')) ?? now.slice(0, 10), note: text(form.get('inactiveNote')) ?? undefined }
    : undefined;
  if (inactive && inactive.note === undefined) delete inactive.note;
  if (inactive && original.inactive?.since?.startsWith(inactive.since)) inactive.since = original.inactive.since;
  const cover = text(form.get('cover'));
  // The authors kept ticked, then the one chosen to add; their order is the order they were added in.
  const authorIds = [...form.getAll('authorIds'), text(form.get('authorAdd'))].filter(Boolean)
    .filter((id, index, list) => list.indexOf(id) === index);
  const next = {
    ...original,
    slug: text(form.get('slug')) ?? original.slug,
    name: text(form.get('name')) ?? '',
    aliases: namesFromText(form.get('aliases')).filter(name => name !== text(form.get('name'))),
    authorIds,
    links: keepTimes(linksFromForm(form), original.links ?? [], now),
    categories,
    kinds: chosen(form, 'kinds', kinds),
    origin: storedOrigin(chosen(form, 'origin', origins)),
    sources: one('sources', sourcesValues),
    ai: form.get('ai') === '1',
    styles: chosen(form, 'styles', styles),
    selfDepicted: form.get('selfDepicted') === '1',
    activities: chosen(form, 'activities', activities),
    commissionsUrl: text(form.get('commissionsUrl')) ?? undefined,
    explicitness: explicitnessValues.includes(explicitness) ? explicitness : null,
    paywall: one('paywall', paywallValues) ?? undefined,
    level: levels.includes(level) ? level : null,
    maxLevel: one('maxLevel', maxLevelOrder) ?? undefined,
    depicted: chosen(form, 'depicted', depictedValues),
    interactions: chosen(form, 'interactions', interactionValues),
    tags: chosen(form, 'tags', dictionary),
    comment: text(form.get('comment')),
    description: text(form.get('description')),
    sourceDescriptions: sourceDescriptionsFromForm(form, now),
    cover,
    coverNsfw: form.get('coverNsfw') === '1',
    inactive,
    verified: form.get('verified') === '1',
    notInCorners: chosen(form, 'notInCorners', corners.map(corner => corner.id)),
    inRussian: form.get('inRussian') === '1' || undefined,
  };
  return settled(next);
}

/** A record as the data keeps it: no empty fields, nothing said twice, the fields in their order. */
export function settled(record) {
  const next = { ...record };
  if (!next.inactive) delete next.inactive;
  if (!next.paywall) delete next.paywall;
  if (!next.notInCorners?.length) delete next.notInCorners;
  if (!next.inRussian) delete next.inRussian;
  if (!next.commissionsUrl || !next.activities.includes('commissions')) delete next.commissionsUrl;
  // Nothing goes beyond «explicit»: when it prevails, the boldest is the same (maxLevelOf).
  if (!next.maxLevel || next.level === 'explicit' && next.maxLevel === 'explicit') delete next.maxLevel;
  // Nothing explicit is shown, so there is no share of it; «partial» stays for the check: «the boldest» may be forgotten.
  if (next.level === 'none' && next.explicitness === 'full') next.explicitness = null;
  if (!next.aliases?.length) delete next.aliases;
  next.interactions = namedSolo(next.interactions, next.depicted);
  // A resource level equal to the project's says nothing: «as the project».
  next.links = next.links.map(link => {
    if (link.level !== next.level) return link;
    const { level, ...rest } = link;
    return rest;
  });
  // The form shows what the categories mean as chosen; that is not stored (docs/classification.md).
  return ordered(withoutImplied(next));
}

function ordered(record) {
  const known = channelFields.filter(key => Object.hasOwn(record, key)).map(key => [key, record[key]]);
  const rest = Object.entries(record).filter(([key]) => !channelFields.includes(key));
  return Object.fromEntries([...known, ...rest]);
}

const withoutStamp = ({ updatedAt, ...rest }) => JSON.stringify(rest);

/**
 * Problems the edit brings: those of the new catalog that the old one did not have. `authors` are the authors before
 * and after the edit (the same list when only projects change).
 */
export function newProblems(before, after, tagGroups, authors = [], authorsAfter = authors) {
  const old = new Set(validateChannels(before, tagGroups, authors));
  return validateChannels(after, tagGroups, authorsAfter).filter(line => !old.has(line));
}

/**
 * Saves the form over a channel of the list. Returns the new list and the record, or throws EditProblem: the record
 * was changed since the form was opened (409), or the result breaks a rule of the data (422).
 * `updatedAt` changes only when something in the record did.
 */
export function updateChannel(list, form, { tagGroups, authors = [], now = kyivNow() }) {
  const id = form.get('id');
  const index = list.findIndex(channel => channel.id === id);
  if (index < 0) throw new EditProblem('Проєкт не знайдено: можливо, його вже видалили з файла.', { status: 404 });
  const original = list[index];
  if (form.get('version') !== recordVersion(original))
    throw new EditProblem('Запис змінився після того, як ви відкрили форму (в іншій вкладці чи у файлі). Відкрийте його знову й повторіть зміни.', { status: 409 });
  return replaceChannel(list, index, channelFromForm(form, original, { tagGroups, now }), { tagGroups, authors, now });
}

/** Puts the changed record in the place of the one at `index`: checked with the whole catalog, `updatedAt` set. */
export function replaceChannel(list, index, record, { tagGroups, authors = [], now = kyivNow() }) {
  const original = list[index];
  let channel = record;
  if (withoutStamp(channel) === withoutStamp(original)) return { list, channel: original, changed: false };
  channel = { ...channel, updatedAt: now };
  const next = list.with(index, channel);
  const problems = newProblems(list, next, tagGroups, authors);
  if (problems.length) throw new EditProblem('Зміни не збережено: виправте помилки.', { problems });
  return { list: next, channel, changed: true };
}

/** A free address for a new channel: from the name, else from the main link's name, with «-2», «-3»… if taken. */
export function freeSlug(list, name, url) {
  const base = slugify(name) || slugify(urlHandle(url)) || 'proiekt';
  const taken = new Set(list.map(channel => channel.slug));
  let slug = base;
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  return slug;
}

/** A new project before anything is known of it. */
export const emptyChannel = () => channelFromForm(new URLSearchParams({ verified: '1' }), { id: '', slug: '' }, { tagGroups: [] });

/** Adds a channel from the form of a new one. The same address in another channel is refused. */
export function createChannel(list, form, { tagGroups, authors = [], now = kyivNow() }) {
  const links = linksFromForm(form);
  if (!links.length) throw new EditProblem('Додайте хоча б одне посилання на проєкт.');
  const keys = new Set(links.map(link => urlKey(link.url)));
  const twin = list.find(channel => channel.links.some(link => keys.has(urlKey(link.url))));
  if (twin) throw new EditProblem(`Таке посилання вже є в проєкті «${twin.name}».`, { status: 409, twin });
  const id = freeId(list, links[0].url);
  const draft = { id, slug: '', name: '', authorIds: [], submittedAt: now, updatedAt: now };
  const channel = channelFromForm(form, draft, { tagGroups, now });
  if (!text(form.get('slug'))) channel.slug = freeSlug(list, channel.name, links[0].url);
  const next = [...list, channel];
  const problems = newProblems(list, next, tagGroups, authors);
  if (problems.length) throw new EditProblem('Проєкт не додано: виправте помилки.', { problems });
  return { list: next, channel, changed: true };
}

/** A new id for a project from its main address, not taken by another one. */
function freeId(list, url) {
  let id = channelId(url);
  for (let n = 2; list.some(channel => channel.id === id); n++) id = channelId(`${url}#${n}`);
  return id;
}

/**
 * «Винести в окремий проєкт»: the links ticked in the form (`move`, their addresses) leave the project for a new one
 * named in the form, with their descriptions. The new project takes the classification of the old one (categories,
 * level, tags, authors, cover…) to be corrected afterwards; its own description and comment start empty. It keeps the
 * date the old one entered the catalog. Both records are changed now.
 */
export function splitChannel(list, form, { tagGroups, authors = [], now = kyivNow() }) {
  const index = list.findIndex(channel => channel.id === form.get('id'));
  if (index < 0) throw new EditProblem('Проєкт не знайдено: можливо, його вже видалили з файла.', { status: 404 });
  const original = list[index];
  if (form.get('version') !== recordVersion(original))
    throw new EditProblem('Запис змінився після того, як ви відкрили форму. Відкрийте його знову.', { status: 409 });
  const moving = new Set(form.getAll('move'));
  const moved = original.links.filter(link => moving.has(link.url));
  const kept = original.links.filter(link => !moving.has(link.url));
  if (!moved.length) throw new EditProblem('Позначте посилання, які переходять до нового проєкту.');
  if (!kept.length) throw new EditProblem('У старого проєкту має лишитися хоча б одне посилання.');
  const name = text(form.get('name'));
  if (!name) throw new EditProblem('Назвіть новий проєкт.');
  const movedUrls = new Set(moved.map(link => link.url));
  const slug = text(form.get('slug')) ?? freeSlug(list, name, moved[0].url);
  const created = ordered({
    ...original,
    id: freeId(list, moved[0].url),
    slug,
    name,
    links: moved,
    description: null,
    sourceDescriptions: original.sourceDescriptions.filter(source => movedUrls.has(source.url)),
    comment: null,
    inactive: undefined,
    updatedAt: now,
  });
  delete created.inactive;
  // Other names are the old project's.
  delete created.aliases;
  const rest = ordered({
    ...original,
    links: kept,
    sourceDescriptions: original.sourceDescriptions.filter(source => !movedUrls.has(source.url)),
    updatedAt: now,
  });
  const next = [...list.with(index, rest), created];
  const problems = newProblems(list, next, tagGroups, authors);
  if (problems.length) throw new EditProblem('Проєкт не розділено: виправте помилки.', { problems });
  return { list: next, channel: created, original: rest, changed: true };
}

/**
 * Deletes a project. With `moveTo` (another project's id) its links and their descriptions first go to that project:
 * the way to undo «Винести в окремий проєкт». Links the other project already has are dropped, and a resource level
 * that is not milder than the other project's level is dropped too. The other project is changed now.
 */
export function deleteChannel(list, form, { tagGroups, authors = [], now = kyivNow() }) {
  const index = list.findIndex(channel => channel.id === form.get('id'));
  if (index < 0) throw new EditProblem('Проєкт не знайдено: можливо, його вже видалили з файла.', { status: 404 });
  const original = list[index];
  if (form.get('version') !== recordVersion(original))
    throw new EditProblem('Запис змінився після того, як ви відкрили форму. Відкрийте його знову.', { status: 409 });
  if (form.get('confirm') !== '1') throw new EditProblem('Підтвердьте видалення: позначте «Так, видалити».');
  let next = list.toSpliced(index, 1);
  let target = null;
  const moveTo = text(form.get('moveTo'));
  if (moveTo) {
    const targetIndex = next.findIndex(channel => channel.id === moveTo);
    if (targetIndex < 0) throw new EditProblem('Проєкт, до якого переносяться посилання, не знайдено.');
    const receiver = next[targetIndex];
    const has = new Set(receiver.links.map(link => urlKey(link.url)));
    const rank = level => levelOrder.indexOf(level);
    const moved = original.links.filter(link => !has.has(urlKey(link.url))).map(link => {
      if (link.level === undefined || (receiver.level && rank(link.level) < rank(receiver.level))) return link;
      const { level, ...rest } = link;
      return rest;
    });
    const movedUrls = new Set(moved.map(link => link.url));
    target = ordered({
      ...receiver,
      links: sortLinks([...receiver.links, ...moved]),
      sourceDescriptions: [...receiver.sourceDescriptions, ...original.sourceDescriptions.filter(source => movedUrls.has(source.url))],
      updatedAt: now,
    });
    next = next.with(targetIndex, target);
  }
  const problems = newProblems(list, next, tagGroups, authors);
  if (problems.length) throw new EditProblem('Проєкт не видалено: виправте помилки.', { problems });
  return { list: next, channel: original, target, changed: true };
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

/**
 * Writes what a long script made of the records (`before` → `next`), keeping what the panel changed in the file
 * meanwhile: such a record stays as the editor left it. Returns the names of those.
 */
export async function writeRefreshed(file, before, next) {
  const [was, made] = [before, next].map(list => new Map(list.map(record => [record.id, record])));
  const kept = [];
  const list = (await readChannels(file)).map(record => {
    if (JSON.stringify(record) === JSON.stringify(was.get(record.id))) return made.get(record.id) ?? record;
    kept.push(record.name);
    return record;
  });
  await writeChannels(file, list);
  return kept;
}
