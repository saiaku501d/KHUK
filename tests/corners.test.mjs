import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { facetGroups } from '../src/lib/facet-values.ts';
import { channelFacets } from '../src/lib/channels.ts';
import { categoryOrder } from '../src/lib/classification.ts';
import { cornerFacets, cornerProjects, corners, cornersProblems, cornerVideos, cornerWriters, filtersFrom, livingCorners } from '../src/lib/corners.ts';
import { isShort, videoLength, videoRow, videosProblems, videoTitle } from '../src/lib/videos.ts';
import { readVideos, videoSeconds } from '../scripts/lib/youtube.mjs';
import { syncVideos } from '../scripts/sync-videos.mjs';

const json = name => JSON.parse(readFileSync(new URL(`../src/data/${name}.json`, import.meta.url), 'utf8'));
const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const [channels, authors, tagGroups, videos] = ['channels', 'authors', 'tags', 'videos'].map(json);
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
  assert.equal(ids({ tags: ['Ігри'] }, { add: ['ch-00000004', 'ch-00000007'], without: ['ch-00000001'] }), '4', 'неперевіреного не додає й ручний список');
  assert.equal(ids({}), '');
});

test('фільтри кутка: лише названі й лише ті значення, що ділять його список; у короткому списку їх немає', () => {
  const list = [make(1, { tags: ['Фурі', 'Аніме'], categories: ['Арт'] }), make(2, { tags: ['Фурі'], categories: ['Арт'] }), make(3, { tags: ['Фурі'], categories: ['Арт'], level: 'nude' })];
  const facets = list.map(channelFacets);
  const groups = facetGroups(['category', 'tag', 'level'], facets, tagGroups, { telling: true });
  assert.deepEqual(groups.map(group => [group.name, group.values.map(item => item.value)]), [['tag', ['Аніме']], ['level', ['nude']]], 'спільний тег кутка нічого не ділить');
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

test('відео кутка: звичайні й короткі окремо, найновіші спершу, без зайвих і без чужих', () => {
  const list = [make(1, { links: [youtube()], activities: ['reviews'] }), make(2, { activities: ['blog'] })];
  const clip = (id, seconds, publishedAt, project = 'ch-00000001') => ({ id, project, title: id, publishedAt, seconds });
  const all = [clip('a', 600, '2026-12-01T00:00:00Z'), clip('b', 60, '2026-12-02T00:00:00Z'), clip('c', 700, '2026-12-03T00:00:00Z'), clip('d', 700, '2026-12-04T00:00:00Z', 'ch-00000002'), clip('e', 700, '2026-12-05T00:00:00Z')];
  const ids = found => [found.long, found.short].map(part => part.map(video => video.id).join(''));
  assert.deepEqual(ids(cornerVideos(corner({ videos: 'all', withoutVideos: ['e'] }), list, all)), ['ca', 'b']);
  assert.deepEqual(ids(cornerVideos(corner({ videos: 'long' }), list, all)), ['eca', '']);
  assert.deepEqual(ids(cornerVideos(corner(), list, all)), ['', '']);
  assert.deepEqual(cornerWriters(corner({ writers: { title: '', activities: ['reviews', 'news'] } }), list).map(item => [item.channel.id, item.does]), [['ch-00000001', ['Огляди']]]);
  assert.deepEqual(cornerWriters(corner(), list), []);
});

test('відео: довжина, назва без хештегів у кінці, перевірка файлу', () => {
  assert.deepEqual(['PT1M29S', 'PT1H6M34S', 'PT10M', 'P1DT1S', 'P0D', undefined].map(videoSeconds), [89, 3994, 600, 86401, 0, 0]);
  assert.deepEqual([89, 3994, 600].map(videoLength), ['1:29', '1:06:34', '10:00']);
  assert.deepEqual([isShort({ seconds: 180 }), isShort({ seconds: 181 })], [true, false]);
  assert.equal(videoTitle('Топ #1 ігор  #shorts #аніме '), 'Топ #1 ігор');
  assert.equal(videoTitle('#shorts'), '#shorts');
  const row = projects => videoRow([...projects].map((project, index) => ({ project, index })), 5).map(video => video.index).join('');
  assert.equal(row('aaaaabbb'), '01256', 'один канал не витісняє інших');
  assert.equal(row('aaaaaaa'), '01234', 'а сам займає весь рядок');
  assert.deepEqual(videosProblems(videos), []);
  assert.equal(videosProblems([{ id: 'коротке', project: '', title: ' ', publishedAt: '', seconds: 0 }]).length, 5);
});

test('sync:videos: останні відкриті відео каналів; чого не прочитано — лишається як було', async () => {
  const video = (id, day, duration, more = {}) => ({
    id, snippet: { title: `Відео ${id}`, publishedAt: `2026-12-${day}T10:00:00Z`, liveBroadcastContent: 'none', ...more.snippet }, contentDetails: { duration }, status: { privacyStatus: 'public', ...more.status },
  });
  const answers = {
    channels: () => ({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] }),
    playlistItems: () => ({ items: ['aaaaaaaaaaa', 'bbbbbbbbbbb', 'ccccccccccc', 'ddddddddddd'].map(videoId => ({ contentDetails: { videoId } })) }),
    videos: () => ({ items: [
      video('aaaaaaaaaaa', '01', 'PT10M'), video('bbbbbbbbbbb', '05', 'PT50S'),
      video('ccccccccccc', '06', 'P0D', { snippet: { liveBroadcastContent: 'upcoming' } }), video('ddddddddddd', '07', 'PT5M', { status: { privacyStatus: 'unlisted' } }),
    ] }),
  };
  const asked = [];
  const fetchJson = async url => {
    const { pathname, searchParams } = new URL(url);
    asked.push(url);
    if (searchParams.get('forHandle') === '@zlam') throw new Error('HTTP 500');
    return answers[pathname.split('/').at(-1)]();
  };
  assert.deepEqual((await readVideos({ by: 'forHandle', value: '@kotyky' }, fetchJson)).map(item => item.id), ['bbbbbbbbbbb', 'aaaaaaaaaaa']);
  assert.ok(asked.every(url => !/key=/.test(url)), 'ключ — не в адресі');
  assert.equal(await readVideos({ by: 'forHandle', value: '@nema' }, async () => ({ items: [] })), null);

  const list = [make(1, { links: [youtube()] }), make(2, { links: [youtube({ url: 'https://www.youtube.com/@zlam' })] }), make(3, { links: [youtube()], verified: false })];
  const old = [{ id: 'xxxxxxxxxxx', project: 'ch-00000002', title: 'Давнє', publishedAt: '2026-11-01T10:00:00Z', seconds: 300 }, { id: 'yyyyyyyyyyy', project: 'ch-00000001', title: 'Вилучене', publishedAt: '2026-11-02T10:00:00Z', seconds: 300 }];
  const result = await syncVideos(list, old, { fetchJson });
  assert.deepEqual(result.videos.map(item => [item.id[0], item.project.at(-1), item.seconds]), [['b', '1', 50], ['a', '1', 600], ['x', '2', 300]]);
  assert.deepEqual(result.report, { read: 1, failed: 1 });
  assert.deepEqual(videosProblems(result.videos), []);
});

test('сторінки кутків: у шапці й на головній, категорії ведуть у каталог', () => {
  assert.match(file('src/layouts/BaseLayout.astro'), /<a href="\/corners\/"[^>]*>Кутки<\/a>/);
  assert.match(file('src/pages/index.astro'), /<WayList items=\{corners\} \/>/);
  const page = file('src/pages/corners/index.astro');
  assert.match(page, /categorySummary\(channels\)/);
  assert.match(page, /container-type: inline-size/);
  // The list and its filters are the catalog's own.
  for (const path of ['src/pages/projects/index.astro', 'src/pages/corners/[corner].astro']) assert.match(file(path), /<CatalogList /, path);
});
