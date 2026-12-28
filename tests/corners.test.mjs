import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortText } from '../src/lib/descriptions.ts';
import { facetGroups } from '../src/lib/facet-values.ts';
import { channelFacets } from '../src/lib/channels.ts';
import { categoryOrder } from '../src/lib/classification.ts';
import { emptySelection, matches, readQuery, writeQuery } from '../src/lib/catalog-filter.ts';
import { cornerExclusions, cornerFacets, cornerFilters, cornerFirst, cornerPreviews, cornerProjects, corners, cornerLinks, cornersProblems, filtersFrom, livingCorners, mainOrder, previewSize } from '../src/lib/corners.ts';

const json = name => JSON.parse(readFileSync(new URL(`../src/data/${name}.json`, import.meta.url), 'utf8'));
const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const [channels, authors, tagGroups] = ['channels', 'authors', 'tags'].map(json);
const base = {
  categories: [], tags: [], kinds: [], origins: [], sources: null, styles: [], activities: [], traits: [], links: [], authorIds: [], depicted: [], interactions: [],
  level: null, explicitness: null, verified: true, updatedAt: '2026-12-01T10:00:00+02:00', submittedAt: null, sourceDescriptions: [], cover: null, coverNsfw: false,
};
const make = (number, fields) => ({ ...base, id: `ch-0000000${number}`, slug: `p-${number}`, name: `Проєкт ${number}`, ...fields });
const corner = fields => ({ id: 'x', name: 'Куток', lead: '', rule: {}, facets: [], ...fields });
const youtube = extra => ({ platform: 'youtube', url: 'https://www.youtube.com/@kotyky', ...extra });

test('кутки: правила, фільтри й посилання вказують на те, що є в даних', () => {
  const tags = tagGroups.flatMap(group => group.tags);
  assert.deepEqual(cornersProblems(corners, channels, categoryOrder, tags), []);
  assert.deepEqual(cornersProblems([corner({ rule: { categories: ['Нема'], tags: ['Нема'] }, facets: ['нема'], add: ['ch-нема'] })], channels, categoryOrder, tags),
    ['x: категорії «Нема» немає', 'x: тега «Нема» немає', 'x: фільтра «нема» немає', 'x: проєкту ch-нема немає']);
});

test('куток збирає проєкти за правилом, а ручний список — понад нього; неопублікованих немає', () => {
  const list = [
    make(1, { tags: ['Ігри'] }), make(2, { categories: ['Огляди'] }), make(3, { authorIds: ['au-1'] }), make(4, { authorIds: ['au-2'] }),
    make(5, { links: [youtube()] }), make(6, { links: [youtube({ inactive: { since: '2026-01-01' } })] }),
    make(7, { tags: ['Ігри'], verified: false }), make(8, { tags: ['Ігри'], inRussian: true }),
  ];
  const ids = (rule, more = {}) => cornerProjects(corner({ rule, ...more }), list, [{ id: 'au-1', kkhuiDeveloper: 'dev' }, { id: 'au-2', kkhuiDeveloper: null }]).map(item => item.id.at(-1)).join('');
  assert.equal(ids({ tags: ['Ігри'], categories: ['Огляди'], gameDevelopers: true }), '123');
  assert.equal(ids({ youtube: true }), '5', 'канал, що не працює, не рахується');
  assert.equal(cornerProjects(corner({ rule: { interactions: ['mm'], depicted: ['femboys'] } }), [make(1, { interactions: ['mm'] }), make(2, { depicted: ['femboys'] }), make(3, { depicted: ['men'], interactions: ['solo', 'mf'] })]).length, 2);
  assert.equal(ids({ tags: ['Ігри'] }, { add: ['ch-00000004', 'ch-00000007'] }), '14', 'неперевіреного не додає й ручний список');
  list[0].notInCorners = ['x'];
  list[4].notInCorners = ['games'];
  assert.equal(ids({ tags: ['Ігри'], youtube: true }), '5', 'позначка на проєкті прибирає лише з названого кутка');
  assert.equal(ids({}), '');
});

