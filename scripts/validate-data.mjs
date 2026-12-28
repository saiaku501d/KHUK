// Checks src/data/channels.json (projects) and src/data/authors.json before the build (npm run build runs it first) and
// on its own: npm run validate:data.
import { readFile } from 'node:fs/promises';
import { isForeignPlatform, isKnownPlatform, platformFromUrl, sortLinks } from '../src/lib/platforms.ts';
import { descriptionLanguages, descriptionLimit } from '../src/lib/descriptions.ts';
import { sortCategories } from '../src/lib/categories.ts';
import { isOwn } from '../src/lib/activity.ts';
import { depictedOrder, interactionOrder, levelOrder, linkRoles, maxLevelOrder } from '../src/lib/channels.ts';
import { corners } from '../src/lib/corners.ts';
import { danbooruIssue, linkIssue, russianHost } from '../src/lib/link-policy.ts';
import { authorTypes } from '../src/lib/authors.ts';
import { activities, categoryOrder, classificationProblems, kinds, origins, sourcesValues, styles } from '../src/lib/classification.ts';
import { urlKey } from './lib/sheet-import.mjs';
import { maintenanceProblems } from '../src/lib/maintenance.ts';
import { materialsProblems, removedProblems } from '../src/lib/materials.ts';
import { historyProblems } from './lib/edit-history.mjs';
import { isMain } from './lib/is-main.mjs';

const file = new URL('../src/data/channels.json', import.meta.url);
const channels = JSON.parse(await readFile(file, 'utf8'));
const tagGroups = JSON.parse(await readFile(new URL('../src/data/tags.json', import.meta.url), 'utf8'));
const authorsData = JSON.parse(await readFile(new URL('../src/data/authors.json', import.meta.url), 'utf8'));

const maintenance = JSON.parse(await readFile(new URL('../src/data/maintenance.json', import.meta.url), 'utf8'));
const materials = JSON.parse(await readFile(new URL('../src/data/materials.json', import.meta.url), 'utf8'));
const removedMaterials = JSON.parse(await readFile(new URL('../src/data/materials-removed.json', import.meta.url), 'utf8'));

const isUrl = value => typeof value === 'string' && /^https?:$/.test(URL.parse(value)?.protocol ?? '');
// An image: an https address, or a local cover kept in public/covers/ (scripts/lib/covers.mjs), uploaded to R2 later.
const isImage = value => (isUrl(value) && value.startsWith('https://')) || /^\/covers\/[a-z0-9][a-z0-9_-]*\.(jpg|png|webp|gif)$/.test(value);
const isDate = value => value === null || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));
const isText = value => value === null || (typeof value === 'string' && value.trim() !== '');
const strings = value => Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim() !== '');

/**
 * The links of a project or an author: addresses, platforms, the display order, subscribers, roles. `level` is the
 * project's level; an author's links have no level of their own (`level: false`).
 */
