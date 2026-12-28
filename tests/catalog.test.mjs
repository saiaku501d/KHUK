import test from 'node:test';
import { facetNames, openFacets } from '../src/lib/catalog-filter.ts';
import { hasYoutube } from '../src/lib/materials.ts';
import { kkhuiPagesOf, kkhuiSite } from '../src/lib/authors.ts';
import { projectActivity } from '../src/lib/activity.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareItems, emptySelection, findItems, matches, nextState, pageCount, pageNumbers, pageSize, readableQuery, readQuery, writeQuery } from '../src/lib/catalog-filter.ts';
import { parseSearch, searchIndex, searchRank } from '../src/lib/catalog-search.ts';
import { handlesOf, searchTexts } from '../src/lib/search-texts.ts';
import { slugify } from '../scripts/lib/sheet-import.mjs';
import {
  categorySummary, channelFacets, subscribersBucket, subscribersWord, topChannels, channelLinks, coverView, latestChannels, primarySubscribers, publishedChannels, recordStamp, shortDate, subscribersLabel,
  subscribersBadge, subscribersValue, linkRoles, resourceLevelNote,
} from '../src/lib/channels.ts';
import { platformFromUrl, sortLinks } from '../src/lib/platforms.ts';
import { ageConfirmationValid } from '../src/lib/age-gate.ts';
import { settled } from '../scripts/lib/channel-editor.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';
import { categoryOrder, sortCategories } from '../src/lib/categories.ts';
import { descriptionBlocks, descriptionTabs, detectLanguage } from '../src/lib/descriptions.ts';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const channels = JSON.parse(file('src/data/channels.json'));

const base = {
  id: 'ch-00000000', slug: 'test', name: 'Тест', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/test', subscribers: { below: 500 } }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: 'full', level: null, depicted: [], interactions: [], tags: [], comment: null, description: null, sourceDescriptions: [],
  cover: null, coverNsfw: false,
  verified: true, submittedAt: '2026-12-01T10:00:00+02:00', updatedAt: '2026-12-01T10:00:00+02:00',
};
const item = (facets, extra = {}) => ({
  facets: {
    category: [], kind: [], origin: [], sources: [], style: [], activity: [], trait: [], tag: [], platform: [], subscribers: [], level: [],
    depicted: [], interactions: [], explicitness: [], paywall: [], status: [], ...facets,
  },
  search: searchIndex({ names: '', about: '', links: '' }), name: '', updated: '', subscribers: 0, ...extra,
});

test('дані каталогу проходять перевірку', () => {
  assert.deepEqual(validateChannels(channels), []);
  assert.ok(channels.length > 100);
});

test('перевірка даних ловить типові помилки', () => {
  const tg = { platform: 'telegram', url: 'https://t.me/a' };
  const problems = validateChannels([
    { ...base, slug: 'Bad Slug', links: [{ platform: 'telegram', url: 'ftp://x' }], explicitness: 'maybe', level: 'Еротика' },
    { ...base, cover: 'https://i.postimg.cc/a.png', coverNsfw: true, inRussian: false, inactive: { note: 'без дати' } },
    { ...base, id: 'ch-00000001', slug: 'b', links: [{ platform: 'patreon', url: 'https://www.patreon.com/a' }, tg], depicted: ['women', 'women'] },
    { ...base, id: 'ch-00000002', slug: 'c', links: [{ platform: 'twitter', url: 'https://t.me/a' }, { ...tg, subscribers: { below: 0 } }], interactions: ['gay'] },
    { ...base, id: 'ch-00000003', slug: 'd', links: [{ platform: 'telegram', url: 'https://t.me/d' }], tags: ['Фурі', 'Фурі', 'Вигаданий тег'] },
    { ...base, id: 'ch-00000004', slug: 'e', links: [{ platform: 'telegram', url: 'https://t.me/e' }], tags: 'Фурі' },
  ], [{ id: 'theme', label: 'Тематика', tags: ['Фурі'] }]);
  const has = text => assert.ok(problems.some(line => line.includes(text)), `${text}\n${problems.join('\n')}`);
  has('slug «Bad Slug»');
  has('не є адресою http(s)');
  has('explicitness');
  has('level «Еротика»');
  has('id «ch-00000000» уже є');
  has('inRussian: true або без поля');
  assert.ok(!problems.some(line => line.includes('coverNsfw')), 'обкладинка може мати позначку NSFW');
  has('inactive.since: обов’язкова дата');
  has('не в порядку виводу');
  has('depicted');
  has('не з платформи «twitter»');
  has('subscribers: below і/або count');
  has('interactions');
  has('tags: «Вигаданий тег» немає в src/data/tags.json');
  has('tags: «Фурі» двічі');
  has('tags: має бути списком');
});

test('публікуються лише перевірені канали', () => {
  assert.deepEqual(publishedChannels([base, { ...base, id: 'ch-1', verified: false }]).map(c => c.id), ['ch-00000000']);
});

