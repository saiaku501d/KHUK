import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { batchSize, handleApi, rateLimits } from '../worker/index.js';
import { checkSuggestion, suggestionFields, suggestionGroups, suggestionLimits } from '../src/lib/suggestions.ts';
import { historyFieldLabels, projectHistory } from '../src/lib/edit-history.ts';
import { linkIssue } from '../src/lib/link-policy.ts';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { recordVersion } from '../scripts/lib/channel-editor.mjs';
import { historyProblems, readHistory } from '../scripts/lib/edit-history.mjs';
import { localDatabase } from '../scripts/lib/local-suggestions.mjs';
import { decided, pullSuggestions, readSuggestions, suggestionsSource, withSuggestion } from '../scripts/lib/suggestions.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';

const tagGroups = [{ id: 'theme', label: 'Тематика', tags: ['Фурі', 'Неко'] }];
const now = '2026-12-23T12:00:00+02:00';
const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/kotyky' }, { platform: 'patreon', url: 'https://www.patreon.com/kotyky' }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: 'erotic', depicted: [], interactions: [], tags: ['Неко'],
  comment: null, description: null, sourceDescriptions: [{ url: 'https://www.patreon.com/kotyky', language: 'en', observedOn: '2026-12-01', text: 'Cats' }], cover: null, coverNsfw: false, verified: true,
  submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};
const suggest = (changes, rest = {}) => ({ projectId: channel.id, changes, ...rest });
const errorOf = changes => checkSuggestion(suggest(changes)).error;
const list = (added = [], removed = []) => ({ added, removed });
const links = (value = {}) => ({ added: [], changed: [], removed: [], ...value });

test('пропозиція: кожне поле — в одному блоці форми, підписи — як в історії змін', () => {
  assert.deepEqual(suggestionGroups.flatMap(group => group.fields).toSorted(), Object.keys(suggestionFields).toSorted());
  for (const [key, { label }] of Object.entries(suggestionFields)) if (key !== 'traits') assert.equal(label, historyFieldLabels[key], key);
  assert.ok(suggestionGroups.some(group => group.open) && suggestionGroups.some(group => !group.open));
});

test('пропозиція: значення лише зі списків, текст чистий, без змін потрібен коментар', () => {
  assert.deepEqual(checkSuggestion({ ...suggest({ name: '  Нові \u202e  котики ', level: null, kinds: list(['drawn'], ['photo']) }), author: ' Тарас ', comment: 'а\r\n\r\n\r\nб', зайве: 1 }).suggestion,
    { projectId: channel.id, changes: { name: 'Нові котики', level: null, kinds: list(['drawn'], ['photo']) }, comment: 'а\n\nб', author: 'Тарас' });
  assert.match(checkSuggestion(suggest({})).error, /хоча б одне поле/);
  assert.equal(checkSuggestion(suggest({}, { comment: 'Прошу прибрати сторінку' })).suggestion.comment, 'Прошу прибрати сторінку');
  for (const input of [null, 'x', { projectId: '../x', changes: {} }, { projectId: channel.id, changes: [] }]) assert.ok(checkSuggestion(input).error);
  for (const changes of [{ verified: true }, { cover: 'https://x.example/a.png' }, { __proto__x: 1 }, { level: 'boldest' }, { maxLevel: 'none' }, { kinds: ['drawn'] }, { kinds: list() }, { kinds: list(['drawn'], ['drawn']) },
    { kinds: list(['щось']) }, { links: links() }, { links: links({ changed: [{ url: 'https://t.me/a' }] }) }, { links: links({ removed: ['javascript:alert(1)'] }) }, { sourceDescriptions: [] }]) assert.ok(errorOf(changes), JSON.stringify(changes));
  assert.match(errorOf({ name: ' ' }), /Назва/);
  assert.match(errorOf({ name: 'Котики https://spam.example' }), /без посилань/);
  assert.match(errorOf({ aliases: list(['www.spam.example']) }), /без посилань/);
  assert.match(errorOf({ description: 'Это канал про котов, которые были здесь всегда и ещё немного.' }), /українською/);
  assert.match(checkSuggestion(suggest({ level: 'nude' }, { author: 'https://spam.example' })).error, /Підпис/);
  assert.match(checkSuggestion(suggest({}, { comment: 'а'.repeat(suggestionLimits.comment + 1) })).error, /Коментар/);
});

