// Authors from the KKHUI catalog (docs/authors-and-projects.md, stage 4): an author with `kkhuiDeveloper` gets the
// developer's own resources, the descriptions taken from them and the names it does not have yet. What the catalog decides stays ours: projects,
// categories, levels, the author's name and type, links already kept (with their roles and labels). A resource one
// of the author's projects already has stays with the project (one address in one place); one that another project
// or author has is skipped and named in the report. No network or files here: scripts/sync-kkhui.mjs reads them.
import { authorTypes } from '../../src/lib/authors.ts';
import { platformFromUrl, platformName, sortLinks } from '../../src/lib/platforms.ts';
import { urlKey } from './sheet-import.mjs';

/** Where KKHUI keeps its developers: its own repository, read-only for this catalog. */
export const kkhuiDevelopersUrl = 'https://raw.githubusercontent.com/saiaku501d/KKHUI/main/src/data/developers.json';

// The link policy (AGENTS.md): no forum threads with downloads, no Russian resources, whatever KKHUI keeps.
const forbiddenHost = host => /(^|\.)(f95zone\.[a-z]+|ru|su|xn--p1ai|vk\.com|vk\.me|ok\.ru|dzen\.ru|yandex\.[a-z]+|mail\.ru)$/i.test(host);
/** Merch shops: the role «Продаж і замовлення»; other platforms say what they are by themselves. */
const salesPlatforms = new Set(['redbubble']);

/**
 * A KKHUI developer's link as one of ours, or the reason it is not taken. The address goes https; the platform is
 * ours, by the host; a label only tells apart two links of one platform («Twitter (NSFW)»), otherwise the platform's name says enough.
 */
export function kkhuiLink(link) {
  if (link?.public === false) return { skip: 'непублічне в KKHUI' };
  if (link?.inactive) return { skip: 'у KKHUI позначено неробочим' };
  const url = String(link?.url ?? '').trim().replace(/^http:\/\//i, 'https://');
  const address = URL.parse(url);
  if (!address || address.protocol !== 'https:') return { skip: 'не адреса https' };
  if (forbiddenHost(address.hostname.toLowerCase())) return { skip: 'не за політикою посилань каталогу' };
  const platform = platformFromUrl(url);
  const label = /\(([^)]+)\)\s*$/.exec(String(link.label ?? ''))?.[1]?.trim();
  return { link: { platform, url, ...(label ? { label: `${platformName(platform)} (${label})` } : {}), ...(salesPlatforms.has(platform) ? { role: 'sales' } : {}) } };
}

