import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  channelFromForm, createChannel, EditProblem, kyivNow, linksFromForm, recordVersion, sourceDescriptionsFromForm, updateChannel,
} from '../scripts/lib/channel-editor.mjs';
import { editorPage, knownValues, listPage } from '../scripts/lib/editor-pages.mjs';
import { readHistory } from '../scripts/lib/edit-history.mjs';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';
import { classification } from '../src/lib/classification.ts';

const tagGroups = [
  { id: 'theme', label: 'Тематика', tags: ['Фурі', 'Неко'] },
  { id: 'fandom', label: 'Фандоми', tags: ['Аніме'] },
];
const now = '2026-12-17T21:00:00+02:00';
const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/kotyky', subscribers: { below: 500 } }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: 'full', level: null, depicted: [], interactions: [], tags: [],
  comment: null, description: null, sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};
const other = { ...channel, id: 'ch-00000002', slug: 'inshyi', name: 'Інший', links: [{ platform: 'telegram', url: 'https://t.me/inshyi' }] };

/**
 * The form the panel shows for a record, as the browser would send it untouched. What the categories mean is locked
 * there and locked inputs are not sent: only the stored values go.
 */
function formOf(record, changes = {}) {
  const full = classification(record);
  const form = new URLSearchParams({
    id: record.id, version: recordVersion(record), name: record.name, slug: record.slug,
    level: record.level ?? '', explicitness: record.explicitness ?? '', comment: record.comment ?? '',
    cover: record.cover ?? '', description: record.description ?? '',
  });
  for (const origin of ['own', 'others']) if ([origin, 'both'].includes(record.origin)) form.append('origin', origin);
  if (full.origins.includes('others')) form.set('sources', record.sources ?? '');
  if (record.ai) form.set('ai', '1');
  if (record.selfDepicted) form.set('selfDepicted', '1');
  for (const name of ['kinds', 'styles', 'activities', 'tags']) for (const value of record[name]) form.append(name, value);
  record.sourceDescriptions.forEach((source, i) => {
    for (const key of ['url', 'language', 'observedOn', 'text']) form.set(`source.${i}.${key}`, source[key]);
  });
  if (record.verified) form.set('verified', '1');
  if (record.coverNsfw) form.set('coverNsfw', '1');
  for (const name of ['categories', 'depicted', 'interactions']) for (const value of record[name]) form.append(name, value);
  record.links.forEach((link, i) => {
    form.set(`link.${i}.platform`, '');
    form.set(`link.${i}.url`, link.url);
    form.set(`link.${i}.below`, String(link.subscribers?.below ?? ''));
  });
  for (const [key, value] of Object.entries(changes)) {
    if (Array.isArray(value)) { form.delete(key); for (const item of value) form.append(key, item); }
    else if (value === null) form.delete(key);
    else form.set(key, value);
  }
  return form;
}

test('панель: посилання з форми — порожні рядки пропущено, платформа за адресою, порядок як на сайті', () => {
  const form = new URLSearchParams({
    'link.0.url': 'https://www.patreon.com/kotyky', 'link.0.platform': '',
    'link.1.url': '  ', 'link.1.platform': 'twitter',
    'link.2.url': 'https://t.me/kotyky', 'link.2.platform': '', 'link.2.below': '1 000', 'link.2.checkedAt': '2026-12-17',
    'link.10.url': 'https://kotyky.example/', 'link.10.platform': 'other', 'link.10.label': 'Магазин', 'link.10.count': 'багато',
  });
  assert.deepEqual(linksFromForm(form), [
    { platform: 'telegram', url: 'https://t.me/kotyky', subscribers: { below: 1000, checkedAt: '2026-12-17' } },
    { platform: 'patreon', url: 'https://www.patreon.com/kotyky' },
    { platform: 'other', url: 'https://kotyky.example/', label: 'Магазин', subscribers: { count: 'багато' } },
  ]);
});

