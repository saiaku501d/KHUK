import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { guideHints, guideParts } from '../src/lib/guide.ts';
import { facetNames } from '../src/lib/catalog-filter.ts';
import { bolderLevel, channelFacets, maxLevelOf, privacyOf, publishedChannels } from '../src/lib/channels.ts';
import { channelFromForm } from '../scripts/lib/channel-editor.mjs';
import { editorPage } from '../scripts/lib/editor-pages.mjs';
import { validateChannels, validateTagGroups } from '../scripts/validate-data.mjs';

const read = async name => JSON.parse(await readFile(new URL(`../src/data/${name}.json`, import.meta.url), 'utf8'));
const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/kotyky' }], categories: ['Арт'], kinds: [], origin: null,
  sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: 'erotic', depicted: [], interactions: [], tags: [], comment: null, description: null,
  sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};

test('довідник: кожна позначка каталогу є в ньому й має пояснення', async () => {
  const groups = await read('tags');
  assert.deepEqual(validateTagGroups(groups), []);
  const lists = guideParts(groups).flatMap(part => part.lists);
  for (const { title, values } of lists) for (const item of values) assert.ok(item.description, `${title}: ${item.label} без пояснення`);
  assert.equal(new Set(lists.map(list => list.id)).size, lists.length);
  // Platforms, audiences and authors explain themselves.
  assert.deepEqual(facetNames.filter(name => !lists.some(list => list.facet === name)), ['platform', 'subscribers', 'author']);
  const known = new Set(lists.flatMap(list => list.values.map(item => `${list.facet}=${item.value}`)));
  for (const item of await read('channels')) for (const [name, values] of Object.entries(channelFacets(item)))
    if (!['platform', 'subscribers'].includes(name)) for (const value of values) assert.ok(known.has(`${name}=${value}`), `${name}=${value}`);
  assert.equal(guideHints(groups)('platform', 'telegram'), '');
});

test('словник: тег без пояснення й пояснення без тега — помилки', () => {
  const lines = validateTagGroups([{ id: 'a', label: 'Група', tags: ['Є', 'Немає'], descriptions: { 'Є': 'Так.', 'Зайве': 'Ні.' } }]);
  assert.equal(lines.length, 2);
});

test('«Найвідвертіше»: не мʼякше за рівень, за рівня «Порно» випливає з нього', () => {
  const problems = changes => validateChannels([{ ...channel, ...changes }], undefined, []).filter(line => line.includes('maxLevel'));
  assert.deepEqual([problems({}), problems({ maxLevel: 'erotic' }), problems({ maxLevel: 'explicit' }), problems({ level: null, maxLevel: 'light' })], [[], [], [], []]);
  for (const changes of [{ maxLevel: 'light' }, { maxLevel: null }, { level: 'explicit', maxLevel: 'explicit' }]) assert.equal(problems(changes).length, 1, JSON.stringify(changes));
  assert.deepEqual([maxLevelOf(channel), maxLevelOf({ level: 'explicit' }), maxLevelOf({ level: 'light', maxLevel: 'erotic' })], [null, 'explicit', 'erotic']);
  assert.deepEqual([problems({ level: 'nude', maxLevel: 'nude' }), problems({ level: 'nude', maxLevel: 'explicit' })], [[], []]);
  assert.equal(problems({ level: 'nude', maxLevel: 'erotic' }).length, 1);
  assert.equal(maxLevelOf({ level: 'nude' }), null, '«Оголеність» не каже, що порно не трапляється');
  assert.deepEqual([bolderLevel(channel), bolderLevel({ level: 'erotic', maxLevel: 'erotic' }), bolderLevel({ level: 'erotic', maxLevel: 'explicit' })], [null, null, 'explicit']);
  assert.deepEqual(channelFacets({ ...channel, maxLevel: 'explicit' }).maxlevel, ['explicit']);
  const form = changes => channelFromForm(new URLSearchParams({ name: 'Котики', 'link.0.url': 'https://t.me/kotyky', level: 'erotic', ...changes }), channel, { tagGroups: [] });
  assert.equal(form({ maxLevel: 'explicit' }).maxLevel, 'explicit');
  assert.equal('maxLevel' in form({ maxLevel: 'explicit', level: 'explicit' }), false);
  assert.equal('maxLevel' in form({ maxLevel: '' }), false);
});