test('фільтри кутка: лише названі й лише ті значення, що ділять його список; у короткому списку їх немає', () => {
  const list = [make(1, { tags: ['Фурі', 'Аніме й манґа'], categories: ['Арт'] }), make(2, { tags: ['Фурі'], categories: ['Арт'] }), make(3, { tags: ['Фурі'], categories: ['Арт'], level: 'nude' })];
  const facets = list.map(channelFacets);
  const groups = facetGroups(['category', 'tag', 'level'], facets, tagGroups, { telling: true });
  assert.deepEqual(groups.map(group => [group.name, group.values.map(item => item.value)]), [['tag', ['Аніме й манґа']], ['level', ['nude']]], 'спільний тег кутка нічого не ділить');
  assert.deepEqual(facetGroups(['category', 'tag'], facets, tagGroups).map(group => group.values.length), [1, 2], 'у каталозі — усі значення');
  const own = corner({ facets: ['tag'] });
  assert.equal(filtersFrom, 4);
  assert.deepEqual(cornerFacets(own, list), []);
  assert.deepEqual(cornerFacets(own, [...list, make(4)]), ['tag']);
  for (const { corner: real, projects } of livingCorners(channels, authors)) for (const group of facetGroups(cornerFacets(real, projects), projects.map(channelFacets), tagGroups, { telling: true })) {
    assert.ok(real.facets.includes(group.name), `${real.id}: ${group.name}`);
    for (const item of group.values) assert.ok(item.count > 0 && item.count < projects.length, `${real.id}: ${item.label}`);
  }
});

test('каталог підказує куток за фільтром його теми; решта фільтрів кутка — під «Ще фільтри»', () => {
  assert.deepEqual(cornerFilters(corner({ rule: { categories: ['Косплей'], tags: ['Косплей', 'Ігри'], youtube: true } })), ['category=Косплей', 'tag=Косплей', 'tag=Ігри', 'platform=youtube']);
  for (const real of corners) assert.ok(cornerFilters(real).length > 0, real.id);
  const known = new Set(channels.map(channelFacets).flatMap(facets => Object.entries(facets).flatMap(([name, values]) => values.map(value => `${name}=${value}`))));
  for (const { corner: real } of livingCorners(channels, authors)) assert.ok(cornerFilters(real).some(filter => known.has(filter)), `${real.id}: жодного такого фільтра в каталозі`);
  assert.deepEqual(cornerFilters(corners.find(item => item.id === 'gay')), ['depicted=femboys', 'interactions=mm']);
  for (const { corner: real, projects } of livingCorners(channels, authors)) if (real.pick) {
    assert.ok(projects.some(channel => channelFacets(channel)[real.pick.facet].includes(real.pick.value)), `${real.id}: кнопка фільтра нічого не знаходить`);
    assert.ok(real.facets.includes(real.pick.facet), `${real.id}: фільтр кнопки — серед головних`);
  }
  assert.ok(corners.find(item => item.id === 'cosplay').facets.includes('origin'), 'власне й добірки');
  assert.match(file('src/pages/projects/index.astro'), /corners=\{corners\}/);
  assert.match(file('src/components/CatalogFacets.astro'), /Ще фільтри/);
});

test('блоки вгорі кутка: словами опису проєкту, а поки його немає — своїми; без живого посилання блоку немає', () => {
  const site = extra => [{ platform: 'website', url: 'https://example.com/', ...extra }];
  const own = corner({ links: [1, 2, 3, 4].map(number => ({ project: `ch-0000000${number}`, title: '', label: '', action: '', text: 'Свій текст.' })) });
  const list = [make(1, { links: site(), description: `Перше речення. ${'Довге'.repeat(60)}.\nДругий абзац.` }), make(2, { links: site(), description: null }), make(3, { links: site({ inactive: { since: '2026-01-01' } }) })];
  assert.deepEqual(cornerLinks(own, list).map(link => [link.channel.id, link.text]), [['ch-00000001', 'Перше речення.'], ['ch-00000002', 'Свій текст.']]);
  assert.deepEqual(cornerLinks(corner(), list), []);
  assert.equal(shortText('Одне. Друге від 5 тис. грн. «Третє»?\nНі.'), 'Одне. Друге від 5 тис. грн. «Третє»?');
  assert.equal(shortText(null), '');
});

test('сторінки кутків: у шапці й на головній, категорії ведуть у каталог', () => {
  assert.match(file('src/layouts/BaseLayout.astro'), /<a href="\/corners\/"[^>]*>Кутки<\/a>/);
  assert.match(file('src/pages/index.astro'), /<WayList items=\{corners\} \/>/);
  const page = file('src/pages/corners/index.astro');
  assert.match(page, /categorySummary\(channels\)/);
  assert.match(page, /<CardRow channels=/);
  assert.match(file('src/components/CardRow.astro'), /container-type: inline-size/);
  assert.match(page, /<CornerNav \/>/);
  assert.match(file('src/pages/corners/[corner].astro'), /<CornerNav current=\{corner\.id\} \/>/);
  // The list and its filters are the catalog's own.
  for (const path of ['src/pages/projects/index.astro', 'src/pages/corners/[corner].astro']) assert.match(file(path), /<CatalogList /, path);
});

