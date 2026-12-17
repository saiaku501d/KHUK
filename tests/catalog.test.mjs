import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareItems, matches, readQuery, writeQuery } from '../src/lib/catalog-filter.ts';
import { channelFacets, channelLinks, coverView, publishedChannels, subscribersLabel } from '../src/lib/channels.ts';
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

test('фільтри: усередині групи — «або», між групами — «і»; пошук — усі слова', () => {
  const art = item({ category: ['Арт'], platform: ['telegram'] }, { search: 'куточок софійки арт' });
  const cosplay = item({ category: ['Косплей'], platform: ['instagram', 'telegram'] }, { search: 'косплей берг' });
  assert.equal(matches(art, { category: ['Арт', 'Косплей'] }), true);
  assert.equal(matches(cosplay, { category: ['Арт', 'Косплей'] }), true);
  assert.equal(matches(art, { category: ['Арт'], platform: ['instagram'] }), false);
  assert.equal(matches(cosplay, { platform: ['instagram'] }), true);
  assert.equal(matches(art, {}, 'Софійки  куточок'), true);
  assert.equal(matches(art, {}, 'софійки берг'), false);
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

test('вибір фільтрів зберігається в адресі сторінки', () => {
  const params = writeQuery({ category: ['Арт', 'Косплей'], platform: ['telegram'] }, ' фурі ', 'name');
  assert.equal(params.toString(), 'q=%D1%84%D1%83%D1%80%D1%96&category=%D0%90%D1%80%D1%82&category=%D0%9A%D0%BE%D1%81%D0%BF%D0%BB%D0%B5%D0%B9&platform=telegram&sort=name');
  assert.deepEqual(readQuery(params), { selection: { category: ['Арт', 'Косплей'], platform: ['telegram'] }, query: 'фурі', sort: 'name' });
  assert.equal(readQuery(new URLSearchParams('sort=bogus')).sort, 'updated');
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
  for (const page of ['src/pages/index.astro', 'src/pages/channels/[slug].astro', 'src/pages/404.astro'])
    assert.match(file(page), /BaseLayout/, page);
});
