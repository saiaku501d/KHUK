import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { changedFields, editPath, goneText, historyBadge, historyFieldLabels, historyTime, parseHistory, projectHistory } from '../src/lib/edit-history.ts';
import { publishedChannels } from '../src/lib/channels.ts';
import { channelFields } from '../scripts/lib/channel-editor.mjs';

const read = name => readFile(new URL(`../src/data/${name}`, import.meta.url), 'utf8');
const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/kotyky' }], categories: ['Арт'], kinds: [], origin: null,
  sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: 'erotic', depicted: [], interactions: [], tags: [], comment: null, description: null,
  sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};
let number = 0;
const entry = (changes, rest = {}) => ({
  id: `history-${number += 1}`, subject: { kind: 'project', id: channel.id }, name: channel.name, appliedAt: `2026-12-0${number % 9 + 1}T10:00:00+02:00`, origin: 'editor', action: 'updated', changes, ...rest,
});
const fields = (changes, record = channel) => projectHistory([entry(changes)], record).flatMap(row => row.fields);
const brief = (...args) => fields(...args).map(({ field, before, after }) => [field, before, after]);

test('правка: значення зі списків — словами, поля в порядку запису', () => {
  assert.deepEqual(brief([
    { field: 'maxLevel', after: 'explicit' }, { field: 'level', before: 'light', after: 'erotic' }, { field: 'depicted', before: ['women'], after: ['men', 'women'] },
    { field: 'tags', before: ['Неко'], after: ['Фурі'] }, { field: 'coverNsfw', before: false, after: true }, { field: 'inactive', after: { since: '2026-12-01', note: 'особисте' } },
  ]), [
    ['tags', ['Неко'], ['Фурі']], ['level', ['Легка еротика'], ['Еротика']], ['maxLevel', [], ['Порно']], ['depicted', ['Жінки'], ['Жінки', 'Чоловіки']],
    ['coverNsfw', ['Ні'], ['Так']], ['inactive', [], ['з 1 грудня 2026']],
  ]);
  assert.deepEqual(['level', 'tags'].map(field => historyBadge({ field, label: historyFieldLabels[field] })), ['Рівень', 'Теги']);
});

test('правка: те, що тепер означає категорія, — не зміна', () => {
  // «Новини» means the activity and others' work: only the category and the origin are news.
  assert.deepEqual(brief([
    { field: 'categories', before: [], after: ['Новини'] }, { field: 'origin', before: null, after: 'own' }, { field: 'activities', before: ['news', 'streams'], after: ['streams'] },
  ]), [['categories', [], ['Новини']], ['origin', [], ['Власне', 'Чуже']]]);
});

test('правка: прибраний чи змінений вільний текст не повертається через історію', () => {
  const telegram = { platform: 'telegram', url: 'https://t.me/kotyky' };
  const secret = 'https://t.me/tayemnyi_kanal';
  const found = brief([
    { field: 'links', before: [{ platform: 'telegram', url: secret, label: 'Таємна' }], after: [telegram, { platform: 'patreon', url: 'https://www.patreon.com/tayemna' }] },
    { field: 'name', before: 'Таємна назва', after: 'Ще одна таємна' }, { field: 'aliases', before: ['Таємна'], after: ['Також таємна'] }, { field: 'slug', before: 'tayemna', after: 'kotyky' },
    { field: 'comment', before: 'таємниця', after: 'таємне' }, { field: 'description', before: null, after: 'таємно' },
    { field: 'sourceDescriptions', before: [{ url: secret, language: 'uk', text: 'таємне' }], after: [] }, { field: 'authorIds', before: [], after: ['au-00000001'] },
    { field: 'cover', before: 'https://example.com/tayemna.png', after: null }, { field: 'невідоме', before: 'таємне', after: 'таємне 2' },
  ]);
  assert.doesNotMatch(JSON.stringify(found), /таєм|tayem|au-0/i);
  const byField = Object.fromEntries(found.map(([field, before, after]) => [field, [before, after]]));
  assert.deepEqual(byField.links, [[`Telegram — ${goneText}`], ['Telegram — t.me/kotyky', `Patreon — ${goneText}`]], 'адреса — лише та, що є на сторінці');
  assert.deepEqual([byField.name, byField.slug, byField.description, byField.cover], [[[goneText], [goneText]], [[goneText], ['kotyky']], [[], [goneText]], [['Інша обкладинка'], []]]);
  // KKHUI's example: the old name lives on among the others.
  assert.deepEqual(brief([{ field: 'name', before: 'Киці', after: 'Котики' }, { field: 'aliases', after: ['Киці'] }], { ...channel, aliases: ['Киці'] }),
    [['name', ['Киці'], ['Котики']], ['aliases', [], ['Киці']]]);
  const source = language => ({ url: telegram.url, language, observedOn: '2026-12-01', text: 'Текст' });
  const described = language => brief([{ field: 'sourceDescriptions', before: [], after: [source(language)] }], { ...channel, sourceDescriptions: [source(language)] })[0][2][0];
  assert.match(described('uk'), /^Telegram \(.+\): Текст$/);
  assert.doesNotMatch(described('ru'), /Текст/, 'російський опис не показується й тут');
});

