// Pure helpers of the one-time import of the spreadsheet «Сирі дані» (scripts/import-sheet.mjs).
// Kept apart from the script so that tests can run them without the network.
import { createHash } from 'node:crypto';
import { platformFromUrl, sortLinks } from '../../src/lib/platforms.ts';
import { fromLegacy } from './legacy-classification.mjs';

/** RFC 4180 CSV: quoted fields may hold commas, doubled quotes and line breaks. Returns rows of strings. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') { field += '"'; i++; }
        else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** Rows of a CSV with a header line as objects keyed by the header. */
export function csvRecords(text) {
  const [header = [], ...rows] = parseCsv(text);
  const names = header.map(name => name.trim());
  return rows.map(row => Object.fromEntries(names.map((name, i) => [name, row[i] ?? ''])));
}

/** Whitespace of a cell collapsed; an empty cell is null. */
export function clean(value) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text || null;
}

/** A free list in one cell: items split by newlines, semicolons or commas. */
export function splitList(value) {
  return String(value ?? '').split(/[\n;,]+/).map(item => item.trim()).filter(Boolean);
}

/** URLs in one cell, separated by whitespace; only http(s) addresses are kept. */
export function splitUrls(value) {
  return String(value ?? '').split(/\s+/).map(item => item.trim()).filter(item => /^https?:\/\//i.test(item));
}

/**
 * One form of an address for comparing two of them: no scheme, no «www.», lowercase host and path (Telegram and
 * most social networks ignore the case of names), no trailing slash, query or fragment.
 */
export function urlKey(url) {
  const parsed = URL.parse(String(url ?? '').trim());
  if (!parsed) return String(url ?? '').trim().toLowerCase();
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const path = parsed.pathname.replace(/\/+$/, '').toLowerCase();
  return `${host}${path}`;
}

/** The name of a profile in its address: «https://t.me/kutochoksonc» → «kutochoksonc»; none for invite links. */
export function urlHandle(url) {
  const parsed = URL.parse(String(url ?? '').trim());
  if (!parsed) return '';
  const first = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
  return /^[+]/.test(first) ? '' : first.replace(/^@/, '');
}

// The official transliteration of Ukrainian (Cabinet of Ministers resolution № 55, 2010), lowercase.
const translit = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'i', й: 'i',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
  ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', ы: 'y', э: 'e', ё: 'io', ъ: '',
};
// At the start of a word these letters are written differently.
const wordStart = { є: 'ye', ї: 'yi', й: 'y', ю: 'yu', я: 'ya' };

/**
 * An address part from a name: Ukrainian letters transliterated, styled Unicode letters (𝕿𝖍𝖊, 𝗧𝗘𝗥𝗥𝗜𝗧𝗢𝗥𝗬) brought
 * to plain Latin, everything else turned into hyphens. May be empty for names of symbols only.
 */
export function slugify(name) {
  const plain = String(name ?? '').normalize('NFKC').toLocaleLowerCase('uk')
    .replace(/[ʼ’'`]/g, '')
    .replace(/зг/g, 'zgh');
  let out = '';
  let previous = ' ';
  for (const ch of plain) {
    const atStart = !/[\p{L}]/u.test(previous);
    if (atStart && Object.hasOwn(wordStart, ch)) out += wordStart[ch];
    else if (Object.hasOwn(translit, ch)) out += translit[ch];
    else out += ch;
    previous = ch;
  }
  return out.normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 60).replace(/-+$/, '');
}

/** A stable identifier from the main address: the same channel gets the same id on every import. */
export function channelId(url) {
  return `ch-${createHash('sha1').update(urlKey(url)).digest('hex').slice(0, 8)}`;
}

/** The offset of a time zone at a moment, in minutes («Europe/Kyiv»: 120 in winter, 180 in summer). */
function zoneOffset(utcMs, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs)).map(part => [part.type, part.value]));
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((local - utcMs) / 60000);
}

