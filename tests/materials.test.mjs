import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cornerMaterials, corners } from '../src/lib/corners.ts';
import { firstRow, isShort, materialBlocks, materialsOf, materialsProblems, materialTitle, moderatorFields, removedProblems, videoLength, videoUrl, youtubeId } from '../src/lib/materials.ts';
import { searchTexts } from '../src/lib/search-texts.ts';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { addMaterial, choiceOf, materialFromForm, outWithoutProject, parsePost, restoreMaterial, saveChoices, takeShorts, withKkhuiNews, withOwners, withoutProject, withVideos } from '../scripts/lib/materials.mjs';
import { materialFields, mergeMaterials } from '../scripts/merge-materials.mjs';
import { readVideos, videoSeconds } from '../scripts/lib/youtube.mjs';
import { linksFromForm } from '../scripts/lib/channel-editor.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';
import { readGuestVideos, readProjectVideos } from '../scripts/sync-videos.mjs';

const file = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const base = {
  categories: [], tags: [], kinds: [], origins: [], sources: null, styles: [], activities: [], traits: [], links: [], authorIds: [], depicted: [], interactions: [],
  level: null, explicitness: null, verified: true, updatedAt: '2026-12-01T10:00:00+02:00', submittedAt: null, sourceDescriptions: [], cover: null, coverNsfw: false,
  aliases: undefined, comment: null, description: null,
};
const youtube = { platform: 'youtube', url: 'https://www.youtube.com/@kotyky' };
const telegram = { platform: 'telegram', url: 'https://t.me/kotyky' };
const make = (number, links = [youtube, telegram], more = {}) => ({ ...base, id: `ch-0000000${number}`, slug: `p-${number}`, name: `Проєкт ${number}`, links, ...more });
const id = letter => letter.repeat(11);
const video = (letter, fields = {}) => ({ url: videoUrl(id(letter)), project: 'ch-00000001', title: letter, publishedAt: '2026-12-01T10:00:00Z', seconds: 600, ...fields });
const post = (number, fields = {}) => ({ url: `https://t.me/kotyky/${number}`, project: 'ch-00000001', title: `Допис ${number}`, publishedAt: '2026-12-01', ...fields });
const letters = list => list.map(item => youtubeId(item.url)?.[0] ?? item.url.split('/').at(-1)).join('');
const projects = [{ id: 'ch-00000001' }, { id: 'ch-00000002' }].map(item => item.id);
const tagGroups = JSON.parse(file('src/data/tags.json'));
const tags = tagGroups.flatMap(group => group.tags);

test('матеріали: адреса відео в будь-якому вигляді, довжина, назва без хештегів, перевірка файлу', () => {
  for (const url of ['https://youtu.be/abcdefghijk?si=1', 'https://m.youtube.com/watch?v=abcdefghijk&t=5', 'https://www.youtube.com/shorts/abcdefghijk']) assert.equal(youtubeId(url), 'abcdefghijk');
  for (const url of ['https://www.youtube.com/@kotyky', 'https://t.me/kotyky/1', 'https://evil.example/watch?v=abcdefghijk']) assert.equal(youtubeId(url), null);
  assert.deepEqual(['PT1M29S', 'PT1H6M34S', 'PT10M', 'P1DT1S', 'P0D', undefined].map(videoSeconds), [89, 3994, 600, 86401, 0, 0]);
  assert.deepEqual([89, 3994, 600].map(videoLength), ['1:29', '1:06:34', '10:00']);
  assert.deepEqual([video('a', { seconds: 180 }), video('a', { seconds: 181 }), post(1)].map(isShort), [true, false, false]);
  assert.equal(materialTitle('Топ #1 ігор  #shorts #аніме '), 'Топ #1 ігор');
  assert.equal(materialTitle('#shorts'), '#shorts');
  assert.deepEqual(materialsProblems([video('a', { show: 'corners', type: 'review', tags: ['Ігри'], game: 'Гра', featured: true, unchecked: true }), post(1, { gone: '2026-12-02' })], { projects, tags }), []);
  const problems = materialsProblems([
    video('a'), video('a'), { ...video('b'), url: 'https://youtu.be/bbbbbbbbbbb' }, post(1, { project: 'ch-нема', title: ' ', publishedAt: 'вчора' }),
    post(2, { show: 'всюди', type: 'x', tags: ['Нема'], game: ' ', featured: false, unchecked: false, seconds: 0 }), post(3, { url: 'https://mega.nz/file/1' }),
  ], { projects, tags });
  for (const part of ['url двічі', 'url: має бути', 'project:', 'title:', 'publishedAt:', 'show:', 'type:', 'tags:', 'game:', 'featured:', 'unchecked:', 'seconds:', 'файлообмінники'])
    assert.ok(problems.some(line => line.includes(part)), part);
});