test('добірки: у кутках за темою спершу приховані, у кутках за категоріями — ні', () => {
  const list = [make(1, { categories: ['Арт'] }), make(2, { categories: ['Добірки'] }), make(3, { categories: ['Добірки', 'Ініціативи'] }), make(4, { categories: ['Арт'] })];
  const hidden = { category: ['Добірки'] };
  const first = (fields, projects = list) => cornerFirst(corner(fields), projects).map(item => item.id.at(-1)).join('');
  assert.deepEqual(cornerExclusions(corner({ rule: { tags: ['Фурі'] } }), list), hidden);
  assert.deepEqual(cornerExclusions(corner({ rule: { categories: ['Косплей'], tags: ['Косплей'] } }), list), hidden);
  assert.deepEqual(cornerExclusions(corner({ rule: { categories: ['Ініціативи'] } }), list), {});
  assert.deepEqual(cornerExclusions(corner({ rule: { categories: ['Добірки'], tags: ['Фурі'] } }), list), {});
  assert.deepEqual(cornerExclusions(corner({ rule: { tags: ['Фурі'] } }), list.slice(0, 3)), {}, 'короткий список не має фільтрів, щоб їх повернути');
  assert.deepEqual(cornerExclusions(corner({ rule: { tags: ['Фурі'] } }), [2, 3, 5, 6].map(number => make(number, { categories: ['Добірки'] }))), {}, 'самі добірки');
  assert.equal(first({ rule: { tags: ['Фурі'] } }), '14');
  assert.equal(first({ rule: { tags: ['Фурі'] }, links: [{ project: 'ch-00000003' }] }), '134', 'про кого куток розповідає, той лишається');
  assert.equal(first({ rule: { categories: ['Ініціативи'] } }), '1234');
  assert.deepEqual(list.filter(item => matches({ facets: channelFacets(item) }, { include: {}, exclude: hidden })).length, 2);
  // The filter can be taken off in every corner that has it.
  for (const { corner: real, projects } of livingCorners(channels, authors)) if (cornerExclusions(real, projects).category) assert.ok(real.facets.includes('category'), real.id);
});

test('передпоказ кутків: проєкт лише в одному, спершу в головному, неповний рядок доповнюється', () => {
  assert.deepEqual([...mainOrder].sort(), corners.map(item => item.id).sort(), 'кожен куток має місце в порядку');
  const block = (id, ...projects) => ({ corner: corners.find(item => item.id === id), projects });
  const people = (number, count) => ({ links: [{ platform: 'telegram', url: `https://t.me/test_${number}`, subscribers: { count } }] });
  const [both, more, art, animation] = [
    make(1, { categories: ['Арт', 'Анімації'], ...people(1, 900) }), make(2, { categories: ['Арт', 'Анімації'], ...people(2, 800) }),
    make(3, { categories: ['Арт'], ...people(3, 100) }), make(4, { categories: ['Анімації'], ...people(4, 850) }),
  ];
  const rows = size => Object.fromEntries([...cornerPreviews([block('art', both, more, art), block('animation', both, more, animation)], size)]
    .map(([id, projects]) => [id, projects.map(item => item.id.at(-1)).join('')]));
  assert.deepEqual(rows(3), { animation: '142', art: '3' }, 'анімація рідкісніша за арт, хоч арт і показано раніше');
  assert.deepEqual(rows(2), { animation: '14', art: '32' }, 'не вмістився в головному — доповнює інший');
  const shown = [...cornerPreviews(livingCorners(channels, authors)).values()];
  assert.ok(shown.every(row => row.length <= previewSize));
  assert.equal(new Set(shown.flat()).size, shown.flat().length, 'на справжніх даних повторів немає');
});

test('адреса списку, що спершу щось приховує: початковий вигляд без параметрів, знятий фільтр — «all=1»', () => {
  const usual = { category: ['Добірки'] };
  const read = query => readQuery(new URLSearchParams(query), usual).selection;
  const write = selection => writeQuery(selection, '', 'updated', 1, usual).toString();
  assert.deepEqual(read(''), { include: {}, exclude: usual });
  assert.equal(write(read('')), '');
  assert.deepEqual(read('all=1'), emptySelection());
  assert.equal(write(emptySelection()), 'all=1');
  for (const selection of [
    { include: { activity: ['commissions'] }, exclude: { category: ['Добірки'] } }, { include: { category: ['Добірки'] }, exclude: {} },
    { include: {}, exclude: { category: ['Арт', 'Добірки'].reverse() } }, { include: {}, exclude: { category: ['Арт'] } },
  ]) assert.deepEqual(Object.fromEntries(Object.entries(read(write(selection))).map(([key, value]) => [key, { ...value, ...(value.category && { category: [...value.category].sort() }) }])),
    { include: selection.include, exclude: { ...selection.exclude, ...(selection.exclude.category && { category: [...selection.exclude.category].sort() }) } }, write(selection));
  assert.equal(writeQuery(emptySelection(), '', 'updated').toString(), '', 'каталог нічого не приховує');
});
