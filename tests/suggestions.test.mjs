import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { batchSize, handleApi, rateLimits } from '../worker/suggestions.js';
import { checkSuggestion, newProjectGroups, suggestionFields, suggestionGroups, suggestionLimits } from '../src/lib/suggestions.ts';
import { historyFieldLabels, projectHistory } from '../src/lib/edit-history.ts';
import { addressKey } from '../src/lib/addresses.ts';
import { draftDays, suggestionDraft, worthKeeping } from '../src/lib/suggestion-draft.ts';
import { linkIssue } from '../src/lib/link-policy.ts';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { recordVersion } from '../scripts/lib/channel-editor.mjs';
import { historyProblems, readHistory } from '../scripts/lib/edit-history.mjs';
import { localDatabase, localSuggestions } from '../scripts/lib/local-suggestions.mjs';
import { decided, projectFromSuggestion, pullSuggestions, readSuggestions, suggestionsSource, withSuggestion } from '../scripts/lib/suggestions.mjs';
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
  assert.match(errorOf({ depicted: list(['хтось']) }), /^У центрі уваги: неправильне значення/, 'видно, яке саме поле');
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
    tags: list(['Фурі', 'Немає такого']), maxLevel: 'explicit', depicted: list(['femboys', 'men', 'women']), description: 'Канал про котиків.',
    links: links({ added: [{ url: 'https://www.instagram.com/kotyky', label: 'Instagram' }, { url: 'https://T.me/kotyky/' }], changed: [{ url: 'https://t.me/kotyky', private: true, label: 'Канал', inactive: { note: 'видалено' } }],
      removed: ['https://www.patreon.com/kotyky', 'https://t.me/davno-nemaie'] }),
    sourceDescriptions: [{ url: 'https://www.instagram.com/kotyky', text: 'Малюю котиків щодня і ще трохи.' }, { url: 'https://chuzhe.example/', text: 'Чужий текст' }],
  }));
  const next = withSuggestion(channel, suggestion, { tagGroups, now });
  assert.deepEqual([next.name, next.aliases, next.categories, next.kinds, next.origin, next.sources, next.ai, next.selfDepicted, next.tags, next.depicted, next.maxLevel],
    ['Киці', ['Котики'], ['Арт', 'Переклад'], ['comics'], null, 'with', true, false, ['Фурі', 'Неко'], ['women', 'men', 'femboys'], 'explicit']);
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
    assert.deepEqual(await pullSuggestions(file, { url: 'https://khuk.example', token: 'secret' }, { fetcher }), { added: batchSize + 1, unclear: 1 }, 'незрозуміла — не забрана');
    assert.deepEqual(await pullSuggestions(file, { url: 'https://khuk.example', token: 'secret' }, { fetcher }), { added: 0, unclear: 1 }, 'і лишається на сайті');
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

const propose = (changes, rest = {}) => ({ isNew: true, changes, ...rest });
const page = '<div class="tgme_page"><div class="tgme_page_title"><span>Нявки | 18+</span></div><div class="tgme_page_extra">1 234 subscribers</div><div class="tgme_page_description">Тут живуть нявки.</div></div>';

