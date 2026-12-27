// Visitors' suggestions in the panel: taken from the site's Worker (worker/suggestions.js) into a local file, applied to a
// project the way the editor would. The file (data/suggestions.json) is not in git: these are unchecked words of other
// people. No HTML here.
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { telegramPost, urlKey } from '../../src/lib/addresses.ts';
import { activities, classification, originsOf, origins, storedOrigin } from '../../src/lib/classification.ts';
import { suggestionRef } from '../../src/lib/community.ts';
import { detectLanguage } from '../../src/lib/descriptions.ts';
import { linkDefaults, platformFromUrl, platformName, sortLinks } from '../../src/lib/platforms.ts';
import { checkSuggestion, suggestionFields } from '../../src/lib/suggestions.ts';
import { postOwner } from './candidates.mjs';
import { channelAt, mainChannelLink } from './channel-readers.mjs';
import { EditProblem, emptyChannel, kyivNow, settled, writeChannels } from './channel-editor.mjs';

export const suggestionsFile = fileURLToPath(new URL('../../data/suggestions.json', import.meta.url));

/** Where the suggestions are taken from: the site named in .env, else the local one (`npm run dev`). */
export function suggestionsSource(env = process.env) {
  const [url, token] = [env.SUGGESTIONS_URL?.trim().replace(/\/+$/, ''), env.SUGGESTIONS_TOKEN?.trim()];
  if (!url) return { url: 'http://127.0.0.1:4321', token: 'local', local: true };
  // The token goes with every request: never in the open.
  if (!/^https:\/\/[^/\s]+$/.test(url) || !token) throw new EditProblem('Пропозиції не налаштовано: у .env потрібні SUGGESTIONS_URL (адреса сайту з https://) і SUGGESTIONS_TOKEN.');
  return { url, token, local: false };
}

export async function readSuggestions(file = suggestionsFile) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    if (error instanceof SyntaxError) throw new EditProblem(`Файл пропозицій ${file} не читається (не JSON). Виправте його, перш ніж продовжити.`);
    throw error;
  }
}

export async function writeSuggestions(file, list) {
  await mkdir(dirname(file), { recursive: true });
  await writeChannels(file, list);
}

const siteCall = ({ url, token }, fetcher) => async (path, options = {}) => {
  const response = await fetcher(`${url}${path}`, {
    ...options, headers: { authorization: `Bearer ${token}`, ...(options.body ? { 'content-type': 'application/json' } : {}) }, signal: AbortSignal.timeout(10_000), redirect: 'error',
  });
  const answer = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(answer.error ?? `код ${response.status}`);
  return answer;
};

/**
 * Takes new suggestions into the file, then tells the site to forget them: in this order a failure between the two
 * only brings the same ones again, and they are known by their ids. Checked once more: the file must hold only what the panel understands.
 * What it does not (the site is newer than this panel) stays on the site and is counted, not lost. Returns `{ added, unclear }`.
 */
export async function pullSuggestions(file, source, { fetcher = fetch } = {}) {
  const call = siteCall(source, fetcher);
  let added = 0;
  const unclear = new Set();
  // The site gives them in portions; the limit is against a site that never forgets.
  for (let round = 0; round < 20; round += 1) {
    const { suggestions } = await call('/api/suggestions');
    if (!Array.isArray(suggestions)) throw new Error('відповідь без пропозицій');
    const taken = suggestions.filter(item => typeof item?.id === 'string' && checkSuggestion(item).suggestion);
    for (const item of suggestions) if (!taken.includes(item)) unclear.add(item?.id);
    if (!taken.length) break;
    const list = await readSuggestions(file);
    const known = new Set(list.map(item => item.id));
    const fresh = taken.filter(item => !known.has(item.id))
      .map(item => ({ id: item.id, createdAt: String(item.createdAt), status: 'new', ...checkSuggestion(item).suggestion }));
    if (fresh.length) await writeSuggestions(file, [...list, ...fresh]);
    added += fresh.length;
    await call('/api/suggestions/taken', { method: 'POST', body: JSON.stringify({ ids: taken.map(item => item.id) }) });
  }
  return { added, unclear: unclear.size };
}

/**
 * Tells the site the decisions it does not know yet, for the page /edits/ where the visitor follows their suggestion.
 * `told` — what the site was last told: a decision made without a connection goes with the next ones.
 */
export async function tellDecisions(file, source, { fetcher = fetch } = {}) {
  const call = siteCall(source, fetcher);
  const news = (await readSuggestions(file)).filter(item => suggestionRef(item.id) && item.status !== (item.told ?? 'new'));
  for (let start = 0; start < news.length; start += 100) {
    const part = news.slice(start, start + 100);
    await call('/api/suggestions/decided', { method: 'POST', body: JSON.stringify({ decisions: part.map(({ id, status }) => ({ id, status: status === 'new' ? 'taken' : status })) }) });
    const told = new Map(part.map(item => [item.id, item.status]));
    await writeSuggestions(file, (await readSuggestions(file)).map(item => (told.has(item.id) ? { ...item, told: told.get(item.id) } : item)));
  }
  return news.length;
}

