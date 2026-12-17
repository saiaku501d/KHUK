import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareItems, emptySelection, matches, nextState, readQuery, writeQuery } from '../src/lib/catalog-filter.ts';
import { categorySummary, channelFacets, channelLinks, coverView, latestChannels, publishedChannels, subscribersLabel } from '../src/lib/channels.ts';
import { platformFromUrl } from '../src/lib/platforms.ts';
import { ageConfirmationValid } from '../src/lib/age-gate.ts';
import { validateChannels } from '../scripts/validate-data.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const channels = JSON.parse(file('src/data/channels.json'));

const base = {
  id: 'ch-00000000', slug: 'test', name: 'Тест', url: 'https://t.me/test', links: [], category: 'Арт', subcategory: null,
  subscribersBelow: 500, explicitness: 'full', format: [], level: null, comment: null, cover: null, coverNsfw: false,
  verified: true, submittedAt: '2026-12-01T10:00:00+02:00', updatedAt: '2026-12-01T10:00:00+02:00',
};
const item = (facets, extra = {}) => ({
  facets: { category: [], subcategory: [], platform: [], subscribers: [], explicitness: [], format: [], level: [], ...facets },
  search: '', name: '', updated: '', subscribers: 0, ...extra,
});

test('дані каталогу проходять перевірку', () => {
  assert.deepEqual(validateChannels(channels), []);
  assert.ok(channels.length > 100);
});

test('перевірка даних ловить типові помилки', () => {
  const problems = validateChannels([
    { ...base, slug: 'Bad Slug', url: 'ftp://x', explicitness: 'maybe' },
    { ...base, cover: 'https://i.postimg.cc/a.png', coverNsfw: true },
  ]);
  assert.ok(problems.some(line => line.includes('slug «Bad Slug»')));
  assert.ok(problems.some(line => line.includes('головне посилання')));
  assert.ok(problems.some(line => line.includes('explicitness')));
  assert.ok(problems.some(line => line.includes('id «ch-00000000» уже є')));
  assert.ok(problems.some(line => line.includes('cover і coverNsfw разом')));
});

test('публікуються лише перевірені канали', () => {
  assert.deepEqual(publishedChannels([base, { ...base, id: 'ch-1', verified: false }]).map(c => c.id), ['ch-00000000']);
});

test('фільтри: ✓ у групі — «або», ✕ — «без цього», групи разом — «і»; пошук — усі слова', () => {
  const art = item({ category: ['Арт'], platform: ['telegram'] }, { search: 'куточок софійки арт' });
  const cosplay = item({ category: ['Косплей'], platform: ['instagram', 'telegram'] }, { search: 'косплей берг' });
  const only = include => ({ include, exclude: {} });
  assert.equal(matches(art, only({ category: ['Арт', 'Косплей'] })), true);
  assert.equal(matches(cosplay, only({ category: ['Арт', 'Косплей'] })), true);
  assert.equal(matches(art, only({ category: ['Арт'], platform: ['instagram'] })), false);
  assert.equal(matches(cosplay, only({ platform: ['instagram'] })), true);
  assert.equal(matches(art, emptySelection(), 'Софійки  куточок'), true);
  assert.equal(matches(art, emptySelection(), 'софійки берг'), false);
  // ✕ leaves out a channel that has the value, even when it also has a chosen ✓ one.
  assert.equal(matches(cosplay, { include: {}, exclude: { platform: ['instagram'] } }), false);
  assert.equal(matches(art, { include: {}, exclude: { platform: ['instagram'] } }), true);
  assert.equal(matches(cosplay, { include: { platform: ['telegram'] }, exclude: { platform: ['instagram'] } }), false);
  assert.equal(matches(art, { include: { category: ['Арт'] }, exclude: { category: ['Косплей'] } }), true);
});

test('клік перемикає значення по колу: вимкнено → ✓ → ✕ → вимкнено', () => {
  assert.equal(nextState(''), 'include');
  assert.equal(nextState('include'), 'exclude');
  assert.equal(nextState('exclude'), '');
});

test('сортування: нові спершу, канали без розміру аудиторії — в кінці', () => {
  const a = item({}, { name: 'а', updated: '2026-12-01', subscribers: 500 });
  const b = item({}, { name: 'б', updated: '2026-12-10', subscribers: 0 });
  const c = item({}, { name: 'в', updated: '2026-11-01', subscribers: 3000 });
  assert.deepEqual([a, b, c].sort(compareItems('updated')).map(x => x.name), ['б', 'а', 'в']);
  assert.deepEqual([a, b, c].sort(compareItems('subscribers-desc')).map(x => x.name), ['в', 'а', 'б']);
  assert.deepEqual([a, b, c].sort(compareItems('subscribers-asc')).map(x => x.name), ['а', 'в', 'б']);
  assert.deepEqual([c, b, a].sort(compareItems('name')).map(x => x.name), ['а', 'б', 'в']);
});