test('показ: спершу обрані, далі нові; без прихованих, зниклих і тих, чий ресурс не працює', () => {
  const day = number => ({ publishedAt: `2026-12-0${number}T10:00:00Z` });
  const all = [video('a', day(1)), video('b', { ...day(2), show: 'hidden' }), video('c', { ...day(3), gone: '2026-12-04' }), video('d', day(4)), video('e', { ...day(1), featured: true }), video('f', { project: 'ch-00000002' }), post(7, day(5))];
  assert.equal(letters(materialsOf([make(1)], all)), 'e7da');
  assert.equal(letters(materialsOf([make(1, [{ ...youtube, inactive: { since: '2026-12-01' } }, telegram])], all)), '7');
  assert.equal(letters(materialsOf([make(1, undefined, { verified: false })], all)), '');
  const row = marks => firstRow([...marks].map((project, index) => ({ project: project.toLowerCase(), index, ...(project === project.toUpperCase() ? { featured: true } : {}) })), 5).map(item => item.index).join('');
  assert.equal(row('aaaaabbb'), '01256', 'один канал не витісняє інших');
  assert.equal(row('aaaaaaa'), '01234', 'а сам займає весь рядок');
  assert.equal(row('AAAAbbb'), '01234', 'обрані лишаються');
  const blocks = materialBlocks(materialsOf([make(1)], [video('a'), video('b', { seconds: 50 }), post(1, { type: 'review' }), post(2, { type: 'devlog' }), post(3)]));
  assert.deepEqual(blocks.map(block => [block.title, letters(block.list)]), [['Відео', 'a'], ['Короткі відео', 'b'], ['Текстові огляди', '1'], ['Девлоґи й дописи', '23']]);
});

test('кутки беруть лише розібране: ігровий — за темою, «Відео» — кожне відео', () => {
  const [games, videos, furry] = ['games', 'video', 'furry'].map(name => corners.find(item => item.id === name));
  const all = [
    video('a', { show: 'corners', tags: ['Ігри'] }), video('b', { show: 'corners', tags: ['Аніме й манґа'] }), video('c', { tags: ['Ігри'] }), video('d', { show: 'project', tags: ['Ігри'] }),
    video('e', { show: 'corners' }), post(1, { show: 'corners', tags: ['Ігри'] }), post(2, { show: 'corners' }),
  ];
  const seen = corner => [...letters(cornerMaterials(corner, [make(1)], all))].sort().join('');
  assert.equal(seen(games), '1a');
  assert.equal(seen(videos), 'abe');
  assert.equal(seen(furry), '');
  const about = searchTexts(make(1), [video('a', { title: 'Огляд печери #shorts', game: 'Lona RPG', show: 'corners' }), video('b', { title: 'Чорновик' }), video('f', { title: 'Чуже', project: 'ch-00000002', show: 'corners' })]).about;
  assert.match(about, /Огляд печери Lona RPG/, 'проєкт знаходиться за грою, про яку він розповідає');
  assert.doesNotMatch(about, /Чорновик|Чуже/);
});