test('панель: незмінена форма нічого не записує, зміна ставить updatedAt', () => {
  const list = [channel, other];
  const same = updateChannel(list, formOf(channel), { tagGroups, now });
  assert.equal(same.changed, false);
  assert.equal(same.list, list);

  const result = updateChannel(list, formOf(channel, { tags: ['Аніме', 'Фурі'], level: 'erotic', depicted: ['women'] }), { tagGroups, now });
  assert.equal(result.changed, true);
  assert.deepEqual(result.channel.tags, ['Фурі', 'Аніме'], 'теги в порядку словника');
  assert.equal(result.channel.level, 'erotic');
  assert.equal(result.channel.updatedAt, now);
  assert.equal(result.channel.submittedAt, channel.submittedAt);
  assert.deepEqual(Object.keys(result.channel), Object.keys(channel), 'поля в тому ж порядку');
  assert.equal(result.list[1], other);
  assert.deepEqual(validateChannels(result.list, tagGroups), []);
});

test('панель: неактивність без дати — з датою зміни; невідомі теги й значення відкидаються', () => {
  const record = channelFromForm(formOf(channel, { inactive: '1', inactiveSince: '', inactiveNote: '  Мовчить з літа ', tags: ['Вигадане', 'Неко'], level: 'hard' }),
    channel, { tagGroups, now });
  assert.deepEqual(record.inactive, { since: '2026-12-17', note: 'Мовчить з літа' });
  assert.deepEqual(record.tags, ['Неко']);
  assert.equal(record.level, null);
  assert.equal(Object.keys(record).indexOf('inactive'), Object.keys(record).indexOf('verified') - 1);

  // What the form shows differently from the record (the order of kinds, a date without its time) is not a change.
  const stored = { ...channel, kinds: ['photo', 'gif'], links: [{ ...channel.links[0], subscribers: { below: 500, checkedAt: '2026-12-01T10:00:00+02:00' } }] };
  const same = updateChannel([stored], formOf(stored, { kinds: ['gif', 'photo', 'drawn'], 'link.0.checkedAt': '2026-12-01' }), { tagGroups, now });
  assert.equal(same.changed, false, 'мальоване випливає з «Арт», порядок видів — з classification.ts');
  assert.deepEqual(channelFromForm(formOf(stored, { kinds: ['video', 'gif', 'audio'] }), stored, { tagGroups, now }).kinds, ['video', 'gif']);
});

test('панель: підпис за замовчуванням — назва платформи, не зберігається; роль посилання', () => {
  const form = new URLSearchParams({
    'link.0.url': 'https://t.me/BobermaGames', 'link.0.platform': 'telegram', 'link.0.label': 'Telegram', 'link.0.role': 'announcements',
    'link.1.url': 'https://www.youtube.com/@Bobermaa', 'link.1.platform': '', 'link.1.label': 'YouTube', 'link.1.role': '',
    'link.2.url': 'https://t.me/BobermaChat', 'link.2.platform': 'telegram', 'link.2.label': 'Чат', 'link.2.role': 'official',
  });
  assert.deepEqual(linksFromForm(form), [
    { platform: 'telegram', url: 'https://t.me/BobermaGames', role: 'announcements' },
    { platform: 'telegram', url: 'https://t.me/BobermaChat', label: 'Чат' },
    { platform: 'youtube', url: 'https://www.youtube.com/@Bobermaa' },
  ]);
  const record = { ...channel, links: [{ platform: 'telegram', url: 'https://t.me/kotyky', role: 'backup' }, { platform: 'other', url: 'https://kotyky.example/', label: 'Магазин' }] };
  const html = editorPage(record, { token: 't', tagGroups, known: knownValues([record]) });
  assert.match(html, /<option value="telegram" selected>Telegram<\/option>/, 'платформа видна, а не «За адресою»');
  assert.match(html, /name="link\.0\.label" value="Telegram"/, 'підпис — назва платформи');
  assert.match(html, /name="link\.1\.label" value="Магазин"/);
  assert.match(html, /<option value="backup"[^>]*selected>Резерв<\/option>/);
  assert.match(html, /data-platforms="[^"]*t\.me/, 'скрипт панелі знає хости платформ');
  // The form as shown, with the caption filled in, saves nothing new.
  const shown = formOf(record, { 'link.0.label': 'Telegram', 'link.0.platform': 'telegram', 'link.0.role': 'backup', 'link.1.label': 'Магазин', 'link.1.platform': 'other' });
  assert.equal(updateChannel([record], shown, { tagGroups, now }).changed, false);
});