test('фільтри: ✓ у групі — «або», ✕ — «без цього», групи разом — «і»', () => {
  const art = item({ category: ['Арт'], platform: ['telegram'] });
  const cosplay = item({ category: ['Косплей'], platform: ['instagram', 'telegram'] });
  const only = include => ({ include, exclude: {} });
  assert.equal(matches(art, only({ category: ['Арт', 'Косплей'] })), true);
  assert.equal(matches(cosplay, only({ category: ['Арт', 'Косплей'] })), true);
  assert.equal(matches(art, only({ category: ['Арт'], platform: ['instagram'] })), false);
  assert.equal(matches(cosplay, only({ platform: ['instagram'] })), true);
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
  assert.deepEqual(readQuery(params), { selection, query: 'фурі', sort: 'name', page: 1 });
  assert.equal(readQuery(new URLSearchParams('sort=bogus')).sort, 'updated');
  // One value cannot be both ✓ and ✕: ✓ wins.
  assert.deepEqual(readQuery(new URLSearchParams('category=Арт&not-category=Арт')).selection, { include: { category: ['Арт'] }, exclude: {} });
});

test('канал: платформи, посилання, обкладинка й аудиторія', () => {
  assert.equal(platformFromUrl('https://t.me/x'), 'telegram');
  assert.equal(platformFromUrl('https://ravenessa-art.carrd.co/'), 'carrd');
  assert.equal(platformFromUrl('https://example.org'), 'website');
  const channel = { ...base, links: [
    { platform: 'telegram', url: 'https://t.me/a' }, { platform: 'twitter', url: 'https://x.com/a', subscribers: { below: 3000 } },
    { platform: 'patreon', url: 'https://www.patreon.com/a' },
  ] };
  assert.deepEqual(channelLinks(channel).map(link => link.name), ['Telegram', 'Twitter', 'Patreon']);
  assert.deepEqual(channelFacets(channel).platform, ['telegram', 'twitter', 'patreon']);
  assert.deepEqual(channelFacets(channel).subscribers, ['3000'], 'підписники — того посилання, де вони є');
  assert.equal(primarySubscribers(channel).link.platform, 'twitter');
  assert.equal(subscribersValue({ links: [{ platform: 'telegram', url: 'x', subscribers: { below: 500, count: 321 } }] }), 321, 'точне число важливіше за межу');
  assert.deepEqual(channelFacets({ ...base, inactive: { since: '2026-01-01' } }).status, ['inactive']);
  assert.deepEqual(coverView({ ...base, coverNsfw: true }), { kind: 'nsfw' }, 'відвертий аватар ще не додано');
  const explicit = { ...base, cover: '/covers/a.jpg', coverNsfw: true };
  assert.deepEqual(coverView(explicit), { kind: 'image', src: '/covers/a.jpg' }, 'відверта обкладинка показується');
  assert.deepEqual(coverView(explicit, true), { kind: 'nsfw' }, 'цензура ховає всі позначені разом');
  assert.equal(coverView({ ...explicit, coverNsfw: false }, true).kind, 'image');
  assert.deepEqual(coverView({ ...base, name: '𝕿𝖍𝖊 Ink' }), { kind: 'none', letter: 'T' });
  assert.equal(coverView({ ...base, cover: 'https://i.postimg.cc/a.png' }).kind, 'image');
  assert.equal(subscribersLabel({ below: 3000 }), 'до 3\u00a0000 підписників');
  assert.equal(subscribersLabel({ below: 3000, count: 2481 }), '2\u00a0481 підписник');
  assert.equal(subscribersLabel(null), null);
});

test('порядок посилань: Telegram, збірки посилань, соцмережі, арт-майданчики, підтримка, Discord', () => {
  const urls = ['https://discord.gg/a', 'https://www.patreon.com/a', 'https://www.pixiv.net/a', 'https://x.com/a', 'https://linktr.ee/a', 'https://t.me/a', 'https://a.carrd.co/'];
  assert.deepEqual(sortLinks(urls.map(url => ({ platform: platformFromUrl(url), url }))).map(link => link.platform),
    ['telegram', 'linktree', 'carrd', 'twitter', 'pixiv', 'patreon', 'discord']);
});

test('технічний рядок: «Додано» завжди, «↻» — лише коли запис змінено пізнішого дня', () => {
  assert.deepEqual(recordStamp({ submittedAt: '2026-09-04T10:00:00+03:00', updatedAt: '2026-09-04T12:00:00+03:00' }),
    { added: '2026-09-04T10:00:00+03:00', updated: null });
  assert.deepEqual(recordStamp({ submittedAt: '2026-09-04T10:00:00+03:00', updatedAt: '2026-12-17T10:00:00+02:00' }),
    { added: '2026-09-04T10:00:00+03:00', updated: '2026-12-17T10:00:00+02:00' });
  assert.deepEqual(recordStamp({ submittedAt: null, updatedAt: '2026-12-17T10:00:00+02:00' }), { added: null, updated: '2026-12-17T10:00:00+02:00' });
  assert.equal(recordStamp({ submittedAt: null, updatedAt: null }), null);
  assert.equal(shortDate('2026-09-04T23:30:00Z'), '05.09.2026', 'за київським часом');
  // The day of the last change is in the button, the day it was added is a row of the history in the side panel.
  const page = file('src/pages/projects/[slug].astro');
  assert.match(page, /<PageToolbar submittedAt=\{channel\.submittedAt\} updatedAt=\{channel\.updatedAt\}>/);
  assert.doesNotMatch(file('src/components/PageToolbar.astro'), />\s*Додано:/);
});