test('sync:videos: усі сторінки каналу; вибране редактором лишається, зникле — позначається', async () => {
  const item = (letter, duration, more = {}) => ({
    id: id(letter), snippet: { title: `Нова ${letter}`, publishedAt: '2026-12-05T10:00:00Z', liveBroadcastContent: 'none', ...more.snippet }, contentDetails: { duration }, status: { privacyStatus: 'public', ...more.status },
  });
  const items = { a: item('a', 'PT10M'), b: item('b', 'PT50S'), c: item('c', 'P0D', { snippet: { liveBroadcastContent: 'upcoming' } }), d: item('d', 'PT5M', { status: { privacyStatus: 'unlisted' } }) };
  const asked = [];
  const fetchJson = async url => {
    asked.push(url);
    const { pathname, searchParams } = new URL(url);
    if (searchParams.get('forHandle') === '@zlam') throw new Error('HTTP 500');
    if (searchParams.get('forHandle') === '@nema') return { items: [] };
    if (pathname.endsWith('/channels')) return { items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] };
    if (pathname.endsWith('/videos')) return { items: searchParams.get('id').split(',').map(value => items[value[0]]) };
    const page = searchParams.get('pageToken') ? ['c', 'd'] : ['a', 'b'];
    return { items: page.map(letter => ({ contentDetails: { videoId: id(letter) } })), ...(searchParams.get('pageToken') ? {} : { nextPageToken: 'P2' }) };
  };
  assert.deepEqual((await readVideos({ by: 'forHandle', value: '@kotyky' }, fetchJson)).map(found => found.id[0]).join(''), 'ab', 'закриті й майбутні — ні');
  assert.ok(asked.some(url => url.includes('pageToken=P2')) && asked.every(url => !/key=/.test(url)));
  assert.equal(await readVideos({ by: 'forHandle', value: '@nema' }, fetchJson), null);

  const list = [make(1), make(2, [{ ...youtube, url: 'https://www.youtube.com/@zlam' }]), make(3, undefined, { verified: false })];
  const { found, report } = await readProjectVideos(list, { fetchJson });
  assert.deepEqual([[...found.keys()], report], [['ch-00000001'], { read: 1, failed: 1, skipped: 0 }]);
  const before = [
    video('a', { title: 'Стара', show: 'corners', type: 'review', tags: ['Ігри'], game: 'Гра', featured: true, gone: '2026-12-02' }), video('x', { show: 'project' }),
    video('y', { project: 'ch-00000002' }), post(5),
  ];
  const after = withVideos(before, found, { today: '2026-12-06' });
  const of = letter => after.find(entry => letters([entry]) === letter);
  assert.equal(after.length, 5);
  assert.deepEqual(of('a'), { ...video('a', { title: 'Нова a', publishedAt: '2026-12-05T10:00:00Z' }), show: 'corners', type: 'review', tags: ['Ігри'], game: 'Гра', featured: true });
  assert.deepEqual([of('b').seconds, of('b').show], [50, undefined], 'нове чекає розбору');
  assert.deepEqual([of('x').gone, of('x').show], ['2026-12-06', 'project']);
  assert.deepEqual([of('y'), of('5')], [before[2], before[3]], 'не прочитане лишається як було');
  assert.deepEqual(withVideos(after, found, { today: '2026-12-09' }), after, 'другий запуск нічого не змінює');
});

test('«Не збирати відео»: канал пропускається, наявне лишається; позначка лише для YouTube', async () => {
  const old = { platform: 'youtube', url: 'https://www.youtube.com/@davnii', skipVideos: true };
  const asked = [];
  const fetchJson = async url => {
    asked.push(url);
    if (url.includes('/channels')) return { items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] };
    return url.includes('/videos') ? { items: [] } : { items: [] };
  };
  const only = await readProjectVideos([make(1, [old])], { fetchJson });
  assert.deepEqual([asked.length, only.found.size, only.report], [0, 0, { read: 0, failed: 0, skipped: 1 }]);
  assert.deepEqual(withVideos([video('a')], only.found, { today: '2026-12-06', partial: only.partial }), [video('a')]);
  const both = await readProjectVideos([make(1, [youtube, old])], { fetchJson });
  assert.deepEqual([both.found.has('ch-00000001'), asked.some(url => url.includes('davnii'))], [true, false]);
  assert.equal(withVideos([video('a')], both.found, { today: '2026-12-06', partial: both.partial })[0].gone, undefined, 'може бути з пропущеного каналу');

  const form = fields => linksFromForm(new URLSearchParams(fields))[0];
  assert.equal(form({ 'link.0.url': old.url, 'link.0.skipVideos': '1' }).skipVideos, true);
  assert.equal('skipVideos' in form({ 'link.0.url': 'https://t.me/kotyky', 'link.0.skipVideos': '1' }), false);
  const problems = link => validateChannels([make(1, [link])], undefined, []).filter(line => line.includes('skipVideos')).length;
  assert.deepEqual([problems(old), problems({ ...old, skipVideos: false }), problems({ ...telegram, skipVideos: true })], [0, 1, 1]);
});