/** The suggestion with the decision made; `accepted`, `rejected` or `new` again. */
export const decided = (list, id, status, now = kyivNow()) => list.map(item => {
  if (item.id !== id) return item;
  const { decidedAt, ...rest } = item;
  return { ...rest, status, ...(status === 'new' ? {} : { decidedAt: now }) };
});

const withChange = (stored, { added, removed }, order) => {
  const values = new Set([...stored.filter(value => !removed.includes(value)), ...added]);
  return order ? order.filter(value => values.has(value)) : [...values];
};

function withLinks(links, { added, changed, removed }, now, projectLevel) {
  const next = links.filter(link => !removed.includes(link.url)).map(link => {
    const change = changed.find(item => item.url === link.url);
    if (!change) return link;
    const result = { ...link };
    if (change.label !== undefined) {
      if (change.label && change.label !== platformName(link.platform)) result.label = change.label;
      else delete result.label;
    }
    if (change.private === true) result.private = true;
    if (change.private === false) delete result.private;
    if (change.inactive === null) delete result.inactive;
    else if (change.inactive) result.inactive = { ...change.inactive, since: change.inactive.since ?? now.slice(0, 10) };
    return result;
  });
  for (const { url, label, ...rest } of added) {
    if (next.some(link => urlKey(link.url) === urlKey(url))) continue;
    const platform = platformFromUrl(url);
    const { role, level } = linkDefaults(platform);
    next.push({ platform, url, ...(label && label !== platformName(platform) ? { label } : {}), ...(role ? { role } : { ...rest, ...(level && level !== projectLevel ? { level } : {}) }) });
  }
  return sortLinks(next);
}

/** The project with the suggested values in place; what no longer applies (a link gone since, an unknown tag) is skipped. */
export function withSuggestion(channel, { changes }, { tagGroups, now = kyivNow() }) {
  const next = structuredClone(channel);
  for (const [key, value] of Object.entries(changes)) {
    const order = suggestionFields[key].options?.map(option => option.value);
    switch (key) {
      case 'name': next.name = value; break;
      case 'aliases': next.aliases = withChange(next.aliases ?? [], value); break;
      case 'origin': next.origin = storedOrigin(withChange(originsOf(next.origin), value, origins)); break;
      case 'traits':
        for (const [trait, field] of [['ai', 'ai'], ['self', 'selfDepicted']]) {
          if (value.added.includes(trait)) next[field] = true;
          if (value.removed.includes(trait)) next[field] = false;
        }
        break;
      case 'tags': next.tags = withChange(next.tags, value, tagGroups.flatMap(group => group.tags)); break;
      case 'links': next.links = withLinks(next.links, value, now, next.level); break;
      case 'description': next.description = value || null; break;
      case 'sourceDescriptions': break;
      default: next[key] = order && Array.isArray(next[key]) ? withChange(next[key], value, order) : value;
    }
  }
  // An address of the terms says by itself that the author takes commissions, unless the same suggestion says they do not.
  if (changes.commissionsUrl && !changes.activities?.removed.includes('commissions'))
    next.activities = withChange(next.activities, { added: ['commissions'], removed: [] }, activities);
  if (next.aliases) next.aliases = next.aliases.filter(name => name !== next.name);
  // Texts come after the links: one may be of a link this very suggestion adds.
  for (const { url, text } of changes.sourceDescriptions ?? []) {
    const link = next.links.find(item => urlKey(item.url) === urlKey(url));
    if (!link) continue;
    const entry = { url: link.url, language: detectLanguage(text) || 'other', observedOn: now.slice(0, 10), text };
    const index = next.sourceDescriptions.findIndex(item => item.url === link.url);
    if (index < 0) next.sourceDescriptions.push(entry); else next.sourceDescriptions[index] = entry;
  }
  next.sourceDescriptions = next.sourceDescriptions.filter(item => next.links.some(link => link.url === item.url));
  if (!classification(next).origins.includes('others')) next.sources = null;
  return settled(next);
}

/**
 * The channel of a suggested project the panel can read the rest from: Telegram or YouTube. A post of a channel the catalog
 * (`channels`) has is not that channel: something of its own is suggested.
 */
export const suggestedChannel = ({ changes }, channels = []) => mainChannelLink(changes.links.added.filter(link => !postOwner([link], channels)));

/**
 * The draft of a suggested project for the form. `base` — what is known already: read from its page
 * (lookupChannel) or nothing. What the visitor wrote goes over it. `channels` — the catalog.
 */
export function projectFromSuggestion(suggestion, { tagGroups, now, base = emptyChannel(), channels = [] }) {
  const links = { added: [], changed: [], removed: [] };
  const main = suggestedChannel(suggestion, channels);
  for (const link of suggestion.changes.links.added) {
    // t.me/s/<name>, a link to a post, a tab of a YouTube channel are the channel itself.
    const { url, ...rest } = { ...link, url: link === main ? channelAt(link.url).page : telegramPost(link.url) ?? link.url };
    if (!base.links.some(item => item.url === url)) links.added.push({ url, ...rest });
    else if (Object.keys(rest).length) links.changed.push({ url, ...rest });
  }
  return withSuggestion(base, { changes: { ...suggestion.changes, links } }, { tagGroups, now });
}