test('екран 18+ на кожній сторінці і підтвердження на рік', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  assert.equal(ageConfirmationValid('2026-12-08T11:00:00Z', now), true);
  assert.equal(ageConfirmationValid('2025-12-08T12:00:00Z', now), false);
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /<AgeGate \/>/);
  assert.match(layout, /<meta name="rating" content="adult" \/>/);
  // Filters as in KKHUI: the column on the right, ✓/✕ chips.
  const catalog = file('src/components/CatalogList.astro');
  assert.match(catalog, /grid-template-columns: minmax\(0, 1fr\) 280px/);
  assert.ok(catalog.indexOf('id="catalog-results"') < catalog.indexOf('{!bar && <CatalogFacets'), 'фільтри — після списку, праворуч');
  for (const page of ['src/pages/index.astro', 'src/pages/projects/index.astro', 'src/pages/projects/[slug].astro', 'src/pages/404.astro'])
    assert.match(file(page), /BaseLayout/, page);
});

test('головна: останні додані й оновлені, категорії з посиланнями на каталог', () => {
  const list = [
    { ...base, id: 'ch-1', name: 'Б', categories: ['Арт'], updatedAt: '2026-12-01T10:00:00+02:00' },
    { ...base, id: 'ch-2', name: 'А', categories: ['Косплей'], updatedAt: '2026-12-14T10:00:00+02:00' },
    { ...base, id: 'ch-3', name: 'В', categories: ['Арт'], updatedAt: '2026-11-01T10:00:00+02:00' },
  ];
  assert.deepEqual(latestChannels(list, 2).map(c => c.id), ['ch-2', 'ch-1']);
  assert.deepEqual(categorySummary(list), [
    { category: 'Арт', count: 2, href: '/projects/?category=Арт' },
    { category: 'Косплей', count: 1, href: '/projects/?category=Косплей' },
  ]);
  // The catalog lives at /projects/, next to the project pages; the header leads there.
  const layout = file('src/layouts/BaseLayout.astro');
  assert.match(layout, /<a href="\/projects\/"[^>]*>Проєкти<\/a>/);
  assert.match(file('src/pages/index.astro'), /isCollection\(channel\)\), 7\)/, 'один рядок, без добірок');
});

test('теги: словник без повторів, канали — лише з тегами словника, фільтр «tag» у адресі', () => {
  const groups = JSON.parse(file('src/data/tags.json'));
  const known = groups.flatMap(group => group.tags);
  assert.equal(new Set(known).size, known.length);
  assert.ok(channels.some(channel => channel.tags.length > 0));
  for (const channel of channels) for (const tag of channel.tags) assert.ok(known.includes(tag), `${channel.slug}: «${tag}»`);
  assert.deepEqual(channelFacets({ ...base, tags: ['Фурі', 'ЛГБТ+'] }).tag, ['Фурі', 'ЛГБТ+']);
  const params = writeQuery({ include: { tag: ['Фурі'] }, exclude: { tag: ['Мариверс'] } }, '', 'updated');
  assert.deepEqual(readQuery(params).selection, { include: { tag: ['Фурі'] }, exclude: { tag: ['Мариверс'] } });
});

test('«Скопіювати посилання»: українські слова лишаються словами, службові знаки кодуються', () => {
  const params = writeQuery({ include: { tag: ['Фурі', 'ЛГБТ+'] }, exclude: { category: ['Арт & фото'] } }, 'чорна кішка', 'updated');
  const query = readableQuery(params);
  assert.equal(query, 'q=чорна%20кішка&not-category=Арт%20%26%20фото&tag=Фурі&tag=ЛГБТ%2B');
  // The readable address reads back to the same choice.
  assert.deepEqual(readQuery(new URLSearchParams(query)), readQuery(params));
  assert.equal(readableQuery(new URLSearchParams()), '');
});

// The draft is the record of a decision (17.12.2026): comments written since then are not in it.
test('чернетка тегів називає лише теги з груп', () => {
  const draft = JSON.parse(file('data/review/tags-draft.json'));
  const known = new Set(draft.groups.flatMap(group => group.tags));
  const slugs = new Set(channels.map(channel => channel.slug));
  for (const [slug, entry] of Object.entries(draft.channels)) {
    assert.ok(slugs.has(slug), `немає каналу ${slug}`);
    for (const tag of entry.tags ?? []) assert.ok(known.has(tag), `${slug}: «${tag}»`);
  }
  assert.equal(new Set(draft.groups.flatMap(group => group.tags)).size, draft.groups.flatMap(group => group.tags).length, 'тег у двох групах');
});