test('вибір фільтрів зберігається в адресі: ✓ — «name», ✕ — «not-name»', () => {
  const selection = { include: { category: ['Арт', 'Косплей'] }, exclude: { platform: ['instagram'] } };
  const params = writeQuery(selection, ' фурі ', 'name');
  assert.deepEqual([...params], [['q', 'фурі'], ['category', 'Арт'], ['category', 'Косплей'], ['not-platform', 'instagram'], ['sort', 'name']]);
  assert.deepEqual(readQuery(params), { selection, query: 'фурі', sort: 'name' });
  assert.equal(readQuery(new URLSearchParams('sort=bogus')).sort, 'updated');
  // One value cannot be both ✓ and ✕: ✓ wins.
  assert.deepEqual(readQuery(new URLSearchParams('category=Арт&not-category=Арт')).selection, { include: { category: ['Арт'] }, exclude: {} });
});

test('канал: платформи, посилання, обкладинка й аудиторія', () => {
  assert.equal(platformFromUrl('https://t.me/x'), 'telegram');
  assert.equal(platformFromUrl('https://ravenessa-art.carrd.co/'), 'carrd');
  assert.equal(platformFromUrl('https://example.org'), 'website');
  const channel = { ...base, url: 'https://x.com/a', links: ['https://www.patreon.com/a', 'https://t.me/a'] };
  assert.deepEqual(channelLinks(channel).map(link => link.platform), ['twitter', 'telegram', 'patreon'], 'головне — першим');
  assert.deepEqual(channelFacets(channel).platform, ['twitter', 'patreon', 'telegram']);
  assert.deepEqual(coverView({ ...base, coverNsfw: true }), { kind: 'nsfw', src: '/nsfw-placeholder.svg' });
  assert.deepEqual(coverView({ ...base, name: '𝕿𝖍𝖊 Ink' }), { kind: 'none', letter: 'T' });
  assert.equal(coverView({ ...base, cover: 'https://i.postimg.cc/a.png' }).kind, 'image');
  assert.equal(subscribersLabel(3000), 'до 3\u00a0000 підписників');
  assert.equal(subscribersLabel(null), null);
});

test('екран 18+ на кожній сторінці і підтвердження на рік', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(ageConfirmationValid('2026-12-08T11:00:00Z', now), true);
  assert.equal(ageConfirmationValid('2025-12-08T12:00:00Z', now), false);
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /<AgeGate \/>/);
  assert.match(layout, /<meta name="rating" content="adult" \/>/);
  // Filters as in KKHUI: the column on the right, ✓/✕ chips.
  const catalog = file('src/pages/channels/index.astro');
  assert.match(catalog, /grid-template-columns: minmax\(0, 1fr\) 280px/);
  assert.ok(catalog.indexOf('class="catalog-main"') < catalog.indexOf('id="catalog-facets"'), 'фільтри — після списку, праворуч');
  for (const page of ['src/pages/index.astro', 'src/pages/channels/index.astro', 'src/pages/channels/[slug].astro', 'src/pages/404.astro'])
    assert.match(file(page), /BaseLayout/, page);
});

test('головна: останні додані й оновлені, категорії з посиланнями на каталог', () => {
  const list = [
    { ...base, id: 'ch-1', name: 'Б', category: 'Арт', updatedAt: '2026-12-01T10:00:00+02:00' },
    { ...base, id: 'ch-2', name: 'А', category: 'Косплей', updatedAt: '2026-12-14T10:00:00+02:00' },
    { ...base, id: 'ch-3', name: 'В', category: 'Арт', updatedAt: '2026-11-01T10:00:00+02:00' },
  ];
  assert.deepEqual(latestChannels(list, 2).map(c => c.id), ['ch-2', 'ch-1']);
  assert.deepEqual(categorySummary(list), [
    { category: 'Арт', count: 2, href: '/channels/?category=%D0%90%D1%80%D1%82' },
    { category: 'Косплей', count: 1, href: '/channels/?category=%D0%9A%D0%BE%D1%81%D0%BF%D0%BB%D0%B5%D0%B9' },
  ]);
  // The catalog lives at /channels/, next to the channel pages; the header leads there.
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /<a href="\/channels\/"/);
  assert.match(file('src/pages/index.astro'), /latestChannels\(channels, 12\)/);
});

test('чернетка тегів розбирає кожен коментар і називає лише теги з груп', () => {
  const draft = JSON.parse(file('data/review/tags-draft.json'));
  const known = new Set(draft.groups.flatMap(group => group.tags));
  const slugs = new Set(channels.map(channel => channel.slug));
  for (const channel of channels) if (channel.comment) assert.ok(draft.channels[channel.slug], `${channel.slug}: коментар не розібрано`);
  for (const [slug, entry] of Object.entries(draft.channels)) {
    assert.ok(slugs.has(slug), `немає каналу ${slug}`);
    for (const tag of entry.tags ?? []) assert.ok(known.has(tag), `${slug}: «${tag}»`);
  }
  assert.equal(new Set(draft.groups.flatMap(group => group.tags)).size, draft.groups.flatMap(group => group.tags).length, 'тег у двох групах');
});
