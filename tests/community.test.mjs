// The page of the community: what of suggestions everybody sees, how they stand, the edits of the whole catalog and the
// upkeep planned in the panel.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleApi } from '../worker/suggestions.js';
import { decidedDays, suggestionRef, suggestionRow, waitingDays } from '../src/lib/community.ts';
import { catalogHistory } from '../src/lib/edit-history.ts';
import { maintenanceProblems, plannedWhen, upcoming } from '../src/lib/maintenance.ts';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { historyEntries } from '../scripts/lib/edit-history.mjs';
import { localDatabase } from '../scripts/lib/local-suggestions.mjs';
import { readMaintenance, recordRun } from '../scripts/lib/maintenance.mjs';
import { decided, pullSuggestions, readSuggestions, tellDecisions, writeSuggestions } from '../scripts/lib/suggestions.mjs';

const site = { url: 'https://khuk.example', token: 'secret' };
const settings = () => ({ SUGGESTIONS: localDatabase(), TURNSTILE_SECRET: 'turnstile', SUGGESTIONS_TOKEN: 'secret' });
const human = async () => Response.json({ success: true });
const edit = { projectId: 'ch-00000001', changes: { name: 'Таємна назва' }, author: 'Тарас', comment: 'Таємний коментар', turnstileToken: 'ok' };
const project = { isNew: true, changes: { links: { added: [{ url: 'https://t.me/taiemna_adresa' }], changed: [], removed: [] } }, turnstileToken: 'ok' };
const inFolder = async run => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-'));
  try { await run(name => join(dir, name), dir); } finally { await rm(dir, { recursive: true, force: true }); }
};