test('форма: порожніх рядків немає, рідкісне згорнуто, а з помилкою — розгорнуто', () => {
  const page = (record, options = {}) => editorPage(record, { token: 't', tagGroups: [], known: { categories: ['Арт'] }, ...options }).replaceAll(/<template[^]*?<\/template>/g, '');
  const html = page(channel);
  assert.equal(html.match(/<tr data-link>/g).length, 1);
  assert.equal(html.match(/<div class="source">/g), null);
  assert.equal(page(null).match(/<tr data-link>/g).length, 1, 'новому проєкту — один рядок');
  const open = text => [...text.matchAll(/data-block="(\w+)" open/g)].map(match => match[1]);
  assert.deepEqual(open(html), ['main', 'links', 'content', 'level', 'tags', 'cover']);
  assert.deepEqual(open(page({ ...channel, cover: '/covers/a.jpg' })).includes('cover'), false);
  assert.equal(open(page(channel, { error: new Error('Помилка') })).length, 10);
});

test('приватність: позначка посилання, проєкт — за всіма посиланнями з вмістом', () => {
  const [tg, x] = [{ platform: 'telegram', url: 'https://t.me/kotyky' }, { platform: 'x', url: 'https://x.com/kotyky' }];
  const of = (...links) => privacyOf({ links });
  const closed = { ...tg, private: true };
  assert.deepEqual([of(tg), of(closed), of(closed, x)], [null, 'full', 'partial']);
  assert.equal(of(closed, { ...x, role: 'announcements' }, { platform: 'linktree', url: 'https://linktr.ee/kotyky' }), 'full', 'анонси й збірка посилань — не вміст');
  assert.equal(of(closed, { ...x, inactive: { since: '2026-01-01' } }), 'full');
  assert.equal(of({ ...closed, inactive: { since: '2026-01-01' } }, x), null);
  assert.deepEqual(channelFacets({ ...channel, links: [closed] }).privacy, ['full']);
  const problems = value => validateChannels([{ ...channel, links: [{ ...tg, private: value }] }], undefined, []).filter(line => line.includes('private'));
  assert.deepEqual([problems(true).length, problems(false).length], [0, 1]);
  const form = changes => channelFromForm(new URLSearchParams({ name: 'Котики', 'link.0.url': tg.url, ...changes }), channel, { tagGroups: [] }).links[0];
  assert.equal(form({ 'link.0.private': '1' }).private, true);
  assert.equal('private' in form({}), false);
  assert.match(editorPage({ ...channel, links: [closed] }, { token: 't', tagGroups: [], known: { categories: [] } }), /name="link\.0\.private" value="1" checked/);
});

test('«Ведеться російською»: у даних з позначкою, на сайті немає', () => {
  const russian = { ...channel, id: 'ch-00000002', slug: 'inshyi', inRussian: true };
  assert.deepEqual(publishedChannels([channel, russian, { ...channel, verified: false }]), [channel]);
  const form = changes => channelFromForm(new URLSearchParams({ name: 'Котики', 'link.0.url': 'https://t.me/kotyky', ...changes }), channel, { tagGroups: [] });
  assert.equal(form({ inRussian: '1' }).inRussian, true);
  assert.equal('inRussian' in form({}), false);
  assert.equal('inRussian' in channelFromForm(new URLSearchParams({ name: 'Котики' }), russian, { tagGroups: [] }), false, 'знята позначка зникає');
  const html = editorPage(russian, { token: 't', tagGroups: [], known: { categories: [] } });
  assert.match(html, /name="inRussian" value="1" checked/);
  assert.match(html, /не опубліковано: ведеться російською/);
});