test('sync:kkhui: девлоґи з каналів, що є в каталозі; вибір редактора не змінюється', () => {
  const games = [{ id: 'g1', slug: 'hra', title: 'Гра', originalTitle: 'Game' }];
  const news = [{ gameId: 'g1', url: 'https://t.me/Kotyky/7', title: 'Демо', date: '2026-11-01', text: 'Довгий текст' }, { gameId: 'g1', url: 'https://t.me/chuzhi/8', title: 'Чуже', date: '2026-11-01' }];
  const { materials, added } = withKkhuiNews([], news, games, [make(1)]);
  assert.deepEqual(added, ['Демо']);
  assert.deepEqual(materials, [{ url: 'https://t.me/Kotyky/7', project: 'ch-00000001', title: 'Демо', publishedAt: '2026-11-01', kkhui: 'https://khtyva-ihroteka.saik0.workers.dev/games/hra/', show: 'corners', type: 'devlog', tags: ['Ігри'], game: 'Гра' }]);
  const again = withKkhuiNews([{ ...materials[0], show: 'hidden', type: undefined, game: 'Моя' }], [{ ...news[0], title: 'Демо 2' }], games, [make(1)]);
  assert.deepEqual([again.added, again.materials[0].title, again.materials[0].show, again.materials[0].type, again.materials[0].game], [[], 'Демо 2', 'hidden', undefined, 'Моя']);
});

test('новий матеріал за адресою: назва, дата й проєкт — з допису чи відео', async () => {
  const html = '<div class="tgme_widget_message_text js-message_text" dir="auto"><br/>Огляд <b>гри</b> &amp; думки<br/>далі</div><a class="tgme_widget_message_date" href="#"><time datetime="2026-07-01T22:30:00+00:00">';
  assert.deepEqual(parsePost(html), { publishedAt: '2026-07-02T01:30:00+03:00', title: 'Огляд гри & думки' });
  assert.equal(parsePost('<div>Post not found</div>'), null);
  const read = (fields, more = {}) => materialFromForm(new URLSearchParams(fields), { channels: [make(1), make(2, [{ platform: 'website', url: 'https://kotyky.example/' }])], fetchPage: async () => html, fetchJson: async url => (url.includes('/videos')
    ? { items: [{ id: id('a'), snippet: { title: 'Відео', publishedAt: '2026-12-05T10:00:00Z', liveBroadcastContent: 'none', channelId: 'UC1' }, contentDetails: { duration: 'PT5M' }, status: { privacyStatus: 'public' } }] }
    : { items: [{ id: 'UC1', snippet: { title: 'Канал', customUrl: more.handle ?? '@kotyky' } }] }), ...more });
  assert.deepEqual(await read({ url: 'https://t.me/s/Kotyky/15?single' }), { url: 'https://t.me/Kotyky/15', project: 'ch-00000001', title: 'Огляд гри & думки', publishedAt: '2026-07-02T01:30:00+03:00' });
  assert.deepEqual(await read({ url: `https://youtu.be/${id('a')}` }), { url: videoUrl(id('a')), project: 'ch-00000001', title: 'Відео', publishedAt: '2026-12-05T10:00:00Z', seconds: 300 });
  await assert.rejects(read({ url: `https://youtu.be/${id('a')}`, project: 'ch-00000001' }, { handle: '@chuzhyi' }), /Каналу «Канал» немає[\s\S]*Автора немає в каталозі/, 'лише власні ресурси авторів');
  assert.deepEqual(await read({ url: 'https://kotyky.example/post', project: 'ch-00000002', title: 'Стаття', date: '2026-01-02' }), { url: 'https://kotyky.example/post', project: 'ch-00000002', title: 'Стаття', publishedAt: '2026-01-02' });
  for (const [fields, message] of [[{ url: 'https://mega.nz/x' }, /файлообмінники/], [{ url: 'https://t.me/kotyky' }, /адреса самого допису/], [{ url: 'https://t.me/+AbCdEf12345/3' }, /адреса самого допису|немає/], [{ url: 'https://t.me/chuzhi/3' }, /немає серед ресурсів/], [{ url: 'https://kotyky.example/x' }, /Виберіть проєкт/]])
    await assert.rejects(read(fields), message, fields.url);
  assert.throws(() => addMaterial([post(1)], post(1)), /уже є/);
  assert.deepEqual([withoutProject([post(1)], 'ch-00000001', 'ch-00000002')[0].project, withoutProject([post(1)], 'ch-00000001').length], ['ch-00000002', 0]);
});

