// One-time migration of src/data/channels.json to the channel model of 17.12.2026 (docs/decisions.md):
// - `url` + `links` → one ordered list of links with platforms; the form's subscriber bound goes to the first link;
// - the level of explicitness becomes one of light / erotic / explicit (from the level field and the comments);
// - three channels marked inactive in their comments get the `inactive` field;
// - `depicted` and `interactions` are filled where the comment or the name tells (report: docs/auto-assigned.md).
// Run: node scripts/migrations/2026-12-17-channel-model.mjs. It refuses to run on data already migrated.
import { readFile, writeFile } from 'node:fs/promises';
import { platformFromUrl, sortLinks } from '../../src/lib/platforms.ts';

const root = new URL('../../', import.meta.url);
const file = new URL('src/data/channels.json', root);
const channels = JSON.parse(await readFile(file, 'utf8'));
if (channels.some(channel => !('url' in channel))) throw new Error('Дані вже переведено на нову модель.');

const levels = { 'Легка еротика': 'light', 'Еротика': 'erotic' };
// Levels told by the comments (data/review/tags-draft.json had them as «not tags»).
const commentLevels = {
  'osobysta-vidvertist': 'erotic', 'the-ink-code': 'erotic', 'vona-vam-ne-kimiekomi': 'erotic', 'namalovani-tsytsky': 'erotic',
  'halereia-rozpusty': 'erotic', 'muzhyk-online': 'erotic', realmenua: 'erotic', 'beautiful-girls': 'erotic',
  'tianochky-ta-internet': 'erotic', 'niudsovyi-front': 'erotic', '55489744154chan': 'erotic', 'pitsa-z-neko': 'light',
};
const inactive = new Set(['khentainyi-krok', 'dzhumadzha', 'dznya']);

/** Who is depicted and the interactions, with the reason: the comment first, the name only when it says nothing. */
function depictedOf(channel) {
  const comment = (channel.comment ?? '').toLocaleLowerCase('uk');
  const name = channel.name.toLocaleLowerCase('uk');
  const depicted = new Set();
  const interactions = new Set();
  const reasons = [];
  if (/ґе[їя]|\bbl\b/.test(comment)) { depicted.add('men'); interactions.add('mm'); reasons.push('коментар: ґеї / BL'); }
  if (/фемдом/.test(comment)) { depicted.add('women'); depicted.add('men'); interactions.add('mf'); reasons.push('коментар: фемдом'); }
  if (/фута/.test(comment)) { depicted.add('futa'); reasons.push('коментар: фута'); }
  if (/чоловік/.test(comment)) { depicted.add('men'); reasons.push('коментар: чоловіки'); }
  if (/жінк/.test(comment)) { depicted.add('women'); reasons.push('коментар: жінки'); }
  if (!depicted.size && /цицьк|тяночк|паняночк|girls/.test(name)) { depicted.add('women'); reasons.push('назва'); }
  const order = (list, all) => all.filter(value => list.has(value));
  return {
    depicted: order(depicted, ['women', 'men', 'futa']),
    interactions: order(interactions, ['solo', 'mf', 'mm', 'ff']),
    reasons,
  };
}

const report = [];
const migrated = channels.map(channel => {
  const { url, links: extra, subscribersBelow, level, ...rest } = channel;
  const links = sortLinks([url, ...extra].map(address => ({ platform: platformFromUrl(address), url: address })));
  // The form asked about the main resource: the bound goes to it, which is the first link in the old order.
  if (subscribersBelow) links.find(link => link.url === url).subscribers = { below: subscribersBelow };
  const auto = depictedOf(channel);
  if (auto.reasons.length) report.push({ channel, ...auto });
  const result = {
    id: rest.id,
    slug: rest.slug,
    name: rest.name,
    links,
    category: rest.category,
    subcategory: rest.subcategory,
    explicitness: rest.explicitness,
    level: levels[level] ?? commentLevels[rest.slug] ?? null,
    depicted: auto.depicted,
    interactions: auto.interactions,
    format: rest.format,
    comment: rest.comment,
    cover: rest.cover,
    coverNsfw: rest.coverNsfw,
    ...(inactive.has(rest.slug) ? { inactive: { since: rest.updatedAt.slice(0, 10), note: rest.comment } } : {}),
    verified: rest.verified,
    submittedAt: rest.submittedAt,
    updatedAt: rest.updatedAt,
  };
  return result;
});

await writeFile(file, `${JSON.stringify(migrated, null, 2)}\n`);

const labels = { women: 'жінки', men: 'чоловіки', futa: 'фута', mf: 'Ч/Ж', mm: 'Ч/Ч' };
const cell = text => String(text ?? '').replaceAll('|', '\\|').replaceAll('\n', ' / ');
const lines = [
  '# Автоматично визначені «Хто зображений» і «Взаємодії»',
  '',
  'Заповнено міграцією `scripts/migrations/2026-12-17-channel-model.mjs` з наявних даних: спершу коментар, назва — лише коли коментар нічого не каже. ' +
    `Позначки отримали ${report.length} каналів із ${channels.length}; решта — «не вказано», до ручного заповнення. Перевірте й виправте в \`src/data/channels.json\`.`,
  '',
  '| Канал | Коментар | Хто зображений | Взаємодії | Звідки |',
  '| --- | --- | --- | --- | --- |',
  ...report.map(({ channel, depicted, interactions, reasons }) =>
    `| ${cell(channel.name)} | ${cell(channel.comment) || '—'} | ${depicted.map(v => labels[v]).join(', ')} | ${interactions.map(v => labels[v]).join(', ') || '—'} | ${reasons.join('; ')} |`),
  '',
  'Свідомо без позначки: «Чоловічі бажання» — з назви не зрозуміло, кого зображено.',
  '',
];
await writeFile(new URL('docs/auto-assigned.md', root), lines.join('\n'));
const count = (pred) => migrated.filter(pred).length;
console.log(`Каналів: ${migrated.length}; з рівнем ${count(c => c.level)}, неактивних ${count(c => c.inactive)}, з «хто зображений» ${count(c => c.depicted.length)}.`);