test('новий проєкт: досить посилання; прибирати й виправляти ще нічого', () => {
  assert.deepEqual(checkSuggestion(propose({ links: links({ added: [{ url: 'https://t.me/nyavky' }] }) })).suggestion, propose({ links: links({ added: [{ url: 'https://t.me/nyavky' }] }) }));
  assert.match(checkSuggestion(propose({ name: 'Нявки' }, { comment: 'Гарний канал' })).error, /Додайте посилання/);
  assert.match(checkSuggestion(propose({ links: links({ added: [{ url: 'https://vk.com/nyavky' }] }) })).error, /російські/);
  const added = [{ url: 'https://t.me/nyavky' }];
  for (const changes of [{ links: links({ added, removed: ['https://t.me/a'] }) }, { links: links({ added, changed: [{ url: 'https://t.me/a', private: true }] }) },
    { links: links({ added }), tags: list(['Неко'], ['Фурі']) }, { links: links({ added }), sourceDescriptions: [{ url: 'https://t.me/nyavky', text: 'Опис каналу українською.' }] }])
    assert.ok(checkSuggestion(propose(changes)).error, JSON.stringify(changes));
  assert.equal(newProjectGroups[0].id, 'links');
  assert.deepEqual(newProjectGroups.flatMap(group => group.fields).toSorted(), Object.keys(suggestionFields).filter(key => key !== 'sourceDescriptions').toSorted());
  for (const url of ['https://t.me/s/Nyavky', 'https://telegram.me/nyavky']) assert.equal(addressKey(url), 'https://t.me/nyavky');
  for (const url of ['https://t.me/s/Nyavky/15', 'https://t.me/nyavky/15?single']) assert.equal(addressKey(url), 'https://t.me/nyavky/15', 'допис — окрема сторінка');
});

test('новий проєкт: чернетка — зі сторінки Telegram, слова відвідувача поверх неї', () => {
  const { suggestion } = checkSuggestion(propose({ categories: list(['Арт']), kinds: list(['drawn', 'comics']), level: 'nude',
    links: links({ added: [{ url: 'https://t.me/s/nyavky/15', private: true }, { url: 'https://t.me/nyavky/3019', label: 'Комішки' }, { url: 'https://www.instagram.com/nyavky' }] }) }));
  const alone = projectFromSuggestion(suggestion, { tagGroups, now });
  assert.deepEqual([alone.name, alone.level, alone.kinds, alone.verified], ['', 'nude', ['comics'], true]);
  assert.deepEqual(alone.links.map(({ url }) => url), ['https://t.me/nyavky', 'https://t.me/nyavky/3019', 'https://www.instagram.com/nyavky']);
  const base = { ...alone, name: 'Нявки', level: null, links: [{ platform: 'telegram', url: 'https://t.me/nyavky', subscribers: { count: 1234 } }] };
  const read = projectFromSuggestion(suggestion, { tagGroups, now, base });
  assert.deepEqual([read.name, read.level, read.links.length], ['Нявки', 'nude', 3]);
  assert.deepEqual(read.links[0], { platform: 'telegram', url: 'https://t.me/nyavky', subscribers: { count: 1234 }, private: true });
});

test('новий проєкт із допису: канал уже в каталозі — допис лишається собою, ні — веде до каналу', () => {
  const { suggestion } = checkSuggestion(propose({ links: links({ added: [
    { url: 'https://t.me/s/nyavky/15' }, { url: 'https://docs.google.com/spreadsheets/d/abc/edit', label: 'Таблиця' }, { url: 'https://docs.google.com/forms/d/e/abc/viewform', label: 'Анкета' }] }) }));
  const urls = channels => projectFromSuggestion(suggestion, { tagGroups, now, channels }).links.map(link => link.url);
  assert.equal(urls([])[0], 'https://t.me/nyavky');
  assert.deepEqual(urls([{ links: [{ url: 'https://t.me/Nyavky' }] }]), ['https://t.me/nyavky/15', 'https://docs.google.com/spreadsheets/d/abc/edit', 'https://docs.google.com/forms/d/e/abc/viewform']);
});

test('Google: лише таблиці й форми, не файли', () => {
  for (const url of ['https://docs.google.com/document/d/abc/edit', 'https://docs.google.com/', 'https://drive.google.com/file/d/abc', 'https://docs.google.com/uc?id=1']) assert.match(linkIssue(url), /файлообмінники/, url);
  assert.equal(linkIssue('https://docs.google.com/spreadsheets/d/abc/edit'), null);
});