test('автор поза каталогом: матеріал з імʼям і каналом, лише в кутках, доки канал не стане ресурсом проєкту', async () => {
  const fetchJson = async url => (url.includes('/videos')
    ? { items: [{ id: id('g'), snippet: { title: 'Гість', publishedAt: '2026-12-05T10:00:00Z', liveBroadcastContent: 'none', channelId: 'UC2' }, contentDetails: { duration: 'PT5M' }, status: { privacyStatus: 'public' } }].filter(item => url.includes(item.id)) }
    : { items: [{ id: 'UC2', snippet: { title: 'Гостьовий канал', customUrl: '@hist' } }] });
  const post = '<div class="tgme_widget_message_text">Допис</div><a class="tgme_widget_message_date"><time datetime="2026-07-01T10:00:00+00:00">';
  const fetchPage = async url => (url.includes('/7') ? post : '<div class="tgme_page_title"><span>Гостьовий Telegram</span></div>');
  const read = (fields, more = {}) => materialFromForm(new URLSearchParams({ guest: '1', ...fields }), { channels: [make(1)], fetchPage, fetchJson, ...more });
  const guest = await read({ url: `https://youtu.be/${id('g')}` });
  assert.deepEqual(guest, { url: videoUrl(id('g')), author: { name: 'Гостьовий канал', url: 'https://www.youtube.com/@hist' }, title: 'Гість', publishedAt: '2026-12-05T10:00:00Z', seconds: 300, show: 'corners' });
  assert.deepEqual((await read({ url: 'https://t.me/hist/7' })).author, { name: 'Гостьовий Telegram', url: 'https://t.me/hist' });
  assert.equal((await read({ url: 'https://t.me/kotyky/7' })).project, 'ch-00000001', 'канал каталогу — матеріал проєкту');
  await assert.rejects(read({ url: 'https://kotyky.example/x' }), /Виберіть проєкт/);
  const candidates = [{ id: 'cd-1', name: 'Гість', links: [{ url: 'https://www.youtube.com/channel/UC2' }] }];
  await assert.rejects(read({ url: guest.url }, { candidates }), error => error.candidate.id === 'cd-1');
  assert.equal((await read({ url: guest.url, candidate: 'cd-1' }, { candidates })).author.name, 'Гостьовий канал');

  const rules = { projects, tags };
  assert.deepEqual(materialsProblems([guest], rules), []);
  for (const [change, part] of [[{ project: 'ch-00000001' }, 'лише без project'], [{ author: { name: ' ', url: 'https://mega.nz/x' } }, 'author.name'], [{ author: { name: 'x', url: 'https://mega.nz/x' } }, 'author.url'], [{ show: 'project' }, 'сторінки проєкту']])
    assert.ok(materialsProblems([{ ...guest, ...change }], rules).some(line => line.includes(part)), part);
  const [videos, games] = ['video', 'games'].map(name => corners.find(item => item.id === name));
  const all = [guest, { ...guest, url: videoUrl(id('h')), show: 'hidden' }, { ...guest, url: videoUrl(id('i')), gone: '2026-12-01' }];
  assert.deepEqual([letters(cornerMaterials(videos, [make(1)], all)), letters(cornerMaterials(games, [make(1)], all)), letters(materialsOf([make(1)], all))], ['g', '', '']);

  const old = { ...guest, title: 'Стара назва' };
  const lost = { ...guest, url: videoUrl(id('z')) };
  const guests = await readGuestVideos([old, lost, video('a')], { fetchJson });
  assert.deepEqual([...guests].map(([url, found]) => [youtubeId(url)[0], found?.title ?? null]), [['g', 'Гість'], ['z', null]], 'перевіряються лише відео гостей');
  const after = withVideos([old, lost], new Map(), { today: '2026-12-06', guests });
  assert.deepEqual([after.find(item => item.url === guest.url), after.find(item => item.url === lost.url).gone], [guest, '2026-12-06']);
  assert.deepEqual(withVideos([old, lost], new Map(), { today: '2026-12-06', guests: await readGuestVideos([old], { fetchJson: async () => { throw new Error('HTTP 500'); } }) }), [old, lost], 'без відповіді YouTube нічого не змінюється');

  const joined = make(2, [{ platform: 'youtube', url: 'https://youtube.com/@Hist/' }]);
  const { author, ...rest } = guest;
  assert.deepEqual(withOwners([guest], [make(1), joined]), [{ ...rest, project: 'ch-00000002' }]);
  const list = [guest];
  assert.equal(withOwners(list, [make(1)]), list);
  const saved = saveChoices([{ ...rest, author, show: undefined }], new URLSearchParams({ 'm.0.url': guest.url, 'm.0.was': choiceOf({}), 'm.0.show': 'project', rest: 'project' }), { tagOrder: tags });
  assert.equal(saved.materials[0].show, undefined, 'сторінки проєкту в гостя немає');
});