test('правка: посилання — лише ті, що змінилися; лише порядок — усі', () => {
  const link = { platform: 'telegram', url: 'https://t.me/kotyky' };
  const second = { platform: 'patreon', url: 'https://www.patreon.com/kotyky' };
  const record = { ...channel, links: [link, second] };
  assert.deepEqual(brief([{ field: 'links', before: [link, second], after: [{ ...link, private: true, inactive: { since: '2026-12-01' } }, second] }], record),
    [['links', ['Telegram — t.me/kotyky'], ['Telegram — t.me/kotyky (приватний, не працює з 1 грудня 2026)']]]);
  assert.deepEqual(brief([{ field: 'links', before: [link, second], after: [second, link] }], record),
    [['links', ['Telegram — t.me/kotyky', 'Patreon — patreon.com/kotyky'], ['Patreon — patreon.com/kotyky', 'Telegram — t.me/kotyky']]]);
  assert.deepEqual(brief([{ field: 'links', before: [link], after: [{ ...link, subscribers: { below: 500, count: 320 } }] }], record)[0][1], ['Telegram — t.me/kotyky (підписників не вказано)']);
});

test('бічне меню: кожен рядок веде на сторінку правки, найновіше першим; пропозиція й створення сторінки — дві події, коли це різні дні', () => {
  const created = entry(undefined, { action: 'created', origin: 'import', appliedAt: '2026-11-17T12:00:00+02:00' });
  const edit = entry([{ field: 'level', before: null, after: 'erotic' }], { appliedAt: '2026-12-20T12:00:00+02:00' });
  const other = entry([{ field: 'level', before: null, after: 'light' }], { subject: { kind: 'project', id: 'ch-00000002' } });
  assert.deepEqual(projectHistory([created, other, edit], channel).map(row => [row.at.slice(0, 10), row.title, row.origin]), [
    ['2026-12-20', undefined, 'Редактор'], ['2026-11-17', 'Створено сторінку', 'Таблиця каналів'], ['2026-11-01', 'Запропоновано до каталогу', 'Таблиця каналів'],
  ]);
  const [last, page, submitted] = projectHistory([created, edit], channel);
  assert.equal(editPath(last), `/edits/${edit.id.slice(8)}/`);
  assert.equal(page.id, submitted.id, 'обидві дати початку — на одній сторінці');
  const own = { ...created, origin: 'editor', appliedAt: channel.submittedAt, relation: { splitFrom: 'ch-00000002' } };
  const [row, ...rest] = projectHistory([own], channel, [{ id: 'ch-00000002', name: 'Песики', slug: 'pesyky' }]);
  assert.deepEqual([row.title, row.source, rest], ['Додано до каталогу', { name: 'Песики', href: '/projects/pesyky/' }, []]);
  assert.equal(projectHistory([own], channel)[0].source, undefined, 'неопублікований проєкт не названо');
  assert.deepEqual(projectHistory([entry([{ field: 'authorIds', before: [], after: ['au-00000001'] }])], channel).filter(item => !item.title), [], 'лише непублічне — без рядка');
  assert.equal(historyTime('2026-12-06T12:05:00Z'), '06.12.2026, 14:05');
});

test('бічне меню: кожне поле запису має підпис, історія каталогу читається', async () => {
  const technical = ['id', 'submittedAt', 'updatedAt'];
  assert.deepEqual(channelFields.filter(field => !technical.includes(field) && !Object.hasOwn(historyFieldLabels, field)), []);
  const entries = parseHistory(await read('edit-history.jsonl'));
  const published = publishedChannels(JSON.parse(await read('channels.json')));
  for (const project of published) {
    const rows = projectHistory(entries, project, published);
    assert.ok(rows.length, project.name);
    for (const row of rows) assert.ok(row.title || row.fields.length, `${project.name}: порожній рядок`);
  }
});

test('історія: перейменована категорія показується під новою назвою', async () => {
  const [row] = changedFields([{ field: 'categories', before: [], after: ['Сайти'] }], publishedChannels(JSON.parse(await read('channels.json')))[0]);
  assert.deepEqual(row.after, ['Ініціативи']);
});

test('історія: перейменований тег показується під новою назвою', async () => {
  const [row] = changedFields([{ field: 'tags', before: [], after: ['Аніме'] }], publishedChannels(JSON.parse(await read('channels.json')))[0]);
  assert.deepEqual(row.after, ['Аніме й манґа']);
});
