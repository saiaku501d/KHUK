import test from 'node:test';
import assert from 'node:assert/strict';
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { createCandidate, reviewCandidate, updateCandidate } from '../scripts/lib/candidates.mjs';
import { recordVersion } from '../scripts/lib/channel-editor.mjs';

const channel = {
  id: 'ch-00000001', slug: 'kotyky', name: 'Котики', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/kotyky' }], categories: ['Арт'], kinds: [],
  origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [], explicitness: null, level: null, depicted: [], interactions: [], tags: [],
  comment: null, description: null, sourceDescriptions: [], cover: null, coverNsfw: false, verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};
const tgPage = title => `<div class="tgme_page"><div class="tgme_page_title" dir="auto"><span dir="auto">${title}</span></div><div class="tgme_page_extra">12 subscribers</div></div>`;
const now = '2026-12-22T15:00:00+02:00';
const form = fields => new URLSearchParams(fields);

test('кандидат: назва з Telegram, адреси в простому вигляді, той самий канал двічі не додається', async () => {
  const options = { channels: [channel], fetchPage: async () => tgPage('Нявки'), now };
  const { candidates, candidate } = await createCandidate([], form({ urls: 't.me/s/nyavky/15\nhttps://x.com/nyavky https://t.me/Nyavky', note: 'Рідко' }), options);
  assert.match(candidate.id, /^ca-[0-9a-f]{8}$/);
  assert.deepEqual({ ...candidate, id: '' }, {
    id: '', name: 'Нявки', links: [{ platform: 'telegram', url: 'https://t.me/nyavky' }, { platform: 'twitter', url: 'https://x.com/nyavky' }],
    note: 'Рідко', addedAt: now, reviewedAt: '2026-12-22',
  });
  await assert.rejects(createCandidate(candidates, form({ urls: 'https://t.me/nyavky/3' }), options), error => error.status === 409 && error.candidate === candidate);
  await assert.rejects(createCandidate([], form({ urls: 'https://t.me/kotyky' }), options), error => error.status === 409 && error.twin === channel);
  await assert.rejects(createCandidate([], form({ urls: 'нявки' }), options), /не є адресою/);
  await assert.rejects(createCandidate([], form({ urls: 'javascript:alert(1)' }), options), /не є адресою/);
  await assert.rejects(createCandidate([], form({ urls: '' }), options), /хоча б одну/);
  const offline = await createCandidate([], form({ urls: 'https://t.me/nyavky' }), { ...options, fetchPage: async () => { throw new Error('HTTP 500'); } });
  assert.equal(offline.candidate.name, 'nyavky', 'Telegram не відповів — назва з адреси');

  const later = reviewCandidate(candidates, form({ id: candidate.id }), { now: '2027-03-01T10:00:00+02:00' });
  assert.equal(later.candidate.reviewedAt, '2027-03-01');
  assert.throws(() => updateCandidate(later.candidates, form({ id: candidate.id, version: recordVersion(candidate), urls: 'https://t.me/nyavky', name: 'Н' }), options), error => error.status === 409);
});

test('панель: кандидат попереджає про себе, не потрапляє в дані, а після додавання проєкту зникає', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-candidates-'));
  const [dataFile, tagsFile, candidatesFile] = ['channels.json', 'tags.json', 'candidates.json'].map(name => join(dir, name));
  const original = `${JSON.stringify([channel], null, 2)}\n`;
  await writeFile(dataFile, original);
  await writeFile(tagsFile, '[]');
  const server = createPanelServer({ dataFile, tagsFile, coversDir: dir, fetchPage: async () => tgPage('Нявки <3') });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const saved = async () => JSON.parse(await readFile(candidatesFile, 'utf8'));
  try {
    const page = await (await fetch(`${base}/new`)).text();
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    assert.match(page, /formaction="\/candidates\/keep"/);
    const post = (path, fields) => fetch(base + path, {
      method: 'POST', redirect: 'manual', body: form({ token, ...fields }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    });
    assert.equal((await post('/candidates', { token: 'x', urls: 'https://t.me/nyavky' })).status, 403);
    await assert.rejects(access(candidatesFile));

    // Put aside from the form of a new project: the comment becomes the note.
    assert.equal((await post('/candidates/keep', { name: 'Нявки', comment: 'Раз на рік <b>', 'link.0.url': 'https://t.me/nyavky' })).status, 303);
    const [candidate] = await saved();
    assert.equal(candidate.note, 'Раз на рік <b>');
    assert.equal(await readFile(dataFile, 'utf8'), original, 'дані каталогу не змінилися');
    await assert.rejects(access(join(dir, 'edit-history.jsonl')), 'і в історію, яку комітять, кандидат не потрапив');

    const list = await (await fetch(`${base}/candidates?q=рік`)).text();
    assert.match(list, /Раз на рік &lt;b&gt;/);
    assert.match(list, /Знайдено: 1 із 1/);

    // Both ways to make a project of it warn once, with the note.
    const warned = await post('/lookup', { url: 'https://t.me/s/nyavky' });
    assert.equal(warned.status, 409);
    const warning = await warned.text();
    assert.match(warning, /Це кандидат «Нявки»[\s\S]*Раз на рік &lt;b&gt;/);
    assert.match(warning, new RegExp(`name="candidate" value="${candidate.id}"`));
    const filled = await post('/lookup', { url: 'https://t.me/nyavky', candidate: candidate.id });
    assert.equal(filled.status, 200);
    assert.doesNotMatch(await filled.text(), /Раз на рік/, 'нотатка в проєкт не переходить');

    const project = { name: 'Нявки', categories: 'Арт', verified: '1', 'link.0.url': 'https://t.me/nyavky' };
    const stopped = await post('/new', project);
    assert.equal(stopped.status, 409);
    assert.match(await stopped.text(), new RegExp(`name="candidate" value="${candidate.id}"`));
    assert.equal((await saved()).length, 1);
    assert.equal((await post('/new', { ...project, candidate: candidate.id })).status, 303);
    assert.deepEqual(await saved(), []);
    assert.equal(JSON.parse(await readFile(dataFile, 'utf8')).length, 2);

    // Without Telegram: the form opens with the candidate's links.
    assert.equal((await post('/candidates', { urls: 'https://x.com/inshi', note: '' })).status, 303);
    const [other] = await saved();
    const draft = await (await fetch(`${base}/new?candidate=${other.id}`)).text();
    assert.match(draft, /value="https:\/\/x\.com\/inshi"/);
    assert.match(draft, /name="name" value="inshi"/);
    assert.equal((await post('/candidate/delete', { id: other.id, version: recordVersion(other) })).status, 422, 'без підтвердження');
    assert.equal((await post('/candidate/delete', { id: other.id, version: recordVersion(other), confirm: '1' })).status, 303);
    assert.deepEqual(await saved(), []);

    await writeFile(candidatesFile, '{');
    assert.equal((await post('/candidates', { urls: 'https://x.com/a1' })).status, 422);
    assert.equal(await readFile(candidatesFile, 'utf8'), '{', 'зламаний файл не перезаписується');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});

test('кандидати не потрапляють у git', async () => {
  assert.match(await readFile(new URL('../.gitignore', import.meta.url), 'utf8'), /^data\/candidates\.json$/m);
});