function checkLinks(links, problem, { level }) {
  if (!Array.isArray(links)) return problem('links: має бути списком');
  links.forEach((link, i) => {
    const at = `links[${i}]`;
    if (!isUrl(link?.url)) return problem(`${at}: «${link?.url}» не є адресою http(s)`);
    if (russianHost(link.url)) problem(`${at}: ${link.url} — російський ресурс, такі посилання каталог не публікує`);
    if (!isKnownPlatform(link.platform)) problem(`${at}: невідома платформа «${link.platform}»`);
    else if (!['website', 'other'].includes(link.platform) && platformFromUrl(link.url) !== link.platform)
      problem(`${at}: адреса ${link.url} не з платформи «${link.platform}»`);
    if (link.label !== undefined && !isText(link.label)) problem(`${at}.label: непорожній рядок`);
    if (link.role !== undefined && !Object.hasOwn(linkRoles, link.role)) problem(`${at}.role: ${Object.keys(linkRoles).join(', ')} або без ролі`);
    if (danbooruIssue(link.url)) problem(`${at}: ${danbooruIssue(link.url)}`);
    if (isForeignPlatform(platformFromUrl(link.url)) && link.role !== 'foreign') problem(`${at}.role: «${link.platform}» — завжди неофіційний ресурс (foreign)`);
    // Nothing is said of a page others keep but its address and name.
    if (link.role === 'foreign') for (const key of ['level', 'private', 'skipVideos', 'subscribers', 'lastPost'])
      if (link[key] !== undefined) problem(`${at}.${key}: не для неофіційного ресурсу`);
    // A resource's own level is milder than the project's: the project's level is its most explicit resource.
    if (link.level !== undefined) {
      if (level === false) problem(`${at}.level: рівень мають лише ресурси проєкту`);
      else if (!levelOrder.includes(link.level)) problem(`${at}.level: ${levelOrder.join(', ')} або як у проєкту`);
      else if (link.level === level) problem(`${at}.level: збігається з рівнем проєкту — не потрібен`);
      else if (level && levelOrder.indexOf(link.level) > levelOrder.indexOf(level))
        problem(`${at}.level: відвертіший за рівень проєкту «${level}» — рівень проєкту має бути найвідвертішим`);
    }
    if (link.private !== undefined && link.private !== true) problem(`${at}.private: true або без поля`);
    if (link.skipVideos !== undefined && (link.skipVideos !== true || link.platform !== 'youtube')) problem(`${at}.skipVideos: true (лише для YouTube) або без поля`);
    const subs = link.subscribers;
    if (subs !== undefined) {
      const positive = value => value === undefined || (Number.isInteger(value) && value > 0);
      if (typeof subs !== 'object' || subs === null || !positive(subs.below) || !positive(subs.count) || (!subs.below && !subs.count))
        problem(`${at}.subscribers: below і/або count — додатні цілі`);
      if (subs?.checkedAt !== undefined && !isDate(subs.checkedAt)) problem(`${at}.subscribers.checkedAt: дата ISO`);
    }
    if (link.inactive !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(link.inactive?.since ?? '') || !isDate(link.inactive.since)) problem(`${at}.inactive.since: дата YYYY-MM-DD`);
      if (link.inactive?.note !== undefined && (link.inactive.note === null || !isText(link.inactive.note))) problem(`${at}.inactive.note: непорожній рядок`);
    }
    if (link.lastPost !== undefined) {
      const { date, checkedAt } = link.lastPost ?? {};
      if (![date, checkedAt].every(day => /^\d{4}-\d{2}-\d{2}$/.test(day ?? '') && isDate(day))) problem(`${at}.lastPost: date і checkedAt — дати YYYY-MM-DD`);
      else if (date > checkedAt) problem(`${at}.lastPost: допис пізніший за перевірку`);
    }
  });
  const urls = links.map(link => link?.url);
  if (new Set(urls).size !== urls.length) problem('links: однакова адреса двічі');
  if (sortLinks(links).some((link, i) => link !== links[i])) problem('links: не в порядку виводу (див. platforms.ts)');
}

/** The catalog's own description and those from the record's resources (each belongs to one of its links). */
function checkDescriptions(record, problem, whose) {
  if (!isText(record.description)) problem('description: рядок або null');
  else if (record.description?.length > descriptionLimit) problem(`description: довше за ${descriptionLimit} знаків`);
  if (!Array.isArray(record.sourceDescriptions)) return problem('sourceDescriptions: має бути списком');
  const own = new Set((Array.isArray(record.links) ? record.links : []).map(link => link?.url));
  const seenSources = new Set();
  record.sourceDescriptions.forEach((source, i) => {
    const at = `sourceDescriptions[${i}]`;
    if (typeof source !== 'object' || source === null) return problem(`${at}: має бути об’єктом`);
    // A description belongs to one of the record's own links: that is its source and its tab.
    if (!own.has(source.url)) problem(`${at}.url: «${source.url}» — не посилання ${whose}`);
    if (!Object.hasOwn(descriptionLanguages, source.language ?? '')) problem(`${at}.language: ${Object.keys(descriptionLanguages).join(', ')}`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(source.observedOn ?? '') || Number.isNaN(Date.parse(source.observedOn))) problem(`${at}.observedOn: дата YYYY-MM-DD`);
    if (typeof source.text !== 'string' || !source.text.trim()) problem(`${at}.text: непорожній текст`);
    else if (source.text.length > descriptionLimit) problem(`${at}.text: довше за ${descriptionLimit} знаків`);
    const key = `${source.url} ${source.language}`;
    if (seenSources.has(key)) problem(`${at}: другий опис того самого посилання тією самою мовою`);
    seenSources.add(key);
  });
}