test('розбір: змінюються лише змінені рядки, чужа зміна не затирається', () => {
  const list = [video('a'), video('b', { show: 'corners', tags: ['Аніме й манґа'] }), video('c')];
  const form = (rows, more = {}) => new URLSearchParams([...rows.flatMap((row, i) => Object.entries(row).flatMap(([name, value]) => [value].flat().map(item => [`m.${i}.${name}`, item]))), ...Object.entries(more)]);
  const row = (item, fields = {}) => ({ url: item.url, was: choiceOf(item), show: item.show ?? '', type: '', game: '', tag: item.tags ?? [], ...fields });
  const saved = saveChoices(list, form([row(list[0], { show: 'corners', type: 'review', game: ' Гра ', tag: ['Аніме й манґа', 'Ігри', 'Нема'], featured: '1' }), row(list[1])]), { tagOrder: ['Ігри', 'Аніме й манґа'] });
  assert.equal(saved.changed, 1);
  assert.deepEqual(saved.materials.find(item => item.title === 'a'), { ...list[0], show: 'corners', type: 'review', tags: ['Ігри', 'Аніме й манґа'], game: 'Гра', featured: true });
  assert.equal(saveChoices(list, form(list.map(item => row(item))), { tagOrder: tags }).changed, 0);
  const rest = saveChoices(list, form(list.map(item => row(item)), { rest: 'project' }), { tagOrder: tags });
  assert.deepEqual([rest.changed, rest.materials.map(item => item.show)], [2, ['project', 'corners', 'project']]);
  assert.throws(() => saveChoices(saved.materials, form([row(list[0], { show: 'hidden' })]), { tagOrder: tags }), error => error.status === 409);
  assert.equal(saveChoices(saved.materials, form([row(list[0]), row(list[2], { show: 'hidden' })]), { tagOrder: tags }).changed, 1, 'незмінений рядок зі старого вікна нічого не повертає назад');
});

test('«Не перевірено»: ставиться й знімається в панелі, лишається після оновлення, рядок не видаляється як порожній', () => {
  const form = (item, fields) => new URLSearchParams({ 'm.0.url': item.url, 'm.0.was': choiceOf(item), 'm.0.show': item.show ?? '', ...fields });
  const marked = saveChoices([video('a')], form(video('a'), { 'm.0.show': 'corners', 'm.0.unchecked': '1' }), { tagOrder: tags }).materials;
  assert.deepEqual(marked, [video('a', { show: 'corners', unchecked: true })]);
  const found = new Map([['ch-00000001', [{ id: id('a'), title: 'Нова', publishedAt: '2026-12-01T10:00:00Z', seconds: 600 }]]]);
  assert.equal(withVideos(marked, found, { today: '2026-12-06' })[0].unchecked, true);
  assert.deepEqual(saveChoices(marked, form(marked[0], {}), { tagOrder: tags }).materials, [video('a', { show: 'corners' })]);
  assert.equal(saveChoices([video('a')], form(video('a'), { 'm.0.unchecked': '1', rest: 'delete' }), { tagOrder: tags }).removed, 0);
});