test('панель: запропонований проєкт — заповнити, додати з підписом, відкласти; наявний видно одразу', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-'));
  const file = name => join(dir, name);
  const item = (id, urls, rest = {}, changes = {}) => ({ id, createdAt: now, status: 'new', isNew: true, changes: { links: links({ added: urls.map(url => ({ url })) }), ...changes }, ...rest });
  await writeFile(file('channels.json'), JSON.stringify([{ ...channel, verified: false }]));
  await writeFile(file('authors.json'), '[]');
  await writeFile(file('tags.json'), JSON.stringify(tagGroups));
  await writeFile(file('candidates.json'), JSON.stringify([{ id: 'ca-1', name: 'Пісочниця', links: [{ platform: 'x', url: 'https://x.com/pisok' }], note: 'мало вмісту', addedAt: now, reviewedAt: '2026-12-01' }]));
  await writeFile(file('suggestions.json'), JSON.stringify([
    item('n', ['https://t.me/nyavky'], { author: 'Оля', comment: '<b>Гарний</b>' }, { level: 'nude', categories: list(['Арт']) }),
    item('t', ['https://t.me/s/kotyky']), item('k', ['https://x.com/pisok'], {}, { name: 'Пісок' }), item('g', ['https://t.me/nemaie'], {}, { name: 'Зниклий' }),
    { id: 'e', createdAt: now, status: 'new', projectId: channel.id, changes: { name: 'Киці' } },
  ]));
  const server = createPanelServer({
    dataFile: file('channels.json'), tagsFile: file('tags.json'), candidatesFile: file('candidates.json'), coversDir: dir, archiveDir: file('archive'), suggestionsSource: { url: 'http://127.0.0.1:9', token: 'x', local: true },
    fetchPage: async url => (url.endsWith('nyavky') ? page : '<div class="tgme_page"></div>'), fetcher: async () => { throw new TypeError('fetch failed'); },
  });
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const records = async () => JSON.parse(await readFile(file('channels.json'), 'utf8'));
  const statuses = async () => Object.fromEntries((await readSuggestions(file('suggestions.json'))).map(({ id, status }) => [id, status]));
  try {
    const queue = await (await fetch(`${base}/suggestions`)).text();
    const token = /name="token" value="([0-9a-f]+)"/.exec(queue)[1];
    const post = (path, fields) => fetch(`${base}${path}`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ token, ...fields }) });
    const card = id => new RegExp(`id="s-${id}"[\\s\\S]*?</section>`).exec(queue)[0];
    assert.match(card('n'), /formaction="\/lookup"/);
    assert.match(card('n'), /&lt;b&gt;Гарний/);
    assert.match(card('t'), /Уже є в каталозі: <a[^>]*>Котики<\/a> \(не опубліковано\)/);
    assert.doesNotMatch(card('t'), /Заповнити/);
    assert.match(card('k'), /Серед кандидатів: [\s\S]*мало вмісту/);
    assert.match(card('k'), /\/new\?suggestion=k&amp;candidate=ca-1/);

    assert.match(card('n'), /Заповнити з Telegram/);
    assert.equal((await post('/suggestions', { id: 'n', decision: 'accept' })).status, 422, 'без форми не додається');
    const filled = await post('/lookup', { url: 'https://t.me/nyavky', suggestion: 'n' });
    assert.equal(filled.status, 200);
    const html = await filled.text();
    assert.match(html, /name="name" value="Нявки \| 18\+"/);
    assert.match(html, /name="link\.0\.count" value="1234"/);
    assert.match(html, /name="level" value="nude"[^>]* checked/);
    assert.match(html, /name="suggestion" value="n"/);
    assert.equal((await records()).length, 1);

    assert.equal((await post('/new', { suggestion: 'e', name: 'Нявки', verified: '1', 'link.0.url': 'https://t.me/nyavky' })).status, 422, 'правка — не новий проєкт');
    assert.equal((await post('/new', { suggestion: 'n', name: 'Нявки', level: 'nude', categories: 'Арт', verified: '1', 'link.0.url': 'https://t.me/nyavky' })).status, 303);
    const [, created] = await records();
    assert.deepEqual([created.name, created.level, created.verified], ['Нявки', 'nude', true]);
    const [entry] = await readHistory(file('edit-history.jsonl'));
    assert.deepEqual([entry.action, entry.origin, entry.author, entry.subject.id], ['created', 'community', 'Оля', created.id]);
    assert.deepEqual(projectHistory([entry], created).map(row => [row.title, row.origin, row.author]), [['Додано до каталогу', 'Пропозиція відвідувача', 'Оля']]);
    assert.equal((await post('/new', { suggestion: 'n', name: 'Ще', verified: '1', 'link.0.url': 'https://t.me/shche_odyn' })).status, 409, 'двічі не додається');

    // The channel does not open: what the visitor wrote stays in the form.
    const gone = await post('/lookup', { url: 'https://t.me/nemaie', suggestion: 'g' });
    assert.equal(gone.status, 404);
    const kept = await gone.text();
    assert.match(kept, /name="name" value="Зниклий"/);
    assert.match(kept, /немає каналу чи групи/);
    assert.equal((await post('/candidates/keep', { suggestion: 'g', name: 'Зниклий', 'link.0.url': 'https://t.me/nemaie' })).status, 303);
    assert.match(await (await fetch(`${base}/new?suggestion=k&candidate=ca-1`)).text(), /name="name" value="Пісок"[\s\S]*name="link\.0\.url" value="https:\/\/x\.com\/pisok"/);
    await post('/suggestions', { id: 't', decision: 'done' });
    assert.deepEqual(await statuses(), { n: 'accepted', t: 'accepted', k: 'new', g: 'rejected', e: 'new' });
    assert.match(await (await fetch(`${base}/suggestions`)).text(), /Зниклий \(новий проєкт\)/);
  } finally {
    await new Promise(resolve => { server.close(resolve); });
    await rm(dir, { recursive: true, force: true });
  }
});