test('пропозиція: посилання — за правилами каталогу', () => {
  for (const url of ['http://kotyky.example/', 'https://vk.com/kotyky', 'https://kotyky.ru/', 'https://mega.nz/folder/x', 'https://sub.gofile.io/x', 'https://user:pass@kotyky.example/', 'https://localhost/', 'javascript:alert(1)', 'слово'])
    assert.ok(linkIssue(url) && errorOf({ links: links({ added: [{ url }] }) }), url);
  assert.equal(linkIssue('https://boosty.example/kotyky'), null);
  assert.match(errorOf({ links: links({ added: [{ url: 'https://a.example/' }, { url: 'https://a.example/' }] }) }), /двічі/);
  assert.match(errorOf({ links: links({ changed: [{ url: 'https://t.me/a', inactive: { since: '2026-02-30' } }] }) }), /повна дата/);
  // An old http address of the catalog can still be marked and removed.
  assert.ok(checkSuggestion(suggest({ links: links({ removed: ['http://kotyky.example/'] }) })).suggestion);
});

test('пропозиція в записі: списки — різницею, те, що означає категорія, не записується, дані лишаються правильними', () => {
  const { suggestion } = checkSuggestion(suggest({
    name: 'Киці', aliases: list(['Котики', 'Киці']), categories: list(['Переклад']), kinds: list(['comics', 'drawn']), origin: list(['others']), sources: 'with', traits: list(['ai']),
    tags: list(['Фурі', 'Немає такого']), maxLevel: 'explicit', depicted: list(['men', 'women']), description: 'Канал про котиків.',
    links: links({ added: [{ url: 'https://www.instagram.com/kotyky', label: 'Instagram' }, { url: 'https://T.me/kotyky/' }], changed: [{ url: 'https://t.me/kotyky', private: true, label: 'Канал', inactive: { note: 'видалено' } }],
      removed: ['https://www.patreon.com/kotyky', 'https://t.me/davno-nemaie'] }),
    sourceDescriptions: [{ url: 'https://www.instagram.com/kotyky', text: 'Малюю котиків щодня і ще трохи.' }, { url: 'https://chuzhe.example/', text: 'Чужий текст' }],
  }));
  const next = withSuggestion(channel, suggestion, { tagGroups, now });
  assert.deepEqual([next.name, next.aliases, next.categories, next.kinds, next.origin, next.sources, next.ai, next.selfDepicted, next.tags, next.depicted, next.maxLevel],
    ['Киці', ['Котики'], ['Арт', 'Переклад'], ['comics'], null, 'with', true, false, ['Фурі', 'Неко'], ['women', 'men'], 'explicit']);
  assert.deepEqual(next.links, [{ platform: 'telegram', url: 'https://t.me/kotyky', label: 'Канал', private: true, inactive: { note: 'видалено', since: '2026-12-23' } }, { platform: 'instagram', url: 'https://www.instagram.com/kotyky' }]);
  assert.deepEqual(next.sourceDescriptions, [{ url: 'https://www.instagram.com/kotyky', language: 'uk', observedOn: '2026-12-23', text: 'Малюю котиків щодня і ще трохи.' }]);
  assert.deepEqual(validateChannels([next], tagGroups, []), []);
  assert.equal(channel.name, 'Котики', 'сам запис не змінюється');
  // Back: removed values and marks go, single ones become absent.
  const back = withSuggestion(next, { changes: { maxLevel: null, traits: list([], ['ai']), categories: list([], ['Переклад']), links: links({ changed: [{ url: 'https://t.me/kotyky', private: false, label: '', inactive: null }] }), aliases: list([], ['Котики']) } }, { tagGroups, now });
  assert.deepEqual([back.maxLevel, back.ai, back.sources, back.aliases, back.links[0]], [undefined, false, null, undefined, { platform: 'telegram', url: 'https://t.me/kotyky' }]);
});