test('панель: рівень ресурсу — лише коли відрізняється від рівня проєкту', () => {
  const record = channelFromForm(formOf(channel, {
    level: 'explicit', 'link.0.level': 'explicit', 'link.1.url': 'https://www.youtube.com/@kotyky', 'link.1.level': 'none',
  }), channel, { tagGroups, now });
  assert.deepEqual(record.links, [
    { platform: 'telegram', url: 'https://t.me/kotyky', subscribers: { below: 500 } },
    { platform: 'youtube', url: 'https://www.youtube.com/@kotyky', level: 'none' },
  ], 'рівень, що збігається з проєктом, не зберігається');
  const html = editorPage({ ...channel, level: 'explicit', links: record.links }, { token: 't', tagGroups, known: knownValues([channel]) });
  assert.match(html, /<option value="none"[^>]*selected>Без відвертого<\/option>/);
  assert.match(html, /<option value="">Як у проєкту<\/option>/);
});

test('панель: кілька категорій — у порядку classification.ts, лише зі списку', () => {
  const record = channelFromForm(formOf(channel, { categories: ['Переклад', 'Арт', 'Нова', 'Анімації'] }), channel, { tagGroups, now });
  assert.deepEqual(record.categories, ['Анімації', 'Арт', 'Переклад']);
  assert.equal(Object.keys(record).indexOf('categories'), Object.keys(channel).indexOf('categories'));
  assert.deepEqual(channelFromForm(formOf(channel, { categories: [] }), channel, { tagGroups, now }).categories, []);
  const html = editorPage(channel, { token: 't', tagGroups, known: knownValues([channel]) });
  assert.doesNotMatch(html, /categoriesOther/);
  assert.match(html, /<label title="Канал художника з власними малюнками\. Означає: мальоване, власне"><input type="checkbox" name="categories" value="Арт" checked data-means="[^"]+"> Арт<\/label>/);
});

test('панель: те, що означають категорії, вибрано й заблоковано з назвою категорії; не зберігається; суперечність — помилка', () => {
  const html = editorPage({ ...channel, kinds: ['photo'] }, { token: 't', tagGroups, known: knownValues([channel]) });
  assert.match(html, /<label title="[^"]+" data-from="Арт"><input type="checkbox" name="kinds" value="drawn" checked disabled data-explicit="0"> Мальоване<\/label>/);
  assert.match(html, /<label title="Фотознімки[^"]+"><input type="checkbox" name="kinds" value="photo" checked data-explicit="1"> Фотографії<\/label>/, 'збережене — не заблоковане');
  assert.match(html, /<label title="[^"]+" data-from="Арт"><input type="checkbox" name="origin" value="own" checked disabled data-explicit="0"> Власне<\/label>/);
  assert.match(html, /<input type="checkbox" name="origin" value="others" data-explicit="0"> Чуже/, 'друге походження можна додати');
  assert.match(html, /name="sources" value="with" disabled/, 'джерела — лише для чужого');
  assert.match(html, /<label title="[^"]+"><input type="checkbox" name="styles" value="anime" data-explicit="0"> Стилізоване<\/label>/, 'стиль «Арт» не означає');
  const cosplay = editorPage({ ...channel, categories: ['Косплей'], kinds: [], styles: ['anime'] }, { token: 't', tagGroups, known: knownValues([channel]) });
  assert.match(cosplay, /data-from="Косплей"><input type="checkbox" name="styles" value="real" checked disabled data-explicit="0"> Реальне/);
  assert.match(cosplay, /<input type="checkbox" name="styles" value="anime" checked data-explicit="1"> Стилізоване/, 'другий стиль — поруч із категорією');
  assert.match(html, /data-means="\{&quot;kinds&quot;:\[&quot;drawn&quot;\],&quot;origin&quot;:&quot;own&quot;\}"/, 'значення категорії — для скрипту');

  const saved = channelFromForm(formOf(channel, { kinds: ['photo'], activities: ['blog'], styles: ['anime', 'real'], ai: '1' }), channel, { tagGroups, now });
  assert.deepEqual([saved.kinds, saved.origin, saved.activities, saved.styles, saved.ai], [['photo'], null, ['blog'], ['real', 'anime'], true]);
  // Without the script: another category, and what the old one meant (locked, so not sent) goes with it.
  const moved = channelFromForm(formOf(channel, { categories: ['Добірки'], origin: 'others', sources: 'with' }), channel, { tagGroups, now });
  assert.deepEqual([moved.kinds, moved.origin, moved.sources], [[], null, 'with']);
  // An artist who also translates: both categories, both origins, nothing to choose between.
  const both = editorPage({ ...channel, categories: ['Арт', 'Переклад'] }, { token: 't', tagGroups, known: knownValues([channel]) });
  assert.match(both, /data-from="Арт"><input type="checkbox" name="origin" value="own" checked disabled/);
  assert.match(both, /data-from="Переклад"><input type="checkbox" name="origin" value="others" checked disabled/);
  assert.doesNotMatch(both, /name="sources" value="with" disabled/, 'є чуже — є й джерела');
  const save = changes => channelFromForm(formOf(channel, changes), channel, { tagGroups, now });
  assert.deepEqual([save({ categories: ['Арт', 'Переклад'], sources: 'with' })].map(({ origin, sources }) => [origin, sources]), [[null, 'with']]);
  assert.equal(save({ origin: ['others'] }).origin, 'others', 'поруч із «Артом»');
  assert.equal(save({ categories: [], origin: ['own', 'others'] }).origin, 'both');
});