test('панель: дані нових посилань правки підтягуються одразу; в історії — лише те, що запропоновано', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-'));
  const file = name => join(dir, name);
  const item = (id, urls) => ({ id, createdAt: now, status: 'new', projectId: channel.id, author: 'Оля', changes: { links: links({ added: urls.map(url => ({ url })) }) } });
  await writeFile(file('channels.json'), JSON.stringify([channel]));
  await writeFile(file('authors.json'), '[]');
  await writeFile(file('tags.json'), JSON.stringify(tagGroups));
  await writeFile(file('suggestions.json'), JSON.stringify([
    item('a', ['https://t.me/nyavky', 'https://t.me/kotyky/3019', 'https://www.youtube.com/@nyavky', 'https://www.instagram.com/nyavky']), item('b', ['https://t.me/shche_odyn']),
  ]));
  const asked = [];
  const server = createPanelServer({
    dataFile: file('channels.json'), tagsFile: file('tags.json'), coversDir: dir, archiveDir: file('archive'), suggestionsSource: { url: 'http://127.0.0.1:9', token: 'x', local: true },
    fetchPage: async url => {
      asked.push(url);
      return url.includes('/s/') ? '<div class="tgme_widget_message_wrap"><div class="tgme_widget_message x"><a class="tgme_widget_message_date"><time datetime="2026-12-20T10:00:00+00:00"></time></a></div></div>' : page;
    },
    fetchJson: async () => { throw new Error('HTTP 403: quota'); }, fetcher: async () => { throw new TypeError('fetch failed'); },
  });
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const records = async () => JSON.parse(await readFile(file('channels.json'), 'utf8'));
  try {
    const token = /name="token" value="([0-9a-f]+)"/.exec(await (await fetch(`${base}/suggestions`)).text())[1];
    assert.deepEqual(asked, [], 'черга сама нічого не читає');
    const accepted = await fetch(`${base}/suggestions`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ token, id: 'a', decision: 'accept', version: recordVersion(channel) }) });
    assert.equal(accepted.status, 303);
    const notice = new URL(accepted.headers.get('location'), base).searchParams.get('notice');
    assert.match(notice, /підтягнуто: Telegram\./);
    assert.match(notice, /@nyavky не прочитано: HTTP 403/);
    assert.deepEqual(asked, ['https://t.me/nyavky', 'https://t.me/s/nyavky'], 'допис наявного каналу — той самий канал');
    const [saved] = await records();
    const link = saved.links.find(entry => entry.url === 'https://t.me/nyavky');
    assert.deepEqual([link.subscribers.count, link.lastPost.date], [1234, '2026-12-20']);
    assert.equal(saved.links.length, 6, 'непрочитане посилання теж додано');
    assert.equal(saved.sourceDescriptions.find(entry => entry.url === link.url).text, 'Тут живуть нявки.');
    const [entry] = await readHistory(file('edit-history.jsonl'));
    assert.deepEqual(entry.changes.map(change => change.field), ['links']);
    assert.doesNotMatch(JSON.stringify(entry), /1234|Тут живуть/);

    const editor = await (await fetch(`${base}/channel?id=${channel.id}&suggestion=b`)).text();
    assert.match(editor, /value="https:\/\/t\.me\/shche_odyn"/);
    assert.match(editor, /name="link\.\d\.count" value="1234"[\s\S]*name="link\.\d\.count" value="1234"/);
  } finally {
    await new Promise(resolve => { server.close(resolve); });
    await rm(dir, { recursive: true, force: true });
  }
});

