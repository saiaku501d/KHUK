import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { historyFieldLabels, historyTime, parseHistory, projectHistory } from '../src/lib/edit-history.ts';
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
const lines = (changes, record = channel) => projectHistory([entry(changes)], record).flatMap(row => row.lines);

test('бічне меню: значення зі списків — словами, додане, прибране або «було → стало»', () => {
  assert.deepEqual(lines([
    { field: 'level', before: 'light', after: 'erotic' }, { field: 'maxLevel', after: 'explicit' }, { field: 'depicted', before: ['women'], after: ['women', 'men'] },
    { field: 'tags', before: ['Неко'], after: ['Фурі'] }, { field: 'coverNsfw', before: false, after: true }, { field: 'inactive', after: { since: '2026-12-01', note: 'особисте' } },
  ]), [
    { label: 'Рівень відвертості', from: 'Легка еротика', to: 'Еротика' }, { label: 'Найвідвертіше', added: ['Порно'] }, { label: 'Хто зображений', added: ['Чоловіки'] },
    { label: 'Теги', added: ['Фурі'], removed: ['Неко'] }, { label: 'Позначка NSFW на обкладинці', text: 'поставлено' }, { label: 'Неактивність', text: 'з 1 грудня 2026' },
  ]);
});

test('бічне меню: те, що тепер означає категорія, — не зміна', () => {
  // «Новини» means the activity and others' work: only the category and the added origin are news.
  assert.deepEqual(lines([
    { field: 'categories', before: [], after: ['Новини'] }, { field: 'origin', before: null, after: 'own' }, { field: 'activities', before: ['news', 'streams'], after: ['streams'] },
  ]), [{ label: 'Категорії', added: ['Новини'] }, { label: 'Походження', added: ['Власне й чуже'] }]);
});

test('бічне меню: прибраний чи змінений вільний текст не повертається через історію', () => {
  const telegram = { platform: 'telegram', url: 'https://t.me/kotyky' };
  const secret = 'https://t.me/tayemnyi_kanal';
  const found = lines([
    { field: 'links', before: [{ platform: 'telegram', url: secret }], after: [telegram, { platform: 'patreon', url: 'https://www.patreon.com/tayemna' }] },
    { field: 'name', before: 'Таємна назва', after: 'Ще одна таємна' }, { field: 'aliases', before: ['Таємна'], after: ['Також таємна'] },
    { field: 'comment', before: 'таємниця', after: 'таємне' }, { field: 'description', before: null, after: 'таємно' },
    { field: 'sourceDescriptions', before: [{ url: secret, text: 'таємне' }], after: [] }, { field: 'authorIds', before: [], after: ['au-00000001'] },
    { field: 'cover', before: 'https://example.com/tayemna.png', after: null },
  ]);
  assert.doesNotMatch(JSON.stringify(found), /тайєм|таєм|tayem|au-0/i);
  assert.deepEqual(found[0], { label: 'Посилання', added: ['Telegram — t.me/kotyky', 'Patreon'], removed: ['Telegram'] }, 'адреса — лише та, що є на сторінці');
  assert.deepEqual(found.slice(1).map(line => [line.label, line.text ?? line.removed]), [
    ['Назва', 'змінено'], ['Інші назви', 'змінено'], ['Коментар', 'змінено'], ['Опис каталогу', 'додано'], ['Описи з ресурсів', ['Telegram']], ['Обкладинка', 'прибрано'],
  ]);
  assert.deepEqual(lines([{ field: 'aliases', after: ['Киці'] }], { ...channel, aliases: ['Киці'] }), [{ label: 'Інші назви', added: ['Киці'] }]);
});

test('бічне меню: позначки того самого посилання й порядок', () => {
  const link = { platform: 'telegram', url: 'https://t.me/kotyky' };
  assert.deepEqual(lines([{ field: 'links', before: [link], after: [{ ...link, private: true, inactive: { since: '2026-12-01' }, subscribers: { below: 500 } }] }]),
    [{ label: 'Посилання: Telegram — t.me/kotyky', text: 'не працює, приватний, підписники' }]);
  const second = { platform: 'patreon', url: 'https://www.patreon.com/kotyky' };
  assert.deepEqual(lines([{ field: 'links', before: [link, second], after: [second, link] }]), [{ label: 'Посилання', text: 'змінено порядок' }]);
});

test('бічне меню: найновіше першим; пропозиція й створення сторінки — дві події, коли це різні дні', () => {
  const created = entry(undefined, { action: 'created', origin: 'import', appliedAt: '2026-11-17T12:00:00+02:00' });
  const edit = entry([{ field: 'level', before: null, after: 'erotic' }], { appliedAt: '2026-12-20T12:00:00+02:00' });
  const other = entry([{ field: 'level', before: null, after: 'light' }], { subject: { kind: 'project', id: 'ch-00000002' } });
  assert.deepEqual(projectHistory([created, other, edit], channel).map(row => [row.at.slice(0, 10), row.title, row.origin]), [
    ['2026-12-20', undefined, 'Редактор'], ['2026-11-17', 'Створено сторінку', 'Таблиця каналів'], ['2026-11-01', 'Проєкт запропоновано до каталогу', 'Таблиця каналів'],
  ]);
  const own = { ...created, origin: 'editor', appliedAt: channel.submittedAt, relation: { splitFrom: 'ch-00000002' } };
  const [row, ...rest] = projectHistory([own], channel, [{ id: 'ch-00000002', name: 'Песики', slug: 'pesyky' }]);
  assert.deepEqual([row.title, row.source, rest], ['Проєкт додано до каталогу', { name: 'Песики', href: '/projects/pesyky/' }, []]);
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
    for (const row of rows) assert.ok(row.title || row.lines.length, `${project.name}: порожній рядок`);
  }
});
