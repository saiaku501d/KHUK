import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { recordVersion } from '../scripts/lib/channel-editor.mjs';
import { appendHistory, historyEntries, historyProblems, readHistory } from '../scripts/lib/edit-history.mjs';
import { createPanelServer } from '../scripts/editor-panel.mjs';

const at = '2026-11-01T10:00:00+02:00';
const tagGroups = [{ id: 'theme', label: 'Тематика', tags: ['Фурі'] }];
const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [],
  links: [{ platform: 'telegram', url: 'https://t.me/kotyky' }, { platform: 'patreon', url: 'https://www.patreon.com/kotyky' }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null,
  level: null, depicted: [], interactions: [], tags: [], comment: null, description: null, sourceDescriptions: [], cover: null,
  coverNsfw: false, verified: true, submittedAt: at, updatedAt: at,
};
const other = { ...channel, id: 'ch-00000002', slug: 'inshyi', name: 'Інший', links: [{ platform: 'telegram', url: 'https://t.me/inshyi' }] };

const folder = async run => {
  const dir = await mkdtemp(join(tmpdir(), 'history-'));
  try { return await run(dir); } finally { await rm(dir, { recursive: true, force: true }); }
};

test('історія: різниця між станами — поля «було / стало» без службових дат; додане й видалене', () => {
  const options = { origin: 'editor', appliedAt: '2026-12-22T15:00:00+02:00' };
  const next = { ...channel, name: 'Коти', inactive: { since: '2026-12-01' }, updatedAt: options.appliedAt };
  const [edit, ...rest] = historyEntries({ channels: [channel, other] }, { channels: [next, other] }, options);
  assert.equal(rest.length, 0);
  assert.deepEqual([edit.subject, edit.name, edit.action, edit.origin, edit.appliedAt],
    [{ kind: 'project', id: channel.id }, 'Коти', 'updated', 'editor', options.appliedAt]);
  assert.deepEqual(edit.changes, [{ field: 'name', before: 'Котики', after: 'Коти' }, { field: 'inactive', after: { since: '2026-12-01' } }]);
  assert.deepEqual(historyEntries({ channels: [channel] }, { channels: [{ ...channel, updatedAt: options.appliedAt }] }, options), [], 'лише дата — не правка');

  const swap = historyEntries({ channels: [channel] }, { channels: [other] }, { ...options, related: { [channel.id]: { movedTo: other.id } } });
  assert.deepEqual(swap.map(entry => [entry.action, entry.subject.id]), [['created', other.id], ['deleted', channel.id]]);
  assert.deepEqual([swap[1].record, swap[1].relation], [channel, { movedTo: other.id }], 'видалене можна повернути');
});

test('історія: файл — рядок на правку, читається за часом; зламаний рядок названо', () => folder(async dir => {
  const file = join(dir, 'edit-history.jsonl');
  assert.deepEqual(await readHistory(file), [], 'файла ще немає');
  const entry = appliedAt => historyEntries({ channels: [] }, { channels: [channel] }, { origin: 'editor', appliedAt });
  await appendHistory(entry('2026-12-22T15:00:00+02:00'), file);
  // Another time zone and an earlier moment, as after a merge; the last line break lost.
  await writeFile(file, `${await readFile(file, 'utf8')}${JSON.stringify(entry('2026-12-22T12:30:00Z')[0])}`);
  await appendHistory(entry('2026-12-22T14:00:00+02:00'), file);
  assert.equal((await readFile(file, 'utf8')).trim().split('\n').length, 3);
  assert.deepEqual((await readHistory(file)).map(item => item.appliedAt),
    ['2026-12-22T14:00:00+02:00', '2026-12-22T12:30:00Z', '2026-12-22T15:00:00+02:00']);
  assert.deepEqual(await historyProblems(file), []);
  await writeFile(file, `<<<<<<< HEAD\n${JSON.stringify({ ...entry(at)[0], origin: 'x', action: 'updated' })}\n`);
  assert.match((await historyProblems(file)).join('\n'), /рядок 1: не JSON[^]*рядок 2: origin[^]*рядок 2: changes/);
  await assert.rejects(readHistory(file), /не читається/);
}));

test('панель: кожне збереження дописує історію; зі зламаною історією нічого не зберігається', () => folder(async dir => {
  const [dataFile, tagsFile, historyFile] = ['channels.json', 'tags.json', 'edit-history.jsonl'].map(name => join(dir, name));
  await writeFile(dataFile, JSON.stringify([channel, other]));
  await writeFile(tagsFile, JSON.stringify(tagGroups));
  const server = createPanelServer({ dataFile, tagsFile });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const stored = async id => JSON.parse(await readFile(dataFile, 'utf8')).find(item => item.id === id);
  try {
    const token = /name="token" value="([0-9a-f]+)"/.exec(await (await fetch(`${base}/channel?id=${channel.id}`)).text())[1];
    const post = (path, fields) => fetch(`${base}${path}`, { method: 'POST', redirect: 'manual', headers: { origin: base }, body: new URLSearchParams([['token', token], ...fields]) });

    // A split: the old project changed, the new one made from it.
    assert.equal((await post('/split', [['id', channel.id], ['version', recordVersion(channel)], ['name', 'Патреон котиків'], ['move', 'https://www.patreon.com/kotyky']])).status, 303);
    let history = await readHistory(historyFile);
    assert.deepEqual(history.map(entry => [entry.action, entry.name]), [['updated', 'Котики'], ['created', 'Патреон котиків']]);
    assert.deepEqual(history[0].changes.map(change => change.field), ['links']);
    assert.deepEqual(history[1].relation, { splitFrom: channel.id });
    assert.equal(history[0].appliedAt, (await stored(channel.id)).updatedAt, 'час правки — той самий, що в записі');

    // Deleting it with its links given back.
    const made = await stored(history[1].subject.id);
    assert.equal((await post('/delete', [['id', made.id], ['version', recordVersion(made)], ['confirm', '1'], ['moveTo', channel.id]])).status, 303);
    history = await readHistory(historyFile);
    assert.equal(history.length, 4);
    const gone = history.find(entry => entry.action === 'deleted');
    assert.deepEqual([gone.record, gone.relation], [made, { movedTo: channel.id }]);

    // An author: made and deleted.
    assert.equal((await post('/authors/new', [['name', 'Автор'], ['type', 'person']])).status, 303);
    const [author] = JSON.parse(await readFile(join(dir, 'authors.json'), 'utf8'));
    assert.equal((await post('/author/delete', [['id', author.id], ['version', recordVersion(author)]])).status, 303);
    history = await readHistory(historyFile);
    assert.deepEqual(history.slice(4).map(entry => [entry.subject.kind, entry.action]), [['author', 'created'], ['author', 'deleted']]);
    assert.deepEqual(await historyProblems(historyFile), []);

    await writeFile(historyFile, '<<<<<<< HEAD\n');
    const before = await readFile(dataFile, 'utf8');
    const current = await stored(channel.id);
    const refused = await post('/split', [['id', channel.id], ['version', recordVersion(current)], ['name', 'Ще'], ['move', 'https://www.patreon.com/kotyky']]);
    assert.equal(refused.status, 422);
    assert.match(await refused.text(), /Історія правок не читається/);
    assert.equal(await readFile(dataFile, 'utf8'), before);
  } finally {
    server.close();
  }
}));