/** Problems of the authors, each a line «authors #index slug: what». */
function validateAuthors(authors, problems) {
  if (!Array.isArray(authors)) return problems.push('authors.json: має бути масивом');
  // The name too: the catalog's filter tells authors apart by it.
  const seen = { id: new Map(), slug: new Map(), name: new Map() };
  authors.forEach((author, index) => {
    const where = `authors #${index} ${author?.slug ?? author?.id ?? ''}`.trim();
    const problem = text => problems.push(`${where}: ${text}`);
    if (typeof author !== 'object' || author === null) return problem('запис має бути об’єктом');
    if (!/^au-[0-9a-f]{8}$/.test(author.id ?? '')) problem(`id «${author.id}» не схожий на au-xxxxxxxx`);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(author.slug ?? '')) problem(`slug «${author.slug}»: лише a–z, 0–9 і дефіси`);
    for (const key of ['id', 'slug', 'name']) {
      if (seen[key].has(author[key])) problem(`${key} «${author[key]}» уже є в authors #${seen[key].get(author[key])}`);
      seen[key].set(author[key], index);
    }
    if (typeof author.name !== 'string' || !author.name.trim()) problem('немає імені');
    if (!strings(author.aliases)) problem('aliases: масив непорожніх рядків');
    if (!Object.hasOwn(authorTypes, author.type ?? '')) problem(`type: ${Object.keys(authorTypes).join(', ')}`);
    checkLinks(author.links, problem, { level: false });
    checkDescriptions(author, problem, 'цього автора');
    if (author.avatar !== null && !isImage(author.avatar)) problem('avatar: адреса https, /covers/… або null');
    if (author.kkhuiDeveloper !== null && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(author.kkhuiDeveloper ?? '')) problem('kkhuiDeveloper: slug розробника в KKHUI або null');
    for (const key of ['createdAt', 'updatedAt']) if (!isDate(author[key])) problem(`${key}: дата ISO або null`);
  });
}

/**
 * Problems of the data, each a line «where: what»: the projects (`list`), the authors and what binds them — every
 * address is in one place only, a project names only authors that exist. Exported for the tests and the panel.
 */