const env = (extra = {}) => ({ SUGGESTIONS: localDatabase(), TURNSTILE_SECRET: 'turnstile', SUGGESTIONS_TOKEN: 'secret', ...extra });
const human = async () => Response.json({ success: true });
const request = (path, { method = 'POST', body, token, ip = '203.0.113.7', type = 'application/json' } = {}) => new Request(`https://khuk.example${path}`, {
  method, headers: { ...(body === undefined ? {} : { 'content-type': type }), 'cf-connecting-ip': ip, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
});
const good = { ...suggest({ level: 'nude' }), author: 'Тарас', comment: 'Видно в каналі', turnstileToken: 'ok' };

test('сервер: пропозиція чекає на панель, панель забирає її з ключем, після того на сервері її немає', async () => {
  const settings = env();
  const call = (...args) => handleApi(request(...args), settings, { fetcher: human });
  assert.equal((await call('/api/suggestions', { body: good })).status, 201);
  for (const token of [undefined, 'other']) assert.equal((await call('/api/suggestions', { method: 'GET', token })).status, 401);
  assert.equal((await call('/api/suggestions/taken', { body: { ids: [] } })).status, 401);
  const { suggestions: [taken, ...others] } = await (await call('/api/suggestions', { method: 'GET', token: 'secret' })).json();
  assert.equal(others.length, 0);
  assert.deepEqual([taken.projectId, taken.changes, taken.author, taken.turnstileToken], [channel.id, { level: 'nude' }, 'Тарас', undefined]);
  assert.equal((await call('/api/suggestions/taken', { body: { ids: ["' OR 1=1"] }, token: 'secret' })).status, 400);
  assert.equal((await call('/api/suggestions/taken', { body: { ids: [taken.id] }, token: 'secret' })).status, 200);
  assert.deepEqual(await (await call('/api/suggestions', { method: 'GET', token: 'secret' })).json(), { suggestions: [] });
  assert.equal((await call('/api/other', { method: 'GET' })).status, 404);
});

test('сервер: боти, завеликі й надто часті пропозиції не проходять; адреса відвідувача не зберігається', async () => {
  const settings = env();
  const call = (options, fetcher = human) => handleApi(request('/api/suggestions', options), settings, { fetcher });
  const stored = async () => (await (await call({ method: 'GET', token: 'secret' })).json()).suggestions.length;
  assert.equal((await call({ body: { ...good, website: 'https://spam.example' } })).status, 201, 'боту — звичайна відповідь');
  assert.equal((await call({ body: good }, async () => Response.json({ success: false }))).status, 403);
  assert.equal((await call({ body: { ...good, turnstileToken: undefined } })).status, 403);
  assert.equal((await call({ body: suggest({ verified: true }) })).status, 400);
  assert.equal((await call({ body: 'не JSON' })).status, 400);
  assert.equal((await call({ body: good, type: 'text/plain' })).status, 415);
  assert.equal((await call({ body: { ...good, comment: 'а'.repeat(70_000) } })).status, 413);
  assert.equal(await stored(), 0);
  for (let n = 0; n < rateLimits.hour; n += 1) assert.equal((await call({ body: good })).status, 201);
  assert.equal((await call({ body: good })).status, 429);
  assert.equal((await call({ body: good, ip: '203.0.113.8' })).status, 201, 'інший відвідувач — свій ліміт');
  const { results } = await settings.SUGGESTIONS.prepare('SELECT * FROM rate_limits').all();
  assert.doesNotMatch(JSON.stringify(results), /203\.0\.113/);
  for (const missing of ['SUGGESTIONS', 'TURNSTILE_SECRET', 'SUGGESTIONS_TOKEN'])
    assert.equal((await handleApi(request('/api/suggestions', { method: 'GET', token: 'undefined' }), env({ [missing]: undefined }), { fetcher: human })).status, 503);
});

test('панель забирає всі порції по одному разу; ключ — лише на адресу https', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-'));
  try {
    const settings = env();
    await handleApi(request('/api/suggestions', { body: good }), settings, { fetcher: human });
    const insert = settings.SUGGESTIONS.prepare('INSERT INTO suggestions (id, created_at, payload) VALUES (?1, ?2, ?3)');
    for (let n = 0; n < batchSize; n += 1) await insert.bind(crypto.randomUUID(), now, JSON.stringify(suggest({ level: 'nude' }))).run();
    await insert.bind(crypto.randomUUID(), now, JSON.stringify(suggest({ verified: true }))).run();
    const file = join(dir, 'suggestions.json');
    const fetcher = (url, options) => handleApi(new Request(url, { ...options, redirect: 'manual' }), settings);
    assert.equal(await pullSuggestions(file, { url: 'https://khuk.example', token: 'secret' }, { fetcher }), batchSize + 1, 'незрозуміла — пропущена');
    assert.equal(await pullSuggestions(file, { url: 'https://khuk.example', token: 'secret' }, { fetcher }), 0);
    assert.equal((await readSuggestions(file)).length, batchSize + 1);
    await assert.rejects(pullSuggestions(file, { url: 'https://khuk.example', token: 'wrong' }, { fetcher }), /Немає доступу/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  assert.equal(suggestionsSource({}).local, true);
  assert.deepEqual(suggestionsSource({ SUGGESTIONS_URL: 'https://khuk.example/', SUGGESTIONS_TOKEN: 'x' }), { url: 'https://khuk.example', token: 'x', local: false });
  for (const values of [{ SUGGESTIONS_URL: 'http://khuk.example', SUGGESTIONS_TOKEN: 'x' }, { SUGGESTIONS_URL: 'https://khuk.example' }]) assert.throws(() => suggestionsSource(values), /не налаштовано/);
  assert.equal(decided([{ id: 'a', status: 'rejected', decidedAt: now }], 'a', 'new')[0].decidedAt, undefined);
});

test('панель: прийняти, відкрити в редакторі, відхилити; в історії — відвідувач із підписом', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-'));
  const file = name => join(dir, name);
  const item = (id, changes, rest = {}) => ({ id, createdAt: now, status: 'new', projectId: channel.id, changes, ...rest });
  await writeFile(file('channels.json'), JSON.stringify([channel]));
  await writeFile(file('authors.json'), '[]');
  await writeFile(file('tags.json'), JSON.stringify(tagGroups));
  await writeFile(file('suggestions.json'), JSON.stringify([
    item('a', { level: 'nude' }, { author: 'Тарас', comment: '<script>alert(1)</script>' }), item('b', { name: 'Киці' }, { author: 'Оля' }), item('c', { maxLevel: 'light' }), item('d', {}, { comment: 'Прибрати' }),
    { ...item('e', { level: 'nude' }), projectId: 'ch-0000000f' },
  ]));
  const server = createPanelServer({
    dataFile: file('channels.json'), tagsFile: file('tags.json'), coversDir: dir, archiveDir: file('archive'), suggestionsSource: { url: 'http://127.0.0.1:9', token: 'x', local: true },
    fetcher: async () => { throw new TypeError('fetch failed'); },
  });
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const records = async () => JSON.parse(await readFile(file('channels.json'), 'utf8'));
  const statuses = async () => Object.fromEntries((await readSuggestions(file('suggestions.json'))).map(({ id, status }) => [id, status]));
  try {
    const page = await (await fetch(`${base}/suggestions`)).text();
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const post = (path, fields) => fetch(`${base}${path}`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ token, ...fields }) });
    assert.match(page, /Локальний сайт не запущено/);
    assert.match(page, /&lt;script&gt;alert/);
    assert.doesNotMatch(page, /<script>alert/);
    assert.match(page, /Киці/, 'модератор бачить нові тексти');
    assert.match(page, /ch-0000000f[\s\S]*вже немає/);

    const version = recordVersion(channel);
    assert.equal((await post('/suggestions', { id: 'a', decision: 'accept', version, token: 'x' })).status, 403);
    assert.equal((await post('/suggestions', { id: 'a', decision: 'accept', version: 'old' })).status, 409);
    const refused = await post('/suggestions', { id: 'c', decision: 'accept', version });
    assert.equal(refused.status, 422);
    assert.match(await refused.text(), /мʼякшим за рівень/);
    assert.deepEqual(await records(), [channel]);

    assert.equal((await post('/suggestions', { id: 'a', decision: 'accept', version })).status, 303);
    assert.equal((await records())[0].level, 'nude');
    assert.equal((await post('/suggestions', { id: 'a', decision: 'accept', version })).status, 409, 'двічі не приймається');

    // In the editor: the suggested name is in the form, the moderator corrects it and saves.
    const editor = await (await fetch(`${base}/channel?id=${channel.id}&suggestion=b`)).text();
    assert.match(editor, /name="name" value="Киці"/);
    assert.match(editor, /Оля/);
    const [current] = await records();
    const form = new URLSearchParams({ token, id: channel.id, version: recordVersion(current), suggestion: 'b', name: 'Кицюні', slug: 'kotyky', level: 'nude', categories: 'Арт', tags: 'Неко', verified: '1',
      'link.0.url': 'https://t.me/kotyky', 'source.0.url': 'https://t.me/kotyky', 'source.0.text': '' });
    assert.equal((await fetch(`${base}/channel`, { method: 'POST', redirect: 'manual', body: form })).status, 303);
    assert.equal((await records())[0].name, 'Кицюні');

    await post('/suggestions', { id: 'd', decision: 'done' });
    await post('/suggestions', { id: 'c', decision: 'reject' });
    assert.deepEqual(await statuses(), { a: 'accepted', b: 'accepted', c: 'rejected', d: 'accepted', e: 'new' });
    await post('/suggestions', { id: 'c', decision: 'restore' });
    assert.equal((await statuses()).c, 'new');

    const history = await readHistory(file('edit-history.jsonl'));
    assert.deepEqual(history.map(entry => [entry.origin, entry.author]), [['community', 'Тарас'], ['community', 'Оля']]);
    assert.deepEqual(await historyProblems(file('edit-history.jsonl')), []);
    const row = projectHistory(history, (await records())[0]).find(item => item.author === 'Тарас');
    assert.deepEqual([row.origin, row.author, row.fields[0].after], ['Пропозиція відвідувача', 'Тарас', ['Оголеність']]);
  } finally {
    await new Promise(resolve => { server.close(resolve); });
    await rm(dir, { recursive: true, force: true });
  }
});