test('видалення: скрипти видаленого не повертають, редактор — може', () => {
  const list = [video('a', { show: 'corners' }), video('b'), video('c', { game: 'Гра' }), video('d', { seconds: 50 }), video('e', { seconds: 50, show: 'corners' }), video('f', { seconds: 50, project: 'ch-00000002' })];
  const rows = (items, more = {}) => new URLSearchParams([...items.flatMap((item, i) => [[`m.${i}.url`, item.url], [`m.${i}.was`, choiceOf(item)], [`m.${i}.show`, item.show ?? ''], [`m.${i}.game`, item.game ?? '']]), ...Object.entries(more)]);
  const one = saveChoices(list, rows(list.slice(0, 2), { 'm.0.delete': '1' }), { tagOrder: tags });
  assert.deepEqual([one.changed, one.removed, letters(one.materials), one.out.removed], [0, 1, 'bcdef', [list[0]]]);
  const rest = saveChoices(list, rows(list.slice(0, 3), { rest: 'delete' }), { tagOrder: tags });
  assert.equal(letters(rest.out.removed), 'b', 'лише рядки, у яких нічого не вибрано');
  const back = restoreMaterial(one.materials, one.out, list[0].url);
  assert.deepEqual([back.materials.find(item => item.url === list[0].url), back.out.removed], [list[0], []]);
  assert.throws(() => restoreMaterial(back.materials, back.out, list[0].url), error => error.status === 409);

  const found = new Map([['ch-00000001', [...'adexyz'].map(letter => ({ id: id(letter), title: letter, publishedAt: '2026-12-01T10:00:00Z', seconds: 'dexy'.includes(letter) ? 50 : 600 }))]]);
  const off = takeShorts(one.materials, one.out, 'ch-00000001', false);
  assert.deepEqual([letters(off.materials), off.removed, off.out.withoutShorts], ['bcef', 1, ['ch-00000001']], 'вибране для кутків і чуже лишається');
  const synced = withVideos(off.materials, found, { today: '2026-12-06', out: off.out });
  assert.equal([...letters(synced)].sort().join(''), 'bcefz', 'ні видаленого, ні нових коротких');
  const on = takeShorts(off.materials, off.out, 'ch-00000001', true);
  assert.equal([...letters(withVideos(on.materials, found, { today: '2026-12-06', out: on.out }))].sort().join(''), 'bcdefxyz');
  const news = [{ gameId: 'g1', url: post(7).url, title: 'Демо', date: '2026-11-01' }];
  assert.deepEqual(withKkhuiNews([], news, [{ id: 'g1', slug: 'hra', title: 'Гра' }], [make(1)], { withoutShorts: [], removed: [post(7)] }).added, []);

  assert.deepEqual(outWithoutProject(off.out, 'ch-00000001'), { withoutShorts: [], removed: [] });
  assert.equal(outWithoutProject(off.out, 'ch-00000001', 'ch-00000002').withoutShorts[0], 'ch-00000002');
  assert.deepEqual(removedProblems(off.out, off.materials, { projects, tags }), []);
  assert.equal(removedProblems({ withoutShorts: ['ch-нема'], removed: [list[1]] }, list, { projects, tags }).length, 2);
  assert.equal(removedProblems([], list, { projects, tags }).length, 1);
});

test('злиття двох версій: доповнення, правки й видалення обох сторін; суперечливе — наше', () => {
  assert.ok(moderatorFields.every(field => materialFields.includes(field)), 'нове поле — і в порядку запису');
  const state = (materials, removed = [], withoutShorts = []) => ({ materials, out: { withoutShorts, removed } });
  const base = state([video('a'), video('b'), video('c'), video('d')], [], ['ch-00000001', 'ch-00000002']);
  const ours = state([video('a', { show: 'corners', type: 'review' }), video('c'), video('e')], [video('b')], ['ch-00000001', 'ch-00000002']);
  const theirs = state([video('a', { title: 'Нова', type: 'news' }), video('b'), video('d'), video('f')], [video('c')], ['ch-00000001', 'ch-00000003']);
  const { materials, out, clashes } = mergeMaterials(base, ours, theirs);
  assert.deepEqual(materials.find(item => item.title === 'Нова'), video('a', { title: 'Нова', show: 'corners', type: 'review' }));
  assert.deepEqual([letters(materials), letters(out.removed), out.withoutShorts, clashes], ['aef', 'bc', ['ch-00000001', 'ch-00000003'], ['a']]);
  const { project, ...guest } = video('g', { author: { name: 'Гість', url: 'https://www.youtube.com/@hist' }, show: 'corners' });
  const both = mergeMaterials(state([]), state([guest]), state([], [video('g')]));
  assert.deepEqual([both.materials, both.out.removed], [[video('g', { show: 'corners' })], []], 'додане одним і відкинуте іншим лишається, проєкт — замість автора');
  assert.deepEqual(letters(mergeMaterials(base, state([]), state([video('a', { title: 'Змінено' })])).materials), 'a', 'змінене іншою стороною не зникає');
});