/** «14.12.2026 15:26:38» of the form's local time → «2026-12-14T15:26:38+02:00»; null when it is not such a date. */
export function parseTimestamp(value, timeZone = 'Europe/Kyiv') {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const [, d, m, y, hh = '0', mm = '0', ss = '0'] = match;
  const asUtc = Date.UTC(+y, +m - 1, +d, +hh, +mm, +ss);
  const offset = zoneOffset(asUtc - zoneOffset(asUtc, timeZone) * 60000, timeZone);
  const pad = n => String(n).padStart(2, '0');
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  return `${y}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}:${pad(ss)}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/** The cover cell: an image address, the mark «NSFW» (show the placeholder), or nothing. */
export function parseCover(value) {
  const text = String(value ?? '').trim();
  if (/^nsfw$/i.test(text)) return { cover: null, coverNsfw: true };
  if (/^https?:\/\//i.test(text)) return { cover: text, coverNsfw: false };
  return { cover: null, coverNsfw: false };
}

/** One row of the sheet as a channel, or null for an empty row. `config`: config/sheet-import.json. */
export function rowToChannel(record, config) {
  const col = field => record[config.columns[field]] ?? '';
  const name = clean(col('name'));
  const url = clean(col('url'));
  if (!name && !url) return null;
  const subscribers = Number.parseInt(String(col('subscribersBelow')).replace(/\s/g, ''), 10);
  const explicitness = config.explicitness[clean(col('explicitness')) ?? ''] ?? null;
  const at = parseTimestamp(col('submittedAt'), config.timeZone);
  const links = [...new Set(splitUrls(col('links')))].filter(link => urlKey(link) !== urlKey(url));
  return {
    id: channelId(url ?? name),
    slug: '',
    name: name ?? urlHandle(url) ?? '',
    url: url ?? '',
    links,
    category: clean(col('category')),
    subcategory: clean(col('subcategory')),
    subscribersBelow: Number.isFinite(subscribers) ? subscribers : null,
    explicitness,
    format: splitList(col('format')),
    level: clean(col('level')),
    comment: String(col('comment') ?? '').split('\n').map(line => line.trim()).filter(Boolean).join('\n') || null,
    ...parseCover(col('cover')),
    verified: String(col('verified')).trim().toUpperCase() === 'TRUE',
    submittedAt: at,
    updatedAt: at,
  };
}

/**
 * Several form answers about one address are one channel: the latest answer gives its fields, the earliest its
 * date of addition, and the extra links of all answers are kept.
 */
export function mergeDuplicates(channels) {
  const byKey = new Map();
  for (const channel of channels) {
    const key = urlKey(channel.url) || channel.id;
    const list = byKey.get(key) ?? [];
    list.push(channel);
    byKey.set(key, list);
  }
  return [...byKey.values()].map(list => {
    const sorted = [...list].sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)));
    const latest = sorted.at(-1);
    const first = sorted[0];
    const links = [...new Set(sorted.flatMap(item => item.links))].filter(link => urlKey(link) !== urlKey(latest.url));
    return { ...latest, links, submittedAt: first.submittedAt, updatedAt: latest.submittedAt };
  });
}

/** Unique address parts: from the name, else from the profile name in the address, else from the id. */
export function assignSlugs(channels) {
  const used = new Set();
  return channels.map(channel => {
    const fromName = slugify(channel.name);
    const fromHandle = slugify(urlHandle(channel.url));
    // A name of decorative symbols (ɐ̛̺u̗̼ʎ̪ͅʌ̦̝…) loses most letters on the way: the profile name reads better then.
    const letters = [...String(channel.name).normalize('NFKC').matchAll(/\p{L}/gu)].length;
    const kept = fromName.replace(/[^a-z]/g, '').length;
    const nameReads = fromName.length >= 2 && (letters === 0 || kept * 2 >= letters);
    let slug = nameReads ? fromName : fromHandle.length >= 2 ? fromHandle : fromName || channel.id;
    if (used.has(slug) && fromHandle && !used.has(`${slug}-${fromHandle}`)) slug = `${slug}-${fromHandle}`;
    for (let n = 2; used.has(slug); n++) slug = `${slug.replace(/-\d+$/, '')}-${n}`;
    used.add(slug);
    return { ...channel, slug };
  });
}

/**
 * A merged row in the catalog's model (src/lib/channels.ts): links in the display order with their platforms, the
 * form's subscriber bound on the main link, the level as a code. Who is depicted is not in the sheet: left empty.
 */
export function toModel(row, config, { dictionary = [], onUnmapped = () => {} } = {}) {
  const links = sortLinks([row.url, ...row.links].filter(Boolean).map(url => ({ platform: platformFromUrl(url), url })));
  if (row.subscribersBelow) {
    const main = links.find(link => link.url === row.url);
    if (main) main.subscribers = { below: row.subscribersBelow };
  }
  // The form asks the old way (one category, a subcategory, formats): in the axes of src/lib/classification.ts.
  const { unmapped, ...classified } = fromLegacy({ categories: row.category ? [row.category] : [], subcategory: row.subcategory,
    format: row.format }, dictionary);
  if (unmapped.length) onUnmapped(row.name, unmapped);
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    authorIds: [],
    links,
    // The form has one category; further ones are added in the panel.
    categories: classified.categories,
    kinds: classified.kinds,
    origin: classified.origin,
    sources: classified.sources,
    ai: classified.ai,
    styles: classified.styles,
    selfDepicted: classified.selfDepicted,
    activities: classified.activities,
    explicitness: row.explicitness,
    level: config.levels?.[row.level ?? ''] ?? null,
    depicted: [],
    interactions: [],
    tags: classified.tags,
    comment: row.comment,
    description: null,
    sourceDescriptions: [],
    cover: row.cover,
    coverNsfw: row.coverNsfw,
    verified: row.verified,
    submittedAt: row.submittedAt,
    updatedAt: row.updatedAt,
  };
}

/** The whole import: CSV text → channels sorted from the newest, with unique slugs. */
export function importChannels(csvText, config, options = {}) {
  const channels = csvRecords(csvText).map(record => rowToChannel(record, config)).filter(Boolean);
  const merged = mergeDuplicates(channels)
    .sort((a, b) => String(a.submittedAt).localeCompare(String(b.submittedAt)) || a.id.localeCompare(b.id));
  // Slugs go oldest first, so that an older channel keeps the plain one when two names meet.
  return assignSlugs(merged).reverse().map(row => toModel(row, config, options));
}