test('dev-сервер: правила беруться щоразу, тож після оновлення коду форма й сервер згодні', async () => {
  let answer = 'старі правила';
  const handler = localSuggestions({ file: ':memory:', worker: async () => ({ handleApi: async () => Response.json({ answer }) }) });
  const ask = async () => {
    const req = Object.assign((async function* () { yield Buffer.from('{}'); })(), { url: '/api/suggestions', method: 'POST', headers: {} });
    let body;
    await handler(req, { writeHead() {}, end: text => { body = text; } }, error => { throw error; });
    return JSON.parse(body).answer;
  };
  assert.equal(await ask(), 'старі правила');
  answer = 'нові правила';
  assert.equal(await ask(), 'нові правила');
});

test('чернетка форми: одна на проєкт, зникає за 30 днів; зіпсована чи вимкнене сховище — не помилка', () => {
  const items = new Map();
  const storage = { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key) };
  const [own, other] = [suggestionDraft(channel.id, () => storage), suggestionDraft('new', () => storage)];
  // Half typed: kept as it is, the rules are for sending.
  const draft = { savedAt: '2026-12-23T10:00:00.000Z', changes: { links: links({ added: [{ url: 't.m' }] }) }, comment: 'Ще', author: '' };
  assert.ok(own.put(draft));
  assert.deepEqual(own.get(new Date('2026-12-24T10:00:00Z')), draft);
  assert.equal(other.get(), null);
  assert.equal(own.get(new Date(Date.parse(draft.savedAt) + draftDays * 86_400_000)), null);
  assert.equal(items.size, 0, 'стара прибрана');
  for (const text of ['{', 'null', '[]', '{"schema":1}', '{"schema":2,"savedAt":"2026-12-23T10:00:00Z","changes":{}}', '{"schema":1,"savedAt":"колись","changes":{}}']) {
    storage.setItem(`khuk:suggestion:${channel.id}`, text);
    assert.equal(own.get(), null, text);
  }
  const off = suggestionDraft('new', () => { throw new Error('SecurityError'); });
  assert.deepEqual([off.put(draft), off.get(), off.remove()], [false, null, false]);
  assert.deepEqual([worthKeeping({ changes: {}, comment: ' ' }), worthKeeping({ changes: {}, comment: 'а' }), worthKeeping(draft)], [false, true, true]);
});
