import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { draftStore, restorePlan, unchanged } from '../scripts/editor-drafts.js';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { recordVersion } from '../scripts/lib/channel-editor.mjs';

const base = { name: 'Котики', comment: '', 'tags=Неко': '', 'link.0.url': 'https://t.me/kotyky', 'link.0.count': '10', 'link.0.label': 'Telegram', 'link.1.url': '', 'link.1.label': '' };

test('чернетка: порожній доданий рядок — не зміна', () => {
  assert.ok(unchanged(base, { ...base, 'link.2.url': '', 'link.2.label': '' }));
  assert.ok(!unchanged(base, { ...base, 'tags=Неко': '1' }));
});

test('чернетка зміненого запису: переносяться лише власні правки, спірні — названо', () => {
  const now = { ...base, name: 'Котики й коти', comment: 'Мій', 'tags=Неко': '1', 'link.0.label': 'Канал' };
  // sync:telegram has changed the count, someone else the comment.
  const current = { ...base, comment: 'Чужий', 'link.0.count': '25' };
  assert.deepEqual(restorePlan({ base, now }, current), {
    set: { name: 'Котики й коти', 'tags=Неко': '1', 'link.0.label': 'Канал' }, conflicts: [{ key: 'comment', value: 'Мій' }],
  });
});

test('чернетка зміненого запису: нове посилання — у вільний рядок, правка зниклого — спірна', () => {
  const now = { ...base, 'link.0.label': 'Канал', 'link.1.url': 'https://x.com/kotyky', 'link.1.label': 'Twitter' };
  const current = { ...base, 'link.0.url': 'https://t.me/novi', 'link.1.url': 'https://kotyky.example/', 'link.1.label': 'Сайт', 'link.2.url': '' };
  const { set, conflicts } = restorePlan({ base, now }, current);
  assert.deepEqual(set, { 'link.3.url': 'https://x.com/kotyky', 'link.3.label': 'Twitter' });
  assert.deepEqual(conflicts, [{ key: 'link.0.label', value: 'Канал' }]);
});

test('чернетка нового запису відновлюється цілою', () => {
  const { set, conflicts } = restorePlan({ base: { name: 'Із Telegram' }, now: { name: 'Із Telegram', 'categories=Арт': '1' } }, { name: '', comment: 'щось' }, { whole: true });
  assert.deepEqual([set, conflicts], [{ name: 'Із Telegram', comment: '', 'categories=Арт': '1' }, []]);
});

test('сховище чернеток: свіжіші першими, чуже й зіпсоване пропущено, вимкнене сховище — не помилка', () => {
  const items = new Map([['інше', '1'], ['khuk-panel:draft:zlam', '{']]);
  const storage = { get length() { return items.size; }, key: i => [...items.keys()][i], getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v), removeItem: k => items.delete(k) };
  const store = draftStore(() => storage);
  for (const [id, savedAt] of [['a', '2026-12-22T10:00:00Z'], ['b', '2026-12-22T11:00:00Z']]) assert.ok(store.put({ id, key: 'channel:1', savedAt, base: {}, now: {} }));
  assert.deepEqual(store.list(() => true).map(draft => draft.id), ['b', 'a']);
  store.put({ id: 'old', key: 'channel:2', savedAt: '2026-12-22T09:00:00Z', base: { origin: '' }, now: { origin: 'own' } });
  assert.deepEqual([store.get('old').base, store.get('old').now], [{}, { 'origin=own': '1' }], 'походження зі старої форми');
  store.remove('b');
  assert.equal(store.get('b'), null);
  const off = draftStore(() => { throw new Error('SecurityError'); });
  assert.deepEqual([off.put({ id: 'a' }), off.get('a'), off.list(() => true)], [false, null, []]);
});

test('панель: номер чернетки повертається після збереження і лишається у формі при помилці', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'drafts-'));
  const channel = {
    id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/kotyky' }], categories: ['Арт'], kinds: [], origin: null,
    sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, description: null,
    sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
  };
  const [dataFile, tagsFile] = [join(dir, 'channels.json'), join(dir, 'tags.json')];
  await writeFile(dataFile, JSON.stringify([channel]));
  await writeFile(tagsFile, '[]');
  await writeFile(join(dir, 'authors.json'), '[]');
  const server = createPanelServer({ dataFile, tagsFile });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.close(); await rm(dir, { recursive: true }); });
  const at = `http://127.0.0.1:${server.address().port}`;
  const html = await (await fetch(`${at}/channel?id=${channel.id}`)).text();
  assert.match(html, /data-draft="channel:ch-00000001"/);
  assert.match(html, /name="draft" value=""/);
  assert.match(await (await fetch(`${at}/drafts.js`)).text(), /export function keepDraft/);
  const save = changes => fetch(`${at}/channel`, { method: 'POST', redirect: 'manual', body: new URLSearchParams({
    token: /name="token" value="(\w+)"/.exec(html)[1], id: channel.id, version: recordVersion(channel), slug: 'kotyky', categories: 'Арт', 'link.0.url': 'https://t.me/kotyky', verified: '1', draft: 'abc-1', ...changes }) });
  const failed = await save({ name: '' });
  assert.equal(failed.status, 422);
  assert.match(await failed.text(), /name="draft" value="abc-1"/);
  assert.equal(new URL((await save({ name: 'Коти', draft: '"><b>' })).headers.get('location'), at).searchParams.has('saved'), false);
  const stale = await save({ name: 'Ще коти' });
  assert.deepEqual([stale.status, /name="draft" value="abc-1"/.test(await stale.text())], [409, true]);
});