test('описи: вкладки — опис каталогу, далі ресурси в порядку посилань; російські не показуються; українська — першою', () => {
  const links = [
    { platform: 'telegram', url: 'https://t.me/a' },
    { platform: 'twitter', url: 'https://x.com/a' },
    { platform: 'patreon', url: 'https://www.patreon.com/a', label: 'Patreon автора' },
  ];
  const source = (url, language, text) => ({ url, language, observedOn: '2026-12-01', text });
  const tabs = descriptionTabs({ links, description: null, sourceDescriptions: [
    source('https://www.patreon.com/a', 'uk', 'Підтримка'),
    source('https://x.com/a', 'en', 'Hello'),
    source('https://t.me/a', 'ru', 'Привет'),
    source('https://t.me/gone', 'uk', 'Посилання вже немає'),
  ] });
  assert.deepEqual(tabs.map(tab => [tab.label, tab.language]), [['Patreon автора', 'uk'], ['Twitter', 'en']]);
  const own = descriptionTabs({ links, description: '  Власний опис  ', sourceDescriptions: [source('https://x.com/a', 'uk', 'Текст')] });
  assert.deepEqual(own.map(tab => tab.label), ['Опис каталогу', 'Twitter']);
  assert.equal(own[0].text, 'Власний опис');
  assert.deepEqual(descriptionTabs({ links, description: null, sourceDescriptions: [] }), []);
});

test('описи: абзаци й списки, мова тексту', () => {
  assert.deepEqual(descriptionBlocks('Перший абзац\nдругий рядок\n\n- раз\n• два\n\n1. один\n2) два\n— Пряма мова'), [
    { type: 'p', text: 'Перший абзац\nдругий рядок' },
    { type: 'ul', items: ['раз', 'два'] },
    { type: 'ol', items: ['один', 'два'] },
    { type: 'p', text: '— Пряма мова' },
  ]);
  assert.equal(detectLanguage('Привіт, це їхній канал'), 'uk');
  assert.equal(detectLanguage('Это их канал, ещё'), 'ru');
  assert.equal(detectLanguage('Hello there'), 'en');
  assert.equal(detectLanguage('ok'), '');
  // Addresses and @names do not count; Cyrillic without Russian markers is Ukrainian; bilingual bios are Ukrainian.
  assert.equal(detectLanguage('прайс : https://liyeol.carrd.co/#\nпатреон : https://www.patreon.com/cw/Liyeol'), 'uk');
  assert.equal(detectLanguage('Переклад хтивого контенту.'), 'uk');
  assert.equal(detectLanguage('Создан 02.01.20'), 'ru');
  assert.equal(detectLanguage("Тільки для 18+\n\nРеклама/зв'язок — @Shanovanii\nAdvertising/communication — @Shanovanii"), 'uk');
  assert.equal(detectLanguage('Shibari і всякі обговорення\nInst: @in.tension.maru'), 'uk');
  assert.equal(detectLanguage('The Ink Code. A visual journal of tattoo art.'), 'en');
});

test('перевірка даних: категорії — зі списку classification.ts, без повторів, у його порядку', () => {
  assert.deepEqual(validateChannels([{ ...base, categories: ['Анімації', 'Арт'] }]), []);
  assert.deepEqual(validateChannels([{ ...base, categories: [] }]), []);
  assert.match(validateChannels([{ ...base, categories: ['Арт', 'Нова'] }]).join('\n'), /«Нова» — немає в src\/lib\/classification\.ts/);
  const problems = validateChannels([
    { ...base, id: 'ch-00000001', slug: 'a', links: [{ platform: 'telegram', url: 'https://t.me/a' }], categories: ['Арт', 'Анімації'] },
    { ...base, id: 'ch-00000002', slug: 'b', links: [{ platform: 'telegram', url: 'https://t.me/b' }], categories: ['Арт', 'Арт'] },
    { ...base, id: 'ch-00000003', slug: 'c', links: [{ platform: 'telegram', url: 'https://t.me/c' }], categories: 'Арт' },
    { ...base, id: 'ch-00000004', slug: 'd', links: [{ platform: 'telegram', url: 'https://t.me/d' }], category: 'Арт' },
  ]);
  assert.equal(problems.length, 4, problems.join('\n'));
  assert.match(problems[0], /a: categories: не в порядку/);
  assert.match(problems[1], /b: categories: категорія двічі/);
  assert.match(problems[2], /c: categories: масив/);
  assert.match(problems[3], /d: category: замінено/);
});

test('перевірка даних: описи належать посиланням каналу, мова й дата — у форматі', () => {
  const tg = 'https://t.me/test';
  const problems = validateChannels([{ ...base, description: '', sourceDescriptions: [
    { url: 'https://t.me/other', language: 'uk', observedOn: '2026-12-01', text: 'а' },
    { url: tg, language: 'ua', observedOn: '01.12.2026', text: ' ' },
    { url: tg, language: 'uk', observedOn: '2026-12-01', text: 'б' },
    { url: tg, language: 'uk', observedOn: '2026-12-02', text: 'в' },
  ] }]);
  const has = text => assert.ok(problems.some(line => line.includes(text)), `${text}\n${problems.join('\n')}`);
  has('description: рядок або null');
  has('sourceDescriptions[0].url: «https://t.me/other» — не посилання цього проєкту');
  has('sourceDescriptions[1].language');
  has('sourceDescriptions[1].observedOn');
  has('sourceDescriptions[1].text');
  has('sourceDescriptions[3]: другий опис того самого посилання');
});