test('панель: помилки даних і чужа версія запису не записуються', () => {
  const list = [channel, other];
  const fails = (form, status, text) => assert.throws(() => updateChannel(list, form, { tagGroups, now }), error =>
    error instanceof EditProblem && error.status === status && [error.message, ...error.problems].some(line => line.includes(text)));
  fails(formOf(channel, { slug: 'inshyi' }), 422, 'slug «inshyi» уже є');
  fails(formOf(channel, { 'link.0.url': 'https://vk.com/kotyky' }), 422, 'російський ресурс');
  fails(formOf(channel, { 'link.0.below': 'сотня' }), 422, 'subscribers');
  fails(formOf(channel, { version: recordVersion(other) }), 409, 'Запис змінився');
  fails(formOf({ ...channel, id: 'ch-0000000f' }), 404, 'не знайдено');
});

test('панель: новий канал — id з посилання, адреса з назви, той самий канал двічі не додається', () => {
  const list = [channel, other];
  const form = new URLSearchParams({ name: 'Котики', 'link.0.url': 'https://t.me/novi_kotyky', verified: '1', categories: 'Арт' });
  const { list: next, channel: added } = createChannel(list, form, { tagGroups, now });
  assert.match(added.id, /^ch-[0-9a-f]{8}$/);
  assert.equal(added.slug, 'kotyky-2');
  assert.equal(added.submittedAt, now);
  assert.equal(added.updatedAt, now);
  assert.deepEqual(added.categories, ['Арт']);
  assert.equal(next.length, 3);
  assert.deepEqual(validateChannels(next, tagGroups), []);

  assert.throws(() => createChannel(list, new URLSearchParams({ name: 'Ще раз', 'link.0.url': 'https://T.me/Kotyky/' }), { tagGroups, now }),
    error => error.status === 409 && error.twin === channel);
  assert.throws(() => createChannel(list, new URLSearchParams({ name: 'Без посилань' }), { tagGroups, now }), /хоча б одне посилання/);
});

test('панель: дата за київським часом у форматі даних', () => {
  assert.equal(kyivNow(new Date('2026-12-17T19:05:09Z')), '2026-12-17T21:05:09+02:00');
  assert.equal(kyivNow(new Date('2026-07-01T09:00:00Z')), '2026-07-01T12:00:00+03:00');
});

