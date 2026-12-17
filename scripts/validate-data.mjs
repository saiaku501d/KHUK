// Checks src/data/channels.json before the build (npm run build runs it first) and on its own: npm run validate:data.
import { readFile } from 'node:fs/promises';

const file = new URL('../src/data/channels.json', import.meta.url);
const channels = JSON.parse(await readFile(file, 'utf8'));

/** Problems of the data, each a line «where: what». Exported for the tests. */
export function validateChannels(list) {
  const problems = [];
  if (!Array.isArray(list)) return ['channels.json: має бути масивом'];
  const seen = { id: new Map(), slug: new Map() };
  const isUrl = value => typeof value === 'string' && /^https?:$/.test(URL.parse(value)?.protocol ?? '');
  const isDate = value => value === null || (typeof value === 'string' && !Number.isNaN(Date.parse(value)));
  const isText = value => value === null || (typeof value === 'string' && value.trim() !== '');
  const strings = value => Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim() !== '');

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
    if (!isUrl(channel.url)) problem(`головне посилання «${channel.url}» не є адресою http(s)`);
    if (!Array.isArray(channel.links) || !channel.links.every(isUrl)) problem('links: лише адреси http(s)');
    for (const key of ['category', 'subcategory', 'level', 'comment']) if (!isText(channel[key])) problem(`${key}: рядок або null`);
    if (!strings(channel.format)) problem('format: масив непорожніх рядків');
    if (channel.subscribersBelow !== null && !(Number.isInteger(channel.subscribersBelow) && channel.subscribersBelow > 0))
      problem('subscribersBelow: додатне ціле число або null');
    if (![null, 'full', 'partial'].includes(channel.explicitness)) problem(`explicitness «${channel.explicitness}»: full, partial або null`);
    if (channel.cover !== null && !(isUrl(channel.cover) && channel.cover.startsWith('https://')))
      problem('cover: адреса https або null');
    if (typeof channel.coverNsfw !== 'boolean') problem('coverNsfw: true або false');
    if (channel.cover && channel.coverNsfw) problem('cover і coverNsfw разом: оберіть одне');
    if (typeof channel.verified !== 'boolean') problem('verified: true або false');
    for (const key of ['submittedAt', 'updatedAt']) if (!isDate(channel[key])) problem(`${key}: дата ISO або null`);
  });
  return problems;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = validateChannels(channels);
  if (problems.length) {
    console.error(`Дані з помилками (${problems.length}):\n${problems.map(line => `  - ${line}`).join('\n')}`);
    process.exit(1);
  }
  console.log(`Дані в порядку: ${channels.length} каналів.`);
}