test('панель: список матеріалів, розбір, додавання; видалення проєкту забирає його матеріали', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-materials-'));
  const path = name => join(dir, `${name}.json`);
  const channel = { ...JSON.parse(file('src/data/channels.json')).find(item => item.verified && item.links.length === 1), id: 'ch-00000001', slug: 'kotyky', name: 'Котики <b>', links: [telegram], sourceDescriptions: [], authorIds: [] };
  for (const [name, value] of Object.entries({ channels: [channel], authors: [], tags: tagGroups, materials: [video('a', { title: 'Відео <i>' }), post(1, { show: 'project' })] })) await writeFile(path(name), JSON.stringify(value));
  const html = '<div class="tgme_widget_message_text">Новий огляд</div><a class="tgme_widget_message_date"><time datetime="2026-07-01T10:00:00+00:00">';
  const server = createPanelServer({ dataFile: path('channels'), tagsFile: path('tags'), coversDir: dir, archiveDir: join(dir, 'archive'), fetchPage: async () => html });
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const saved = async () => JSON.parse(await readFile(path('materials'), 'utf8'));
  try {
    const page = await (await fetch(`${origin}/materials`)).text();
    assert.match(page, /Відео &lt;i&gt;/);
    assert.match(page, /Котики &lt;b&gt;/);
    assert.match(page, /Нерозібрані \(1\)/);
    assert.doesNotMatch(page, /Допис 1/, 'спершу — лише нерозібране');
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const send = (address, fields) => fetch(origin + address, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ token, ...fields }) });
    const row = { 'm.0.url': videoUrl(id('a')), 'm.0.was': choiceOf({}), 'm.0.show': 'corners', 'm.0.type': 'review', 'm.0.tag': 'Ігри', back: '/materials?view=new' };
    assert.equal((await send('/materials', { ...row, token: 'x' })).status, 403);
    const answer = await send('/materials', { ...row, back: 'https://evil.example/materials' });
    assert.match(answer.headers.get('location'), /^\/materials\?notice=/);
    assert.deepEqual((await saved()).find(item => item.seconds).tags, ['Ігри']);
    assert.match(await (await fetch(`${origin}/materials?view=corners`)).text(), /Видно: Ігровий куток, Відео/);
    const late = await send('/materials', { ...row, 'm.0.show': 'hidden' });
    assert.equal(late.status, 409);
    assert.match(await late.text(), /value="hidden" selected/, 'вибране лишається у формі');
    assert.equal((await send('/materials/add', { url: 'https://t.me/kotyky/9' })).status, 303);
    assert.equal((await saved()).find(item => item.url.endsWith('/9')).title, 'Новий огляд');
    const twice = await send('/materials/add', { url: 'https://t.me/kotyky/9' });
    assert.equal(twice.status, 409);
    assert.match(await twice.text(), /value="https:\/\/t\.me\/kotyky\/9"/);
    const out = async () => JSON.parse(await readFile(path('materials-removed'), 'utf8'));
    const nine = 'https://t.me/kotyky/9';
    assert.match(decodeURIComponent((await send('/materials', { 'm.0.url': nine, 'm.0.was': choiceOf({}), 'm.0.delete': '1', back: '/materials' })).headers.get('location')), /Видалено:\+1/);
    assert.deepEqual([(await saved()).some(item => item.url === nine), (await out()).removed[0].url], [false, nine]);
    assert.match(await (await fetch(`${origin}/materials?view=removed`)).text(), /Новий огляд[\s\S]*Повернути/);
    assert.equal((await send('/materials/restore', { url: nine })).status, 303);
    assert.equal((await send('/materials/restore', { url: nine })).status, 409);
    assert.deepEqual([(await saved()).some(item => item.url === nine), (await out()).removed], [true, []]);
    assert.equal((await send('/materials/shorts', { project: channel.id, take: '', token: 'x' })).status, 403);
    assert.equal((await send('/materials/shorts', { project: channel.id, take: '' })).status, 303);
    assert.deepEqual((await out()).withoutShorts, [channel.id]);
    const version = /name="version" value="([^"]+)"/.exec(await (await fetch(`${origin}/delete?id=${channel.id}`)).text())[1];
    assert.equal((await send('/delete', { id: channel.id, version, confirm: '1' })).status, 303);
    assert.deepEqual(await saved(), []);
    assert.deepEqual(await out(), { withoutShorts: [], removed: [] });
  } finally {
    await new Promise(resolve => { server.close(resolve); });
    await rm(dir, { recursive: true });
  }
});

test('матеріали — на сторінці проєкту й у кутках', () => {
  for (const path of ['src/pages/projects/[slug].astro', 'src/pages/corners/[corner].astro']) assert.match(file(path), /<MaterialBlocks materials=\{materials\}/, path);
});