export function validateChannels(list, groups = tagGroups, authors = authorsData) {
  const problems = [];
  const tagNames = groups.flatMap(group => group.tags);
  const knownTags = new Set(tagNames);
  if (knownTags.size !== tagNames.length) problems.push('tags.json: тег у двох групах або двічі');
  if (!Array.isArray(list)) return ['channels.json: має бути масивом'];
  validateAuthors(authors, problems);
  const authorIds = new Set(Array.isArray(authors) ? authors.map(author => author?.id) : []);
  const seen = { id: new Map(), slug: new Map() };
  list.forEach((channel, index) => {
    const where = `#${index} ${channel?.slug ?? channel?.id ?? ''}`.trim();
    const problem = text => problems.push(`${where}: ${text}`);
    if (typeof channel !== 'object' || channel === null) return problem('запис має бути об’єктом');
    if (!/^ch-[0-9a-f]{8}$/.test(channel.id ?? '')) problem(`id «${channel.id}» не схожий на ch-xxxxxxxx`);
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(channel.slug ?? '')) problem(`slug «${channel.slug}»: лише a–z, 0–9 і дефіси`);
    for (const key of ['id', 'slug']) {
      if (seen[key].has(channel[key])) problem(`${key} «${channel[key]}» уже є в #${seen[key].get(channel[key])}`);
      seen[key].set(channel[key], index);
    }
    if (typeof channel.name !== 'string' || !channel.name.trim()) problem('немає назви');
    if (channel.aliases !== undefined && (!strings(channel.aliases) || !channel.aliases.length || new Set(channel.aliases).size !== channel.aliases.length))
      problem('aliases: непорожній список назв без повторів або без поля');
    if (Array.isArray(channel.links) && !channel.links.some(link => link && isOwn(link))) problem('links: хоча б одне власне посилання');
    checkLinks(channel.links, problem, { level: channel.level });
    if (!strings(channel.authorIds) || new Set(channel.authorIds).size !== channel.authorIds.length) problem('authorIds: список id авторів без повторів');
    else for (const id of channel.authorIds) if (!authorIds.has(id)) problem(`authorIds: автора «${id}» немає в authors.json`);
    if (!strings(channel.categories)) problem('categories: масив непорожніх рядків');
    else if (new Set(channel.categories).size !== channel.categories.length) problem('categories: категорія двічі');
    else if (channel.categories.some(category => !categoryOrder.includes(category)))
      problem(`categories: ${channel.categories.filter(category => !categoryOrder.includes(category)).map(category => `«${category}»`).join(', ')} — немає в src/lib/classification.ts`);
    else if (sortCategories(channel.categories).some((category, i) => category !== channel.categories[i]))
      problem('categories: не в порядку categoryOrder (див. src/lib/classification.ts)');
    if (channel.category !== undefined) problem('category: замінено списком categories');
    for (const key of ['subcategory', 'format']) if (channel[key] !== undefined) problem(`${key}: замінено (docs/classification.md)`);
    if (!isText(channel.comment)) problem('comment: рядок або null');
    // The axes of src/lib/classification.ts: lists in the order of their axis, single values or null, marks.
    const ordered = (value, allowed) => Array.isArray(value) && value.every(item => allowed.includes(item))
      && value.every((item, i) => i === 0 || allowed.indexOf(value[i - 1]) < allowed.indexOf(item));
    if (!ordered(channel.kinds, kinds)) problem(`kinds: ${kinds.join(', ')} без повторів і в цьому порядку`);
    if (!ordered(channel.activities, activities)) problem(`activities: ${activities.join(', ')} без повторів і в цьому порядку`);
    if (channel.commissionsUrl !== undefined) {
      const issue = typeof channel.commissionsUrl === 'string' ? linkIssue(channel.commissionsUrl) : 'потрібна адреса або без поля';
      if (issue) problem(`commissionsUrl: ${issue}`);
      if (!channel.activities?.includes?.('commissions')) problem('commissionsUrl: лише разом із діяльністю commissions');
    }
    if (![null, ...origins, 'both'].includes(channel.origin)) problem(`origin «${channel.origin}»: ${origins.join(', ')}, both або null`);
    if (![null, ...sourcesValues].includes(channel.sources)) problem(`sources «${channel.sources}»: ${sourcesValues.join(', ')} або null`);
    if (!ordered(channel.styles, styles)) problem(`styles: ${styles.join(', ')} без повторів і в цьому порядку`);
    if (channel.style !== undefined) problem('style: замінено списком styles («Суміш» — обидва стилі)');
    for (const key of ['ai', 'selfDepicted']) if (typeof channel[key] !== 'boolean') problem(`${key}: true або false`);
    if (Array.isArray(channel.categories) && Array.isArray(channel.kinds) && Array.isArray(channel.styles) && Array.isArray(channel.activities) && Array.isArray(channel.tags))
      for (const line of classificationProblems(channel)) problem(line);
    checkDescriptions(channel, problem, 'цього проєкту');
    if (!Array.isArray(channel.tags)) problem('tags: має бути списком');
    else channel.tags.forEach((tag, index) => {
      if (!knownTags.has(tag)) problem(`tags: «${tag}» немає в src/data/tags.json`);
      else if (channel.tags.indexOf(tag) !== index) problem(`tags: «${tag}» двічі`);
    });
    if (![null, 'full', 'partial'].includes(channel.explicitness)) problem(`explicitness «${channel.explicitness}»: full, partial або null`);
    if (channel.paywall !== undefined && !['partial', 'full'].includes(channel.paywall)) problem(`paywall «${channel.paywall}»: partial, full або без поля`);
    if (![null, ...levelOrder].includes(channel.level)) problem(`level «${channel.level}»: ${levelOrder.join(', ')} або null`);
    if (channel.level === 'none' && (channel.explicitness === 'full' || channel.explicitness && channel.maxLevel === undefined))
      problem('explicitness: за рівня «Без відвертого» частки немає; якщо відверте зрідка трапляється — «Частина вмісту» разом із «Найвідвертіше»');
    if (channel.maxLevel !== undefined) {
      if (!maxLevelOrder.includes(channel.maxLevel)) problem(`maxLevel «${channel.maxLevel}»: ${maxLevelOrder.join(', ')} або без поля`);
      else if (channel.level === 'explicit' && channel.maxLevel === 'explicit') problem('maxLevel: зайве — рівень уже найвідвертіший');
      else if (levelOrder.indexOf(channel.maxLevel) < levelOrder.indexOf(channel.level))
        problem('maxLevel: «Найвідвертіше» не може бути мʼякшим за рівень відвертості');
    }
    const subset = (value, allowed) => Array.isArray(value) && value.every(item => allowed.includes(item)) && new Set(value).size === value.length;
    if (!subset(channel.depicted, depictedOrder)) problem(`depicted: ${depictedOrder.join(', ')} без повторів`);
    if (!subset(channel.interactions, interactionOrder)) problem(`interactions: ${interactionOrder.join(', ')} без повторів`);
    if (channel.cover !== null && !isImage(channel.cover)) problem('cover: адреса https, /covers/… або null');
    if (typeof channel.coverNsfw !== 'boolean') problem('coverNsfw: true або false');
    if (channel.inactive !== undefined) {
      // The date is required: since the last activity, or since the record was changed when that is unknown.
      if (typeof channel.inactive !== 'object' || channel.inactive === null || !/^\d{4}-\d{2}-\d{2}/.test(channel.inactive.since ?? '') || Number.isNaN(Date.parse(channel.inactive.since)))
        problem('inactive.since: обов’язкова дата (YYYY-MM-DD)');
      if (channel.inactive?.note !== undefined && !isText(channel.inactive.note)) problem('inactive.note: непорожній рядок');
    }
    if (typeof channel.verified !== 'boolean') problem('verified: true або false');
    const off = channel.notInCorners;
    if (off !== undefined && (!Array.isArray(off) || !off.length || !subset(off, corners.map(corner => corner.id))))
      problem(`notInCorners: ${corners.map(corner => corner.id).join(', ')} без повторів або без поля`);
    if (channel.inRussian !== undefined && channel.inRussian !== true) problem('inRussian: true або без поля');
    for (const key of ['submittedAt', 'updatedAt']) if (!isDate(channel[key])) problem(`${key}: дата ISO або null`);
  });

  // One address, one place: a resource belongs either to a project or to an author, and to one of them only.
  const places = new Map();
  // Records are told apart by their place in the files, not by name: two projects may share one.
  const place = (links, record, name) => {
    for (const link of Array.isArray(links) ? links : []) {
      const key = urlKey(link?.url);
      if (!key) continue;
      const seen = places.get(key);
      if (seen && seen.record !== record) problems.push(`${name}: ${link.url} уже є в ${seen.name} — одна адреса має бути в одному місці`);
      else places.set(key, { record, name });
    }
  };
  if (Array.isArray(authors)) authors.forEach((author, i) => place(author?.links, `author ${i}`, `авторі «${author?.name}»`));
  list.forEach((channel, i) => place(channel?.links, `project ${i}`, `проєкті «${channel?.name}»`));
  return problems;
}

/** The dictionary explains every tag: the guide of the site and the panel's hints show it. */
export function validateTagGroups(groups) {
  return groups.flatMap(group => [
    ...group.tags.filter(tag => !group.descriptions?.[tag]?.trim()).map(tag => `tags.json: «${tag}» без пояснення (descriptions групи «${group.label}»)`),
    ...Object.keys(group.descriptions ?? {}).filter(tag => !group.tags.includes(tag)).map(tag => `tags.json: пояснення «${tag}» без тега в групі «${group.label}»`),
  ]);
}

if (isMain(import.meta.url)) {
  const known = { projects: channels.map(channel => channel.id), tags: tagGroups.flatMap(group => group.tags) };
  const problems = [...validateTagGroups(tagGroups), ...validateChannels(channels), ...await historyProblems(), ...maintenanceProblems(maintenance), 
    ...materialsProblems(materials, known), ...removedProblems(removedMaterials, materials, known)];
  if (problems.length) {
    console.error(`Дані з помилками (${problems.length}):\n${problems.map(line => `  - ${line}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Дані в порядку: ${channels.length} проєктів, ${authorsData.length} авторів, ${materials.length} матеріалів.`);
}