const descriptionLanguages = new Set(['uk', 'en', 'ru', 'other']);
const httpsKey = url => urlKey(String(url ?? '').trim().replace(/^http:\/\//i, 'https://'));

/**
 * The developer's descriptions (texts copied from its resources, as ours) for the author's links: KKHUI ties them to
 * a link's id, ours to the address. A text the record already has for that address and language stays as it is.
 * The same goes for the links of the author's projects: their texts are facts with their own dates, as those of
 * sync:telegram, so the project gets the ones it lacks without a new `updatedAt`.
 */
function descriptionsFor(record, links, developer) {
  const byKey = new Map(links.map(link => [urlKey(link.url), link.url]));
  const linkUrls = new Map((developer.links ?? []).map(link => [link.id, link.url]));
  const have = new Set(record.sourceDescriptions.map(item => `${urlKey(item.url)} ${item.language}`));
  const added = [];
  for (const source of developer.sourceDescriptions ?? []) {
    const url = byKey.get(httpsKey(linkUrls.get(source?.linkId)));
    const text = String(source?.text ?? '').trim();
    if (!url || !text || !/^\d{4}-\d{2}-\d{2}$/.test(source.observedOn ?? '')) continue;
    const language = descriptionLanguages.has(source.language) ? source.language : 'other';
    const key = `${urlKey(url)} ${language}`;
    if (have.has(key)) continue;
    have.add(key);
    added.push({ url, language, observedOn: source.observedOn, text });
  }
  return added;
}

const names = developer => [developer.name, ...(developer.aliases ?? []).map(alias => alias?.name ?? alias)]
  .map(name => String(name ?? '').trim()).filter(Boolean);

/**
 * The authors after the sync and what changed. `report` has an entry per author with `kkhuiDeveloper`: `added`
 * links, `aliases`, `descriptions` (and `projectDescriptions`, for the links of its projects), `skipped` links with the reason, `otherType` when KKHUI calls it otherwise, `avatar` — the developer's avatar when the author has none
 * (the script keeps the file), `missing` when KKHUI has no such developer. `candidates` are projects that share an
 * address with a KKHUI developer no author is linked to yet.
 */
export function syncAuthors(authors, channels, developers, { now }) {
  const bySlug = new Map(developers.map(developer => [developer.slug, developer]));
  const owners = new Map();
  for (const channel of channels) for (const link of channel.links) owners.set(urlKey(link.url), { project: channel });
  for (const author of authors) for (const link of author.links) owners.set(urlKey(link.url), { author });
  const report = [];
  let nextChannels = channels;
  const next = authors.map(author => {
    if (!author.kkhuiDeveloper) return author;
    const developer = bySlug.get(author.kkhuiDeveloper);
    if (!developer) {
      report.push({ author, missing: true, added: [], aliases: [], skipped: [] });
      return author;
    }
    const entry = { author, developer, added: [], aliases: [], descriptions: [], skipped: [], avatar: !author.avatar && developer.avatar ? developer.avatar : null };
    for (const source of developer.links ?? []) {
      const { link, skip } = kkhuiLink(source);
      if (skip) {
        entry.skipped.push({ url: source?.url, reason: skip });
        continue;
      }
      const owner = owners.get(urlKey(link.url));
      if (owner?.author === author) continue;
      if (owner?.project) {
        entry.skipped.push({ url: link.url, reason: owner.project.authorIds.includes(author.id)
          ? `уже в проєкті «${owner.project.name}»` : `уже в проєкті «${owner.project.name}» іншого автора` });
        continue;
      }
      if (owner?.author) {
        entry.skipped.push({ url: link.url, reason: `уже в автора «${owner.author.name}»` });
        continue;
      }
      owners.set(urlKey(link.url), { author });
      entry.added.push(link);
    }
    const known = new Set([author.name, ...author.aliases].map(name => name.toLowerCase()));
    for (const name of names(developer)) {
      if (known.has(name.toLowerCase())) continue;
      known.add(name.toLowerCase());
      entry.aliases.push(name);
    }
    const links = sortLinks([...author.links, ...entry.added]);
    entry.descriptions = descriptionsFor(author, links, developer);
    entry.projectDescriptions = [];
    nextChannels = nextChannels.map(channel => {
      if (!channel.authorIds.includes(author.id)) return channel;
      const added = descriptionsFor(channel, channel.links, developer);
      if (!added.length) return channel;
      entry.projectDescriptions.push(...added.map(item => ({ ...item, project: channel })));
      return { ...channel, sourceDescriptions: [...channel.sourceDescriptions, ...added] };
    });
    // The type is ours to decide: a different one in KKHUI is only named in the report.
    if (Object.hasOwn(authorTypes, developer.type) && developer.type !== author.type) entry.otherType = developer.type;
    report.push(entry);
    if (!entry.added.length && !entry.aliases.length && !entry.descriptions.length) return author;
    return {
      ...author,
      aliases: [...author.aliases, ...entry.aliases],
      links,
      sourceDescriptions: [...author.sourceDescriptions, ...entry.descriptions],
      updatedAt: now,
    };
  });
  const linked = new Set(authors.map(author => author.kkhuiDeveloper).filter(Boolean));
  const candidates = [];
  for (const developer of developers) {
    if (linked.has(developer.slug)) continue;
    const keys = new Set((developer.links ?? []).map(link => urlKey(String(link?.url ?? '').replace(/^http:\/\//i, 'https://'))));
    for (const channel of channels)
      if (channel.links.some(link => keys.has(urlKey(link.url)))) candidates.push({ project: channel, developer });
  }
  return { authors: next, channels: nextChannels, report, candidates };
}

/** The report as lines for the console. */
export function reportLines({ report, candidates }) {
  const lines = [];
  for (const entry of report) {
    const who = `«${entry.author.name}» (KKHUI: ${entry.author.kkhuiDeveloper})`;
    if (entry.missing) {
      lines.push(`✗ ${who}: такого розробника в KKHUI немає — перевірте slug.`);
      continue;
    }
    const news = entry.added.length || entry.aliases.length || entry.descriptions.length || entry.projectDescriptions.length;
    lines.push(news ? `✓ ${who}` : `· ${who}: нового немає`);
    for (const link of entry.added) lines.push(`    + ${link.label ?? platformName(link.platform)}: ${link.url}`);
    if (entry.aliases.length) lines.push(`    + інші імена: ${entry.aliases.join(', ')}`);
    for (const item of entry.descriptions) lines.push(`    + опис (${item.language}, ${item.observedOn}): ${item.url}`);
    for (const item of entry.projectDescriptions)
      lines.push(`    + опис для проєкту «${item.project.name}» (${item.language}, ${item.observedOn}): ${item.url}`);
    if (entry.otherType)
      lines.push(`    ! у KKHUI тип «${authorTypes[entry.otherType]}», у нас «${authorTypes[entry.author.type]}» — змініть у панелі, якщо так і є`);
    for (const item of entry.skipped) lines.push(`    − ${item.url}: ${item.reason}`);
  }
  if (!report.length) lines.push('Жоден автор не має поля kkhuiDeveloper: впишіть його у формі автора в панелі.');
  for (const { project, developer } of candidates)
    lines.push(`? Проєкт «${project.name}» має адресу розробника KKHUI «${developer.name}» (${developer.slug}): ` +
      'створіть з нього автора в панелі й впишіть kkhuiDeveloper.');
  return lines;
}