test('усі сторінки, шапка й підвал — однієї ширини з каталогом', () => {
  assert.match(file('src/layouts/BaseLayout.astro'), /--page-width: 1420px;/);
  const containers = {
    'src/pages/index.astro': '.home', 'src/pages/projects/index.astro': '.catalog-page',
    'src/pages/corners/index.astro': '.corners-page', 'src/pages/corners/[corner].astro': '.corner-page',
    'src/pages/projects/[slug].astro': '.page', 'src/pages/404.astro': '.not-found',
  };
  for (const [path, selector] of Object.entries(containers)) {
    const rule = new RegExp(`\\${selector} \\{[^}]*max-width: var\\(--page-width\\)`);
    assert.match(file(path), rule, path);
  }
  for (const path of ['src/layouts/BaseLayout.astro', ...Object.keys(containers)])
    assert.doesNotMatch(file(path), /[^(]max-width: 1[0-9]{3}px/, `${path}: ширина сторінки — лише через --page-width`);
});

test('підписники: відмінювання точного числа й кошик фільтра як у формі', () => {
  assert.deepEqual([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 101, 111, 1000].map(n => `${n} ${subscribersWord(n)}`), [
    '1 підписник', '2 підписники', '4 підписники', '5 підписників', '11 підписників', '12 підписників', '14 підписників',
    '21 підписник', '22 підписники', '25 підписників', '101 підписник', '111 підписників', '1000 підписників',
  ]);
  assert.equal(subscribersBucket({ below: 500 }), '500');
  assert.equal(subscribersBucket({ count: 320 }), '500', 'точне число — у найменший кошик форми над ним');
  assert.equal(subscribersBucket({ count: 500, below: 200 }), '1000', 'точне число важливіше за межу з форми');
  assert.equal(subscribersBucket({ count: 30000 }), '25000+');
  assert.equal(subscribersBucket(undefined), null);
  // For sorting a bound counts as the lower edge of its bucket: «до 3 000» goes below an exact 2 521, above «до 1 000».
  const audience = subscribers => ({ links: [{ platform: 'telegram', url: 'https://t.me/a', subscribers }] });
  assert.ok(subscribersValue(audience({ count: 2521 })) > subscribersValue(audience({ below: 3000 })));
  assert.ok(subscribersValue(audience({ below: 3000 })) > subscribersValue(audience({ below: 1000 })));
  assert.ok(subscribersValue(audience({ below: 200 })) > subscribersValue({ links: [] }));
  assert.deepEqual(channelFacets({ ...base, links: [{ platform: 'telegram', url: 'https://t.me/a', subscribers: { count: 1200, checkedAt: '2026-12-17' } }] }).subscribers, ['3000']);
});

test('категорії: анімації, 3D, арт, далі решта; канал кількох категорій — у кожній', () => {
  assert.deepEqual(categoryOrder.slice(0, 3), ['Анімації', '3D моделі та анімації', 'Арт']);
  const inCatalog = new Set(channels.flatMap(channel => channel.categories));
  for (const category of inCatalog) assert.ok(categoryOrder.includes(category), `«${category}» немає в categoryOrder`);
  assert.deepEqual(sortCategories(['Переклад', 'Нова', 'Арт', 'Анімації']), ['Анімації', 'Арт', 'Переклад', 'Нова']);
  const tg = count => [{ platform: 'telegram', url: `https://t.me/c${count}`, subscribers: { count } }];
  const list = [
    { ...base, id: 'ch-1', name: 'Репост', categories: ['Добірки'], links: tg(9000) },
    { ...base, id: 'ch-2', name: 'Малий арт', categories: ['Арт'], links: tg(100) },
    { ...base, id: 'ch-3', name: 'Великий арт', categories: ['Анімації', 'Арт'], links: tg(5000) },
    { ...base, id: 'ch-4', name: 'Тихий арт', categories: ['Арт'], links: tg(90000), inactive: { since: '2026-01-01' } },
    { ...base, id: 'ch-5', name: 'Нова', categories: ['Нова категорія'], links: tg(1) },
    { ...base, id: 'ch-6', name: 'Проза', categories: ['Проза'], links: tg(1) },
    { ...base, id: 'ch-7', name: 'Без категорії', categories: [], links: tg(1) },
  ];
  assert.deepEqual(categorySummary(list).map(item => [item.category, item.count]),
    [['Анімації', 1], ['Арт', 3], ['Проза', 1], ['Добірки', 1], ['Нова категорія', 1]]);
  assert.deepEqual(topChannels(list.filter(c => c.categories.includes('Арт'))).map(c => c.name), ['Великий арт', 'Малий арт', 'Тихий арт']);
  assert.deepEqual(channelFacets(list[2]).category, ['Анімації', 'Арт'], 'фільтр знаходить канал за кожною категорією');
});

test('аудиторія каналу — найбільша з його посилань, не обов’язково Telegram; ролі посилань перевіряються', () => {
  const artist = { ...base, links: [
    { platform: 'telegram', url: 'https://t.me/a', subscribers: { count: 294 } },
    { platform: 'instagram', url: 'https://www.instagram.com/a', subscribers: { below: 25000 } },
    { platform: 'twitter', url: 'https://x.com/a', subscribers: { count: 9000 } },
  ] };
  assert.equal(primarySubscribers(artist).link.platform, 'instagram', '«до 25 000» — понад 10 000, більше за 9 000');
  assert.equal(subscribersValue(artist), 10001);
  assert.deepEqual(channelFacets(artist).subscribers, ['25000']);
  const tie = { ...base, links: [{ platform: 'telegram', url: 'https://t.me/a', subscribers: { count: 50 } }, { platform: 'twitter', url: 'https://x.com/a', subscribers: { count: 50 } }] };
  assert.equal(primarySubscribers(tie).link.platform, 'telegram', 'за рівності — перше посилання');
  assert.equal(primarySubscribers({ links: [{ platform: 'telegram', url: 'https://t.me/a' }] }), null);

  assert.deepEqual(Object.keys(linkRoles), ['announcements', 'community', 'support', 'sales', 'backup', 'foreign']);
  const withRole = role => validateChannels([{ ...base, links: [{ platform: 'telegram', url: 'https://t.me/a', role }] }]);
  assert.deepEqual(withRole('announcements'), []);
  assert.match(withRole('official').join(), /links\[0\]\.role/);
  assert.match(file('src/components/ResourceLinks.astro'), /linkRoles\[link\.role\]/);
  assert.match(file('src/pages/projects/[slug].astro'), /<ResourceLinks channel=\{shown\}/);
});

test('неофіційний ресурс: лише адреса й назва, а про проєкт нічого не каже', () => {
  const foreign = { platform: 'youtube', url: 'https://www.youtube.com/@pro-nykh', role: 'foreign' };
  const own = { platform: 'telegram', url: 'https://t.me/a', private: true, subscribers: { count: 10 }, lastPost: { date: '2026-12-01', checkedAt: '2026-12-02' } };
  const channel = { ...base, links: [own, foreign] };
  assert.deepEqual(validateChannels([channel]), []);
  assert.match(validateChannels([{ ...channel, links: [foreign] }]).join(), /хоча б одне власне посилання/);
  assert.match(validateChannels([{ ...channel, links: [own, { ...foreign, subscribers: { count: 900 } }] }]).join(), /links\[1\]\.subscribers: не для неофіційного/);
  assert.deepEqual(channelFacets(channel).platform, ['telegram']);
  assert.equal(channelFacets(channel).privacy[0], 'full');
  assert.equal(subscribersValue({ links: [own, { ...foreign, subscribers: { count: 900 } }] }), 10);
  assert.equal(projectActivity(channel).state, 'active');
  assert.equal(projectActivity({ links: [{ ...own, inactive: { since: '2026-12-05' } }, foreign] }).since, '2026-12-05', 'жодне власне не працює');
  assert.equal(hasYoutube(channel), false);
  const authors = [{ id: 'au-1', kkhuiDeveloper: 'rozrobnyk' }, { id: 'au-2', kkhuiDeveloper: null }];
  assert.deepEqual(kkhuiPagesOf({ authorIds: ['au-1', 'au-2'], links: [] }, authors).map(page => page.url), [`${kkhuiSite}/developers/rozrobnyk/`]);
  assert.deepEqual(kkhuiPagesOf({ authorIds: ['au-1'], links: [{ url: `${kkhuiSite}/developers/rozrobnyk/` }] }, authors), []);
});

test('рівень ресурсу: мʼякший за проєкт, у підказці бейджа й біля посилання', () => {
  const boberma = { ...base, level: 'explicit', links: [
    { platform: 'telegram', url: 'https://t.me/BobermaGames' },
    { platform: 'youtube', url: 'https://www.youtube.com/@Bobermaa', level: 'none' },
  ] };
  assert.deepEqual(validateChannels([boberma]), []);
  assert.equal(resourceLevelNote(boberma), 'YouTube — без відвертого.');
  assert.equal(resourceLevelNote(base), '');
  const levelOf = (projectLevel, level) => validateChannels([{ ...base, level: projectLevel, links: [{ platform: 'telegram', url: 'https://t.me/a', level }] }]);
  assert.match(levelOf('erotic', 'explicit').join(), /відвертіший за рівень проєкту/);
  assert.match(levelOf('erotic', 'erotic').join(), /збігається з рівнем проєкту/);
  assert.match(levelOf(null, 'hard').join(), /links\[0\]\.level/);
  assert.deepEqual(levelOf(null, 'none'), [], 'рівень проєкту ще не визначено');
  // A project may have nothing explicit too: a YouTube reviewer of hentai games.
  assert.deepEqual(validateChannels([{ ...base, level: 'none', maxLevel: 'erotic', explicitness: 'partial' }]), []);
  assert.match(levelOf('none', 'light').join(), /відвертіший за рівень проєкту/);
  assert.deepEqual(validateChannels([{ ...base, level: 'none', explicitness: null }]), []);
  for (const wrong of [{ explicitness: 'full', maxLevel: 'erotic' }, { explicitness: 'partial' }])
    assert.match(validateChannels([{ ...base, level: 'none', ...wrong }]).join(), /explicitness: .*«Без відвертого»/);
  assert.match(validateChannels([{ ...base, level: 'none', maxLevel: 'none' }]).join(), /maxLevel «none»/);
  // The panel takes «all of it» away by itself; «partial» may lack the boldest, so the check says of it.
  assert.deepEqual(['full', 'partial'].map(explicitness => settled({ ...base, level: 'none', explicitness }).explicitness), [null, 'partial']);
  assert.match(file('src/components/BadgedCover.astro'), /resourceLevelNote\(channel\)/);
  assert.match(file('src/components/ResourceLinks.astro'), /levelLabels\[link\.level\]/);
});

test('сторінка проєкту: ліворуч обкладинка й позначки, праворуч ресурси, підписники — числом-бейджем', () => {
  assert.deepEqual(subscribersBadge({ count: 2481, checkedAt: '2026-12-17T10:00:00+02:00' }),
    { text: '2\u00a0481', label: '2\u00a0481 підписник', title: '2\u00a0481 підписник, перевірено 17 грудня 2026' });
  assert.deepEqual(subscribersBadge({ below: 3000 }), { text: '<3\u00a0000', label: 'до 3\u00a0000 підписників', title: 'до 3\u00a0000 підписників (за формою)' });
  assert.equal(subscribersBadge(undefined), null);
  const page = file('src/pages/projects/[slug].astro');
  assert.match(page, /<div class="about">[\s\S]*<CoverViewer[\s\S]*<ProjectTags[\s\S]*<aside class="side"[\s\S]*<ResourceLinks[\s\S]*<\/aside>/);
  assert.match(page, /grid-template-areas: 'about body side'/);
  assert.match(page, /'cover head' 'text text' 'resources resources' 'tags tags'/, 'на телефоні — одна колонка, ресурси одразу після опису');
  assert.doesNotMatch(page, /До каталогу/, 'те саме, що «Проєкти» в шапці');
});

test('рівень і неактивність: у картці — бейджами на обкладинці, на сторінці — лише серед відомостей', () => {
  assert.match(file('src/components/ChannelCard.astro'), /<BadgedCover channel=\{channel\}/);
  assert.match(file('src/components/BadgedCover.astro'), /silenceLabel\(channel\)[\s\S]*title=\{\[`\$\{silence\.text\}/);
  const page = file('src/pages/projects/[slug].astro');
  assert.doesNotMatch(page, /<BadgedCover/, 'аватар на сторінці без бейджів');
  assert.match(page, /<CoverViewer channel=\{channel\}/);
  const facts = file('src/components/ProjectTags.astro');
  assert.match(facts, /title: 'Відвертість', values: \[\s*\.\.\.\(channel\.level/);
  assert.match(facts, /title: 'Активність', values: silence/);
  // Every facet of the catalog has its place: the category above the name, the author beside the resources, the platforms and the audience among the resources.
  for (const facet of facetNames.filter(name => !['category', 'platform', 'subscribers', 'author'].includes(name))) assert.match(facts, new RegExp(`'${facet}'`), facet);
});

test('платний доступ: лише відомі значення, свій фільтр, бейдж і рядок у «Відомостях»', () => {
  assert.deepEqual(channelFacets(base).paywall, []);
  assert.deepEqual(channelFacets({ ...base, paywall: 'partial' }).paywall, ['partial']);
  assert.deepEqual(validateChannels([{ ...base, paywall: 'full' }]), []);
  for (const paywall of ['yes', null, true]) assert.ok(validateChannels([{ ...base, paywall }]).some(line => line.includes('paywall')), String(paywall));
  assert.match(file('src/components/BadgedCover.astro'), /paywallBadges\[channel\.paywall\]/);
  assert.match(file('src/components/ProjectTags.astro'), /paywallLabels/);
});

const rankOf = (names, query, about = '', links = '') => searchRank(searchIndex({ names, about, links }), parseSearch(query));

test('пошук: те саме слово кирилицею й латинкою, за літерами чи за англійською вимовою', () => {
  for (const [name, ...queries] of [
    ['Хтивий Архів', 'хтивий', 'khtyvyi', 'htyvyj', 'xtyvyi', 'arhiv', 'АРХІВ хтив', 'Khtyvyi arkhiv'],
    ['Хентайний крок', 'хентай', 'hentai', 'khentai', 'hentay'],
    ['Horny Jail', 'хорні джейл', 'horny jail', 'jai'],
    ['Cosplay Vibe', 'косплей', 'kosplei', 'вайб'],
    ['Сховище манґи', 'манга', 'манґа', 'manga', 'skhovyshche', 'shovysche'],
    ['Джакомо', 'jakomo', 'dzhakomo'],
    ['Намальовані цицьки', 'tsytsky', 'cycki'],
    ['Надія на SEX', 'секс', 'nadiia', 'nadiya', 'nadija'],
    ['КорТян0чки', 'кортяночки', 'kortyanochky'],
    ['𝕿𝖍𝖊 𝕴𝖓𝖐', 'ink', 'інк'], ['Культ цицьок', 'tsytsok', 'tsytsiok', 'cycyok'], ['Ешʼра', 'ешра', "еш'ра", 'eshra'], ['Purr-purr', 'пурр', 'purr'],
  ]) for (const query of queries) assert.notEqual(rankOf(name, query), null, `${name} ← ${query}`);
  for (const [name, query] of [['Анімації', 'аніме'], ['Арт', 'гарт'], ['Корзинка персиків', 'cycki'], ['Хтивий Архів', 'хтивий жовтень']])
    assert.equal(rankOf(name, query), null, `${name} ← ${query}`);
  assert.equal(rankOf('Будь-що', ' + '), 0, 'сам знак нічого не шукає');
});

test('пошук: назву кожного проєкту знайдено й за офіційною транслітерацією', () => {
  // One name is written upside down («ɐuʎʌ»): no transliteration of it.
  const missed = publishedChannels(channels).filter(channel => !/[ɐ-ʯ]/.test(channel.name)).filter(channel => {
    const index = searchIndex(searchTexts(channel));
    return [channel.name, slugify(channel.name).replaceAll('-', ' ')].some(query => searchRank(index, parseSearch(query)) === null);
  });
  assert.deepEqual(missed.map(channel => channel.name), []);
});

test('пошук: спершу збіг у назві, далі решта; обраний порядок не змінюється', () => {
  const found = (names, about, extra) => item({}, { search: searchIndex({ names, about, links: '' }), name: names.toLowerCase(), ...extra });
  const items = [found('Котики', 'Фурі', { updated: '3', subscribers: 9 }), found('Лисиці', 'спільнота для фурі', { updated: '2' }), found('Furry UA', '', { updated: '1' }), found('Берг', 'Косплей', { updated: '4' })];
  const names = (query, sort) => findItems(items, emptySelection(), query, sort).map(value => value.name);
  assert.deepEqual(names('фурі', 'updated'), ['furry ua', 'котики', 'лисиці']);
  assert.deepEqual(names('фурі', 'subscribers-desc')[0], 'котики');
  assert.deepEqual(names('', 'updated')[0], 'берг');
});

test('пошук: поля проєкту, імена з адрес і вставлене посилання', () => {
  assert.deepEqual(handlesOf('https://bsky.app/profile/kotyky.bsky.social'), ['kotyky']);
  assert.deepEqual(handlesOf('https://kotyky.carrd.co/'), ['kotyky']);
  assert.deepEqual(['https://t.me/+AbCdEf123', 'https://discord.gg/abcdef', 'https://www.pixiv.net/en/users/123'].flatMap(handlesOf), []);
  const index = searchIndex(searchTexts({
    ...base, name: 'Котики', aliases: ['Старі коти'], tags: ['Фурі'], level: 'erotic', depicted: ['femboys'], comment: 'Трохи мемів',
    links: [{ platform: 'youtube', url: 'https://www.youtube.com/@Pukhnasti', label: 'Другий' }, { platform: 'telegram', url: 'https://t.me/+AbCdEf123' }],
    sourceDescriptions: [{ url: 'https://t.me/x', text: 'Затишне місце' }],
  }));
  const rank = query => searchRank(index, parseSearch(query));
  for (const query of ['старі', 'пухнасті', '@Pukhnasti', 'https://youtube.com/@Pukhnasti/', 't.me/+AbCdEf123', 'youtube.com/@pukhnasti/videos', 't.me/']) assert.equal(rank(query), 0, query);
  for (const query of ['https://t.me/kotyky', 't.me/+abc123zzz']) assert.equal(rank(query), null, query);
  for (const query of ['арт', 'фурі', 'еротика', 'фембої', 'меми', 'затишне', 'ютуб', 'youtube', 'другий']) assert.ok(rank(query) >= 2, query);
  assert.equal(rank('abcdef'), null, 'код запрошення — не імʼя');
});

test('сторінки: номер в адресі, скільки їх і які номери видно', () => {
  assert.equal(writeQuery(emptySelection(), '', 'updated', 1).toString(), '', 'перша — без номера');
  assert.equal(readQuery(writeQuery(emptySelection(), '', 'updated', 3)).page, 3);
  for (const value of ['0', '-2', 'два', '']) assert.equal(readQuery(new URLSearchParams({ page: value })).page, 1, value);
  assert.deepEqual([0, 1, pageSize, pageSize + 1].map(pageCount), [1, 1, 1, 2]);
  const seen = (page, pages) => pageNumbers(page, pages).map(number => number ?? '…').join(' ');
  assert.equal(seen(2, 6), '1 2 3 4 5 6');
  assert.deepEqual([seen(4, 12), seen(5, 12), seen(9, 12), seen(12, 12)], ['1 2 3 4 5 … 12', '1 … 4 5 6 … 12', '1 … 8 9 10 11 12', '1 … 8 9 10 11 12']);
  for (let page = 1; page <= 9; page++) assert.ok(pageNumbers(page, 9).includes(page) && pageNumbers(page, 9).length === 7);
});

test('групи фільтрів: розгорнуті стоять першими, від категорії', () => {
  assert.equal(facetNames[0], 'category');
  assert.deepEqual(facetNames.slice(0, openFacets.length), [...openFacets]);
});