test('стан пропозиції: видно всім від надсилання до рішення, а слова відвідувача — ніколи', async () => inFolder(async file => {
  const env = settings();
  const at = new Date('2026-12-23T10:00:00Z');
  const later = days => new Date(at.getTime() + days * 86_400_000);
  const site2 = now => (url, options) => handleApi(new Request(url, { ...options, redirect: 'manual' }), env, { now, fetcher: human });
  const send = async body => (await site2(at)(`${site.url}/api/suggestions`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const seen = async (now = at) => {
    const response = await site2(now)(`${site.url}/api/suggestions/public`);
    const text = await response.text();
    assert.equal(response.status, 200, 'ключ не потрібен');
    assert.doesNotMatch(text, /Таємн|Тарас|taiemna/);
    return Object.fromEntries(JSON.parse(text).suggestions.map(({ ref, createdAt, ...rest }) => [ref, rest]));
  };
  const [first, second] = [(await send(edit)).ref, (await send(project)).ref];
  assert.match((await send({ ...edit, website: 'https://spam.example' })).ref, /^[0-9A-F]{8}$/, 'бот не бачить різниці');
  assert.deepEqual(await seen(), { [first]: { status: 'new', projectId: edit.projectId, fields: ['name'] }, [second]: { status: 'new', platform: 'telegram', fields: [] } });

  const queue = file('suggestions.json');
  await pullSuggestions(queue, site, { fetcher: site2(at) });
  assert.deepEqual(Object.values(await seen()).map(item => item.status), ['taken', 'taken']);
  const { results } = await env.SUGGESTIONS.prepare('SELECT * FROM suggestion_states').all();
  assert.doesNotMatch(JSON.stringify(results), /Таємн|Тарас|taiemna/, 'після панелі слів відвідувача на сервері немає');

  const list = await readSuggestions(queue);
  const [mine] = list.filter(item => suggestionRef(item.id) === first);
  await writeSuggestions(queue, decided(list, mine.id, 'rejected'));
  await assert.rejects(tellDecisions(queue, { ...site, token: 'wrong' }, { fetcher: site2(at) }), /Немає доступу/);
  assert.equal(await tellDecisions(queue, site, { fetcher: site2(at) }), 1, 'невдале рішення надсилається знову');
  assert.equal(await tellDecisions(queue, site, { fetcher: site2(at) }), 0, 'і лише раз');
  assert.equal((await seen())[first].status, 'rejected');
  await writeSuggestions(queue, decided(await readSuggestions(queue), mine.id, 'new'));
  await tellDecisions(queue, site, { fetcher: site2(at) });
  assert.equal((await seen())[first].status, 'taken', 'повернута в чергу');
  await writeSuggestions(queue, decided(await readSuggestions(queue), mine.id, 'accepted'));
  await tellDecisions(queue, site, { fetcher: site2(at) });
  assert.deepEqual(Object.keys(await seen(later(decidedDays - 1))).length, 2);
  assert.deepEqual(Object.keys(await seen(later(decidedDays + 1))), [second], 'рішення видно 30 днів');
  assert.deepEqual(await seen(later(waitingDays + 1)), {});

  const post = (body, token = 'secret') => site2(at)(`${site.url}/api/suggestions/decided`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  assert.equal((await post({ decisions: [] }, 'x')).status, 401);
  for (const decision of [{ id: "' OR 1=1", status: 'accepted' }, { id: mine.id, status: 'new' }]) assert.equal((await post({ decisions: [decision] })).status, 400);
}));

test('рядок пропозиції: назва лише опублікованого проєкту, поля словами', () => {
  const names = { projects: { 'ch-00000001': ['Котики', 'kotyky'] }, fields: { name: 'Назва', level: 'Рівень' }, platforms: { telegram: 'Telegram' } };
  const row = item => suggestionRow({ ref: 'AAAAAAAA', createdAt: '', status: 'taken', fields: [], ...item }, names);
  assert.deepEqual(row({ projectId: 'ch-00000001', fields: ['name', 'level', 'constructor'] }), { kind: 'edit', subject: 'Котики', href: '/projects/kotyky/', what: 'Назва, Рівень', label: 'На перевірці', tone: 'waiting' });
  assert.deepEqual([row({ projectId: 'ch-00000001' }).kind, row({}).kind], ['comment', 'added']);
  assert.deepEqual([row({ projectId: 'ch-0000000f' }).subject, row({ projectId: 'ch-0000000f' }).what], ['Проєкт каталогу', 'Без змін у полях']);
  assert.deepEqual([row({ platform: 'telegram' }).subject, row({ platform: 'telegram' }).what, row({ platform: 'telegram', status: 'accepted' }).label], ['Проєкт, якого ще немає в каталозі', 'Telegram', 'Прийнято']);
  assert.equal(row({ projectId: 'ch-00000001', status: 'accepted' }).label, 'Опрацьовано');
});

test('правки каталогу: лише опубліковані, найновіші вгорі, без першого наповнення; номер пропозиції', () => {
  const channel = (id, name) => ({ id, name, slug: name, links: [], sourceDescriptions: [], submittedAt: '2026-11-01T10:00:00+02:00' });
  const [a, b, hidden] = [channel('ch-0000000a', 'a'), channel('ch-0000000b', 'b'), channel('ch-0000000c', 'c')];
  const change = (record, appliedAt, rest = {}) => historyEntries({ channels: [record] }, { channels: [{ ...record, level: 'nude' }] }, { origin: 'editor', appliedAt, ...rest });
  const entries = [
    ...historyEntries({ channels: [] }, { channels: [a, b] }, { origin: 'import', appliedAt: '2026-12-01T10:00:00+02:00' }),
    ...change(a, '2026-12-02T10:00:00+02:00'), ...change(hidden, '2026-12-04T10:00:00+02:00'),
    ...change(b, '2026-12-03T10:00:00+02:00', { origin: 'community', author: 'Оля', ref: '1A2B3C4D' }),
  ];
  assert.deepEqual(catalogHistory(entries, [a, b]).map(row => [row.project.name, row.origin, row.ref]), [['b', 'Пропозиція відвідувача', '1A2B3C4D'], ['a', 'Редактор', undefined]]);
});

test('вид запису: додано, виокремлено, лише обкладинка, зміна активності, решта — правка', () => {
  const channel = { id: 'ch-0000000a', name: 'a', slug: 'a', links: [], sourceDescriptions: [], cover: '/covers/a.png', submittedAt: '2026-11-01T10:00:00+02:00' };
  const at = '2026-12-02T10:00:00+02:00';
  const kind = (before, after = {}) => catalogHistory(historyEntries({ channels: [{ ...channel, ...before }] }, { channels: [{ ...channel, ...after }] }, { origin: 'editor', appliedAt: at }), [channel])[0].kind;
  assert.equal(kind({ cover: null }), 'cover');
  assert.equal(kind({ cover: null }, { coverNsfw: true }), 'cover');
  assert.equal(kind({ cover: null }, { level: 'nude' }), 'edit');
  assert.equal(kind({}, { inactive: { since: '2026-01-01' }, level: 'nude' }), 'inactive');
  assert.equal(kind({ inactive: { since: '2026-01-01' } }), 'active');
  const source = { ...channel, id: 'ch-0000000b', name: 'b', slug: 'b' };
  const added = related => catalogHistory(historyEntries({ channels: [] }, { channels: [channel] }, { origin: 'editor', appliedAt: at, related }), [channel, source]).map(row => row.kind);
  assert.deepEqual(added(), ['added']);
  assert.deepEqual(added({ [channel.id]: { splitFrom: source.id } }), ['split']);
});

test('планові роботи: минулі зникають, час — за Києвом; перевірка файла', () => {
  const work = (from, to) => ({ id: from, from, ...(to ? { to } : {}), text: 'Роботи' });
  const planned = [work('2026-12-29T10:00:00+02:00'), work('2026-12-28T10:00:00+02:00', '2026-12-28T12:00:00+02:00')];
  assert.deepEqual(upcoming(planned, Date.parse('2026-12-28T11:00:00+02:00')).map(item => item.from), [planned[1].from, planned[0].from]);
  assert.deepEqual(upcoming(planned, Date.parse('2026-12-28T13:00:00+02:00')), [planned[0]]);
  assert.deepEqual(upcoming(planned, Date.parse('2026-12-30T11:00:00+02:00')), [], 'без кінця — доба');
  assert.equal(plannedWhen(planned[1]), '28 грудня 2026, 10:00–12:00');
  assert.equal(plannedWhen(work('2026-12-28T22:00:00+02:00', '2026-12-29T02:00:00+02:00')), '28 грудня 2026, 22:00 — 29 грудня 2026, 02:00');
  assert.deepEqual(maintenanceProblems({ planned, runs: { telegram: { at: '2026-12-22', checked: 3 } } }), []);
  assert.equal(maintenanceProblems({ planned: [{ ...planned[1], to: planned[1].from, text: ' ' }], runs: { ftp: {}, links: { at: 'вчора', checked: 0 } } }).length, 4);
});

test('панель: запланувати й прибрати роботи; перевірки записують себе самі', async () => inFolder(async (file, dir) => {
  for (const [name, value] of [['channels.json', []], ['authors.json', []], ['tags.json', []]]) await writeFile(file(name), JSON.stringify(value));
  const server = createPanelServer({ dataFile: file('channels.json'), tagsFile: file('tags.json'), coversDir: dir, archiveDir: file('archive') });
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}/maintenance`;
  try {
    const token = /name="token" value="([0-9a-f]+)"/.exec(await (await fetch(base)).text())[1];
    const post = fields => fetch(base, { method: 'POST', redirect: 'manual', body: new URLSearchParams({ token, ...fields }) });
    const add = { action: 'add', from: '2099-07-01T10:00', to: '2099-07-01T12:00', text: 'Оновлення <b>сайту</b>' };
    assert.equal((await post({ ...add, token: 'x' })).status, 403);
    for (const wrong of [{ from: '' }, { to: '2099-07-01T09:00' }, { text: ' ' }, { from: '2020-01-01T10:00', to: '' }]) {
      const answer = await post({ ...add, ...wrong });
      assert.equal(answer.status, 422);
      if (wrong.to) assert.match(await answer.text(), /value="2099-07-01T10:00"/, 'введене лишається');
    }
    assert.equal((await post(add)).status, 303);
    const { planned: [work] } = await readMaintenance(file('maintenance.json'));
    assert.equal(Date.parse(work.from), Date.parse('2099-07-01T10:00:00+03:00'), 'літній час Києва');
    await recordRun('links', 12, { file: file('maintenance.json'), now: '2026-12-23T12:00:00+02:00' });
    const page = await (await fetch(base)).text();
    assert.match(page, /&lt;b&gt;сайту/);
    assert.match(page, /23 грудня 2026, 12:00 · сторінок: 12/);
    assert.equal((await post({ action: 'remove', id: work.id })).status, 303);
    assert.deepEqual(JSON.parse(await readFile(file('maintenance.json'), 'utf8')), { planned: [], runs: { links: { at: '2026-12-23T12:00:00+02:00', checked: 12 } } });
  } finally {
    await new Promise(resolve => { server.close(resolve); });
  }
}));