test('панель: сторінки екранують дані й показують вибране', () => {
  const tricky = { ...channel, name: '<script>alert(1)</script>', tags: ['Неко'], level: 'light' };
  const known = knownValues([tricky, other]);
  const html = editorPage(tricky, { token: 't0k', tagGroups, known });
  assert.ok(!html.includes('<script>alert'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.match(html, /name="tags" value="Неко" checked/);
  assert.match(html, /name="level" value="light" checked/);
  assert.match(html, /name="categories" value="Арт" checked/);
  assert.match(html, /name="categories" value="Анімації" data-means/, 'усі категорії зі списку — на вибір');
  assert.match(html, /name="version" value="[0-9a-f]{64}"/);
  assert.match(html, /name="token" value="t0k"/);
  const list = listPage([tricky, other], { view: 'untagged' });
  assert.match(list, /Знайдено: 1 із 2/);
  assert.ok(list.includes('Інший') && !list.includes('alert(1)</a>'));
});

test('панель: сервер приймає лише власні форми з токеном і записує файл', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-panel-'));
  const dataFile = join(dir, 'channels.json');
  const tagsFile = join(dir, 'tags.json');
  await writeFile(dataFile, `${JSON.stringify([channel, other], null, 2)}\n`);
  await writeFile(tagsFile, JSON.stringify(tagGroups));
  const server = createPanelServer({ dataFile, tagsFile });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(`${base}/channel?id=${channel.id}`)).text();
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const post = (form, headers = {}) => fetch(`${base}/channel`, {
      method: 'POST', redirect: 'manual', body: form, headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    });
    const form = formOf(channel, { tags: ['Фурі'] });

    assert.equal((await post(form)).status, 403, 'без токена');
    form.set('token', 'x'.repeat(64));
    assert.equal((await post(form)).status, 403, 'чужий токен');
    form.set('token', token);
    assert.equal((await post(form, { origin: 'https://evil.example' })).status, 403, 'інший сайт');
    assert.equal((await post(form, { 'sec-fetch-site': 'cross-site' })).status, 403, 'міжсайтовий запит');
    assert.equal((await post(form, { origin: 'null' })).status, 403, '«null» без same-origin');
    assert.equal(JSON.parse(await readFile(dataFile, 'utf8'))[0].tags.length, 0, 'відхилені запити нічого не записали');

    const saved = await post(form, { origin: base });
    assert.equal(saved.status, 303);
    assert.match(saved.headers.get('location'), /^\/channel\?id=ch-00000001&notice=/);
    const written = JSON.parse(await readFile(dataFile, 'utf8'));
    assert.deepEqual(written[0].tags, ['Фурі']);
    assert.notEqual(written[0].updatedAt, channel.updatedAt);
    const [edit, ...more] = await readHistory(join(dir, 'edit-history.jsonl'));
    assert.equal(more.length, 0, 'відхилені запити не потрапили до історії');
    assert.deepEqual([edit.action, edit.appliedAt, edit.changes], ['updated', written[0].updatedAt, [{ field: 'tags', before: [], after: ['Фурі'] }]]);
    assert.ok((await readFile(dataFile, 'utf8')).endsWith('}\n]\n'), 'формат файла як у репозиторії');

    // The same old form again: the record changed since, so nothing is written and the form is shown with the reason.
    const stale = await post(form, { origin: base });
    assert.equal(stale.status, 409);
    assert.match(await stale.text(), /Запис змінився/);

    const wrong = await post(formOf(written[0], { token, slug: 'inshyi' }), { origin: base });
    assert.equal(wrong.status, 422);
    const html = await wrong.text();
    assert.match(html, /slug «inshyi» уже є/);
    assert.match(html, /name="slug" value="inshyi"/, 'введене лишається у формі');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('посилання «Редагувати в панелі» — лише під npm run dev', async () => {
  const component = await readFile(new URL('../src/components/LocalEditLink.astro', import.meta.url), 'utf8');
  assert.match(component, /\{import\.meta\.env\.DEV && \(/);
  const page = await readFile(new URL('../src/pages/projects/[slug].astro', import.meta.url), 'utf8');
  assert.match(page, /<LocalEditLink id=\{channel\.id\} \/>/);
});

test('скрипти впізнають прямий запуск і на Windows (file:///E:/… проти E:\\…)', async () => {
  const { isMain } = await import('../scripts/lib/is-main.mjs');
  assert.ok(isMain('file:///E:/Khty/KHUK/scripts/editor-panel.mjs', 'E:\\Khty\\KHUK\\scripts\\editor-panel.mjs', true));
  assert.ok(isMain('file:///E:/Khty/KHUK/scripts/editor-panel.mjs', 'e:\\khty\\KHUK\\scripts\\editor-panel.mjs', true));
  assert.ok(!isMain('file:///E:/Khty/KHUK/scripts/editor-panel.mjs', 'E:\\Khty\\KHUK\\scripts\\validate-data.mjs', true));
  assert.ok(isMain('file:///home/u/KHUK/scripts/x.mjs', '/home/u/KHUK/scripts/x.mjs', false));
  assert.ok(!isMain('file:///home/u/KHUK/scripts/x.mjs', undefined, false));
});

test('npm run validate:data справді перевіряє дані, а не мовчки завершується', async () => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { fileURLToPath } = await import('node:url');
  const { stdout } = await promisify(execFile)(process.execPath, [fileURLToPath(new URL('../scripts/validate-data.mjs', import.meta.url))]);
  assert.match(stdout, /Дані в порядку: \d+ проєктів/);
});

test('панель: описи — власний і з ресурсів каналу; порожній текст прибирає опис, мову й дату заповнено', () => {
  const form = new URLSearchParams({
    'source.0.url': 'https://t.me/kotyky', 'source.0.language': '', 'source.0.observedOn': '', 'source.0.text': ' Тут живуть котики й їхні історії. ',
    'source.1.url': 'https://t.me/kotyky', 'source.1.language': 'uk', 'source.1.observedOn': '2026-12-01', 'source.1.text': '   ',
    'source.2.url': 'https://t.me/kotyky', 'source.2.language': '', 'source.2.observedOn': '2026-12-02', 'source.2.text': 'Cats and their stories',
  });
  assert.deepEqual(sourceDescriptionsFromForm(form, now), [
    { url: 'https://t.me/kotyky', language: 'uk', observedOn: '2026-12-17', text: 'Тут живуть котики й їхні історії.' },
    { url: 'https://t.me/kotyky', language: 'en', observedOn: '2026-12-02', text: 'Cats and their stories' },
  ]);

  const described = { ...channel, description: 'Котики.\n\n- руді\n- сірі', sourceDescriptions: [
    { url: 'https://t.me/kotyky', language: 'uk', observedOn: '2026-12-01', text: 'Опис з Telegram' },
  ] };
  assert.equal(updateChannel([described], formOf(described), { tagGroups, now }).changed, false, 'незмінена форма з описами');
  const cleared = updateChannel([described], formOf(described, { description: '', 'source.0.text': '' }), { tagGroups, now });
  assert.equal(cleared.channel.description, null);
  assert.deepEqual(cleared.channel.sourceDescriptions, []);
  // A description must belong to a link of the channel: removing the link without its description is refused.
  assert.throws(() => updateChannel([described], formOf(described, { 'link.0.url': 'https://t.me/novi' }), { tagGroups, now }),
    error => error.problems.some(line => line.includes('не посилання цього проєкту')));
  const html = editorPage(described, { token: 't', tagGroups, known: knownValues([described]) });
  assert.match(html, /name="description"[^>]*>Котики\./);
  assert.match(html, /name="source\.0\.text"[^>]*>Опис з Telegram/);
  assert.match(html, /<template data-row="source">/);
});

test('архів аватарів: аватари проєкту за його посиланнями — поточний першим; чужі й дивні імена — ні', async () => {
  const { archiveChoices } = await import('../scripts/lib/avatar-archive.mjs');
  const archive = {
    'https://t.me/kotyky': { page: 'https://t.me/kotyky', project: 'ch-зовсім-інший', current: 'kotyky-bbbbbbbbbb.jpg', versions: [
      { file: 'kotyky-aaaaaaaaaa.jpg', firstSeen: '2026-12-01', lastSeen: '2026-12-14' },
      { file: 'kotyky-bbbbbbbbbb.jpg', firstSeen: '2026-12-21', lastSeen: '2026-12-21' },
      { file: '../channels.json', firstSeen: '2026-12-21', lastSeen: '2026-12-21' },
    ] },
    'https://t.me/inshyi': { page: 'https://t.me/inshyi', current: 'inshyi-cccccccccc.jpg', versions: [{ file: 'inshyi-cccccccccc.jpg', firstSeen: '2026-12-21', lastSeen: '2026-12-21' }] },
  };
  const choices = archiveChoices({ ...channel, links: [{ platform: 'telegram', url: 'https://t.me/s/Kotyky/5' }] }, archive);
  assert.deepEqual(choices.map(choice => [choice.file, choice.current]), [['kotyky-bbbbbbbbbb.jpg', true], ['kotyky-aaaaaaaaaa.jpg', false]]);
  assert.deepEqual(archiveChoices({ ...channel, links: [{ platform: 'youtube', url: 'https://youtube.com/@k' }] }, archive), []);
});

test('панель: «Взяти обкладинкою» з архіву копіює файл, зберігає форму з іншими змінами ; NSFW — за кнопкою', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-archive-'));
  const dataFile = join(dir, 'channels.json');
  const tagsFile = join(dir, 'tags.json');
  const archiveDir = join(dir, 'archive');
  const coversDir = join(dir, 'covers');
  const nsfw = { ...channel, coverNsfw: true };
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 7]);
  const { mkdir } = await import('node:fs/promises');
  await mkdir(archiveDir);
  await writeFile(join(archiveDir, 'kotyky-aaaaaaaaaa.jpg'), jpg);
  await writeFile(join(archiveDir, 'index.json'), JSON.stringify({ 'https://t.me/kotyky': {
    page: 'https://t.me/kotyky', project: nsfw.id, current: 'kotyky-aaaaaaaaaa.jpg', versions: [
      { file: 'kotyky-aaaaaaaaaa.jpg', firstSeen: '2026-12-21', lastSeen: '2026-12-21' },
      { file: 'kotyky-0000000000.jpg', firstSeen: '2026-12-01', lastSeen: '2026-12-02' },
    ] } }));
  await writeFile(dataFile, `${JSON.stringify([nsfw, other], null, 2)}\n`);
  await writeFile(tagsFile, JSON.stringify(tagGroups));
  const server = createPanelServer({ dataFile, tagsFile, archiveDir, coversDir });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(`${base}/channel?id=${nsfw.id}`)).text();
    assert.match(page, /Аватари з архіву Telegram/);
    assert.match(page, /<img src="\/archive\/kotyky-aaaaaaaaaa\.jpg"/);
    assert.match(page, /formaction="\/archive\/use" name="archiveFile" value="kotyky-aaaaaaaaaa\.jpg"/);
    assert.match(page, /name="archiveNsfwFile" value="kotyky-aaaaaaaaaa\.jpg"/);
    assert.doesNotMatch((await (await fetch(`${base}/channel?id=${other.id}`)).text()), /Аватари з архіву/, 'в іншого проєкту архіву немає');

    const image = await fetch(`${base}/archive/kotyky-aaaaaaaaaa.jpg`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/jpeg');
    for (const path of ['/archive/index.json', '/archive/..%2Fchannels.json', '/archive/kotyky-0000000000.jpg'])
      assert.equal((await fetch(`${base}${path}`)).status, 404, path);

    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const use = form => fetch(`${base}/archive/use`, {
      method: 'POST', redirect: 'manual', body: form, headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    });
    assert.equal((await use(formOf(nsfw, { archiveFile: 'kotyky-aaaaaaaaaa.jpg' }))).status, 403, 'без токена');
    const missing = await use(formOf(nsfw, { token, archiveFile: 'kotyky-0000000000.jpg' }));
    assert.equal(missing.status, 422);
    assert.match(await missing.text(), /його вже немає в архіві/);
    assert.equal((await use(formOf(nsfw, { token, archiveFile: 'inshyi-cccccccccc.jpg' }))).status, 422, 'не з архіву цього проєкту');

    const used = await use(formOf(nsfw, { token, archiveFile: 'kotyky-aaaaaaaaaa.jpg', tags: ['Неко'] }));
    assert.equal(used.status, 303);
    const saved = JSON.parse(await readFile(dataFile, 'utf8'))[0];
    assert.equal(saved.cover, '/covers/kotyky-aaaaaaaaaa.jpg');
    assert.equal(saved.coverNsfw, false);
    assert.deepEqual(saved.tags, ['Неко'], 'інші зміни форми теж збережено');
    assert.notEqual(saved.updatedAt, nsfw.updatedAt);
    assert.deepEqual(await readFile(join(coversDir, 'kotyky-aaaaaaaaaa.jpg')), jpg);
    assert.match(await (await fetch(`${base}/channel?id=${nsfw.id}`)).text(), /<figure class="taken">/);

    const explicit = await use(formOf(saved, { token, archiveNsfwFile: 'kotyky-aaaaaaaaaa.jpg' }));
    assert.match(decodeURIComponent(explicit.headers.get('location').replace(/\+/g, ' ')), /з позначкою NSFW/);
    const marked = JSON.parse(await readFile(dataFile, 'utf8'))[0];
    assert.deepEqual([marked.cover, marked.coverNsfw], ['/covers/kotyky-aaaaaaaaaa.jpg', true], 'відверта обкладинка з позначкою');
    const font = await fetch(`${base}/fonts/flags.woff2`);
    assert.deepEqual([font.status, font.headers.get('content-type')], [200, 'font/woff2']);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('панель: платний доступ — перемикач; «Немає» прибирає поле, незмінена форма нічого не змінює', () => {
  const save = (record, paywall) => updateChannel([record], formOf(record, { paywall }), { tagGroups, now });
  const paid = save(channel, 'partial').channel;
  assert.equal(paid.paywall, 'partial');
  assert.match(editorPage(paid, { token: 't', tagGroups, known: knownValues() }), /name="paywall" value="partial" checked/);
  assert.equal(save(paid, 'partial').changed, false);
  assert.equal(Object.hasOwn(save(paid, '').channel, 'paywall'), false);
  assert.equal(save(channel, '').changed, false);
  assert.equal(save(channel, 'вигадане').changed, false);
});

test('панель: зображення з файла чи буфера зберігається в public/covers/, запис не змінюється', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-picture-'));
  const [dataFile, tagsFile, coversDir] = ['channels.json', 'tags.json', 'covers'].map(name => join(dir, name));
  const data = `${JSON.stringify([channel], null, 2)}\n`;
  await writeFile(dataFile, data);
  await writeFile(tagsFile, JSON.stringify(tagGroups));
  const server = createPanelServer({ dataFile, tagsFile, coversDir });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(`${base}/channel?id=${channel.id}`)).text();
    assert.match(page, /data-picture="cover"/);
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 9]);
    const post = (body, headers = {}) => fetch(`${base}/covers?name=${encodeURIComponent('../Котики_1')}`, { method: 'POST', body,
      headers: { 'content-type': 'image/jpeg', 'x-panel-token': token, origin: base, ...headers } });
    const saved = await post(jpg);
    assert.equal(saved.status, 200);
    const { cover } = await saved.json();
    assert.match(cover, /^\/covers\/1-[0-9a-f]{10}\.jpg$/, 'безпечне імʼя в самій теці обкладинок');
    assert.deepEqual(Buffer.from(await (await fetch(`${base}${cover}`)).arrayBuffer()), jpg);
    assert.equal(await readFile(dataFile, 'utf8'), data);
    assert.equal((await post(jpg, { 'x-panel-token': 'інший'.length.toString() })).status, 403);
    assert.equal((await post(jpg, { origin: 'https://example.com' })).status, 403);
    assert.equal((await post(jpg, { 'content-type': 'text/plain' })).status, 403);
    const fake = await post(Buffer.from('<svg onload="alert(1)"/>'));
    assert.deepEqual([fake.status, (await fake.json()).error], [422, 'Це не зображення JPEG, PNG, WebP чи GIF.']);
    assert.equal((await post(Buffer.alloc(5 * 1024 * 1024 + 1, 0xff))).status, 413);
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
