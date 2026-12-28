import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coverStem, imageTypeOf, maxCoverBytes, saveCover } from '../scripts/lib/covers.mjs';
import { lookupChannel } from '../scripts/lib/project-lookup.mjs';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';

const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const avatar = 'https://cdn4.telesco.pe/file/Ab-c_1.jpg';
// A t.me page as Telegram writes it (December 2026), with made-up content.
const tgPage = ({ photo = true, extra = '1 234 subscribers', description = 'Тут живуть котики.<br/>Пишіть: @kotyky_bot' } = {}) => `<!DOCTYPE html>
<html><head><meta property="og:image" content="${avatar}"></head><body><div class="tgme_page">
${photo ? `<div class="tgme_page_photo"><a href="tg://resolve?domain=kotyky"><img class="tgme_page_photo_image" src="${avatar}"></a></div>` : ''}
<div class="tgme_page_title" dir="auto"><span dir="auto">Котики | 18+</span></div>
<div class="tgme_page_extra">${extra}</div>
<div class="tgme_page_description" dir="auto">${description}</div>
</div></body></html>`;
const reply = (bytes, status = 200, headers = {}) => ({
  ok: status < 400, status, headers: new Headers(headers), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
});

const channel = {
  id: 'ch-00000001', slug: 'inshyi', name: 'Інший', authorIds: [], links: [{ platform: 'telegram', url: 'https://t.me/s/Kotyky' }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [],
  explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, description: null, sourceDescriptions: [],
  cover: null, coverNsfw: false, verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00',
};

test('обкладинки: вид зображення за першими байтами, частина імені файла з назви', () => {
  assert.equal(imageTypeOf(jpg), 'jpg');
  assert.equal(imageTypeOf(png), 'png');
  assert.equal(imageTypeOf(Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')), 'webp');
  assert.equal(imageTypeOf(Buffer.from('GIF89a', 'latin1')), 'gif');
  assert.equal(imageTypeOf(Buffer.from('<html>', 'latin1')), null);
  assert.equal(coverStem('Kotyky_18'), 'kotyky-18');
  assert.equal(coverStem('Котики'), 'cover');
});

test('обкладинки: зображення зберігається один раз під ім’ям з хешем; не зображення й завеликі — ні', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-covers-'));
  try {
    let calls = 0;
    const fetcher = async () => { calls++; return reply(jpg); };
    const path = await saveCover(avatar, { name: 'Kotyky', dir, fetcher });
    assert.match(path, /^\/covers\/kotyky-[0-9a-f]{10}\.jpg$/);
    assert.deepEqual(await readFile(join(dir, path.slice('/covers/'.length))), jpg);
    const { mtimeMs } = await stat(join(dir, path.slice('/covers/'.length)));
    assert.equal(await saveCover(avatar, { name: 'Kotyky', dir, fetcher }), path, 'та сама картинка — той самий файл');
    assert.equal((await stat(join(dir, path.slice('/covers/'.length)))).mtimeMs, mtimeMs, 'наявний файл не переписується');
    assert.equal(calls, 2);

    await assert.rejects(saveCover('http://cdn4.telesco.pe/x.jpg', { name: 'x', dir, fetcher }), /https/);
    await assert.rejects(saveCover(avatar, { name: 'x', dir, fetcher: async () => reply(Buffer.from('<html>')) }), /не зображення/);
    await assert.rejects(saveCover(avatar, { name: 'x', dir, fetcher: async () => reply(jpg, 404) }), /HTTP 404/);
    await assert.rejects(saveCover(avatar, { name: 'x', dir, fetcher: async () => reply(jpg, 200, { 'content-length': String(maxCoverBytes + 1) }) }), /завелике/);
    await assert.rejects(saveCover(avatar, { name: 'x', dir, fetcher: async () => { throw new Error('ECONNRESET'); } }), /ECONNRESET/);
    assert.deepEqual((await readdir(dir)).length, 1, 'нічого зайвого не записано');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Telegram → чернетка проєкту: назва, посилання з підписниками, опис, локальна обкладинка; дані проходять перевірку', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-lookup-'));
  try {
    const pages = [];
    const post = '<div class="tgme_widget_message_wrap"><div class="tgme_widget_message text"><a class="tgme_widget_message_date" href="#"><time datetime="2026-12-19T23:30:00+00:00">23:30</time></a></div></div>';
    const fetchPage = async page => { pages.push(page); return page.includes('/s/') ? post : tgPage(); };
    const { draft, notes, noPicture } = await lookupChannel('https://t.me/s/nyavky/15', {
      channels: [channel], fetchPage, fetcher: async () => reply(jpg), coversDir: dir, today: '2026-12-21',
    });
    assert.deepEqual(pages, ['https://t.me/nyavky', 'https://t.me/s/nyavky']);
    assert.equal(draft.id, '', 'ще не записаний');
    assert.equal(draft.name, 'Котики | 18+');
    assert.deepEqual(draft.links, [{ platform: 'telegram', url: 'https://t.me/nyavky', subscribers: { count: 1234, checkedAt: '2026-12-21' }, lastPost: { date: '2026-12-20', checkedAt: '2026-12-21' } }]);
    assert.deepEqual(draft.sourceDescriptions, [{ url: 'https://t.me/nyavky', language: 'uk', observedOn: '2026-12-21', text: 'Тут живуть котики.\nПишіть: @kotyky_bot' }]);
    assert.match(draft.cover, /^\/covers\/nyavky-[0-9a-f]{10}\.jpg$/);
    assert.deepEqual([notes, noPicture], [[], null]);

    // What the form will save: the draft as a record passes the same checks as the build.
    const saved = { ...draft, id: 'ch-00000002', slug: 'kotyky', submittedAt: channel.submittedAt, updatedAt: channel.updatedAt };
    assert.deepEqual(validateChannels([channel, saved]), []);
    assert.ok(validateChannels([{ ...saved, cover: '/covers/../x.jpg' }]).some(line => line.includes('cover:')));
    assert.ok(validateChannels([{ ...saved, cover: '/covers/x.svg' }]).some(line => line.includes('cover:')));

    const bare = await lookupChannel('https://t.me/nyavky', {
      channels: [], fetchPage: async () => tgPage({ photo: false, extra: '@nyavky', description: '' }), fetcher: async () => reply(jpg), coversDir: dir, today: '2026-12-21',
    });
    assert.equal(bare.draft.cover, null);
    assert.deepEqual(bare.draft.links, [{ platform: 'telegram', url: 'https://t.me/nyavky' }]);
    assert.equal(bare.notes.length, 3, 'без аватара, кількості й опису');

    const failed = await lookupChannel('https://t.me/nyavky', {
      channels: [], fetchPage: async () => tgPage(), fetcher: async () => reply(jpg, 403), coversDir: dir, today: '2026-12-21',
    });
    assert.equal(failed.draft.cover, null, 'аватар не завантажився — решта однаково заповнена');
    assert.match(failed.notes[0], /Аватар не збережено: .*HTTP 403/);
    assert.equal(failed.noPicture, failed.notes[0]);
    assert.match(bare.noPicture, /Аватара на сторінці t\.me немає/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Telegram → чернетка: той самий канал в іншому записі, не Telegram і порожня сторінка відмовляють', async () => {
  const options = { channels: [channel], fetchPage: async () => tgPage(), fetcher: async () => reply(jpg), coversDir: tmpdir(), today: '2026-12-21' };
  await assert.rejects(lookupChannel('https://t.me/kotyky', options), error => error.status === 409 && error.twin === channel);
  const author = { id: 'au-1', name: 'Авторка', links: [{ platform: 'telegram', url: 'https://telegram.me/Nyavky' }] };
  await assert.rejects(lookupChannel('https://t.me/nyavky', { ...options, authors: [author] }), /автора «Авторка»/);
  // A post of a channel of the catalog begins a project of its own.
  const offered = await lookupChannel('https://t.me/s/kotyky/15', options);
  assert.deepEqual([offered.draft.links, offered.draft.name, offered.source], [[{ platform: 'telegram', url: 'https://t.me/kotyky/15' }], '', null]);
  assert.match(offered.notes[0], /допис проєкту «Інший»/);
  const withPost = { ...channel, name: 'Анкета', links: offered.draft.links };
  await assert.rejects(lookupChannel('https://t.me/kotyky/15', { ...options, channels: [channel, withPost] }), error => error.status === 409 && error.twin === withPost);
  await assert.rejects(lookupChannel('https://x.com/kotyky', options), /не адреса каналу/);
  await assert.rejects(lookupChannel('https://t.me/nikhto', { ...options, fetchPage: async () => '<div class="tgme_page"></div>' }), error => error.status === 404);
  await assert.rejects(lookupChannel('https://t.me/nikhto', { ...options, fetchPage: async () => { throw new Error('HTTP 500'); } }), error => error.status === 502);
});

const ytAnswer = (snippet = {}) => ({ items: [{ id: 'UC_x5XG1OV2P6uZZ5FSM9Ttw', statistics: { subscriberCount: '1230' },
  snippet: { title: 'Нявки', customUrl: '@nyavky', description: 'Анімації про нявок.', thumbnails: { default: { url: 'https://yt3.ggpht.com/s.jpg' }, high: { url: avatar } }, ...snippet } }] });

test('YouTube → чернетка проєкту: назва, підписники, опис, аватар; той самий канал за іншою адресою впізнається', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-lookup-'));
  try {
    const options = { channels: [channel], fetchPage: async () => { throw new Error('не Telegram'); }, fetchJson: async () => ytAnswer(), fetcher: async () => reply(jpg), coversDir: dir, today: '2026-12-21' };
    const { draft, notes, source } = await lookupChannel('https://youtube.com/@nyavky/videos', options);
    assert.deepEqual([source, draft.name, notes], ['YouTube', 'Нявки', []]);
    assert.deepEqual(draft.links, [{ platform: 'youtube', url: 'https://www.youtube.com/@nyavky', subscribers: { count: 1230, checkedAt: '2026-12-21' } }]);
    assert.deepEqual(draft.sourceDescriptions, [{ url: 'https://www.youtube.com/@nyavky', language: 'uk', observedOn: '2026-12-21', text: 'Анімації про нявок.' }]);
    assert.match(draft.cover, /^\/covers\/nyavky-[0-9a-f]{10}\.jpg$/);
    const twin = { ...channel, name: 'За id', links: [{ platform: 'youtube', url: 'https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw' }] };
    await assert.rejects(lookupChannel('https://www.youtube.com/@nyavky', { ...options, channels: [twin] }), error => error.status === 409 && error.twin === twin);
    await assert.rejects(lookupChannel('https://www.youtube.com/@nyavky', { ...options, fetchJson: async () => ({}) }), error => error.status === 404);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('панель: «Заповнити з Telegram» показує заповнену форму нового проєкту й саму обкладинку, нічого не записуючи', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-panel-lookup-'));
  const dataFile = join(dir, 'channels.json');
  const tagsFile = join(dir, 'tags.json');
  const coversDir = join(dir, 'covers');
  const data = `${JSON.stringify([channel], null, 2)}\n`;
  await writeFile(dataFile, data);
  await writeFile(tagsFile, JSON.stringify([{ label: 'Тематика', tags: ['Фурі'] }]));
  let avatar = () => reply(jpg);
  const server = createPanelServer({ dataFile, tagsFile, coversDir, fetchPage: async () => tgPage(), fetcher: async () => avatar() });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(`${base}/new`)).text();
    assert.match(page, /action="\/lookup"/);
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const lookup = url => fetch(`${base}/lookup`, {
      method: 'POST', body: new URLSearchParams({ token, url }), headers: { 'content-type': 'application/x-www-form-urlencoded', origin: base },
    });
    assert.equal((await fetch(`${base}/lookup`, { method: 'POST', body: new URLSearchParams({ url: 'https://t.me/nyavky' }), headers: { 'content-type': 'application/x-www-form-urlencoded' } })).status, 403, 'без токена');

    const filled = await lookup('https://t.me/nyavky');
    assert.equal(filled.status, 200);
    const html = await filled.text();
    assert.match(html, /Заповнено з Telegram/);
    assert.match(html, /<form method="post" action="\/new"/);
    assert.match(html, /name="name" value="Котики \| 18\+"/);
    assert.match(html, /name="link\.0\.url" value="https:\/\/t\.me\/nyavky"/);
    assert.match(html, /name="link\.0\.count" value="1234"/);
    assert.match(html, /name="source\.0\.text"[^>]*>Тут живуть котики\./);
    const cover = /name="cover" value="(\/covers\/[^"]+)"/.exec(html)[1];
    assert.ok(html.includes(`<img src="${cover}"`));
    assert.equal(await readFile(dataFile, 'utf8'), data, 'файл даних не змінено');

    const image = await fetch(`${base}${cover}`);
    assert.equal(image.status, 200);
    assert.equal(image.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), jpg);
    for (const path of ['/covers/..%2Fchannels.json', '/covers/nemaye-0000000000.jpg', '/covers/x.json'])
      assert.equal((await fetch(`${base}${path}`)).status, 404, path);

    assert.doesNotMatch(html, /data-missing/);
    // The browser's notice (scripts/editor-panel-ui.js) takes its reason from here.
    avatar = () => new Response('', { status: 403 });
    assert.match(await (await lookup('https://t.me/nyavky')).text(), /data-picture="cover" data-missing="Аватар не збережено: [^"]*403/);

    const twin = await lookup('https://t.me/kotyky');
    assert.equal(twin.status, 409);
    const twinHtml = await twin.text();
    assert.match(twinHtml, /уже є в проєкті «Інший»/);
    assert.match(twinHtml, /name="url" value="https:\/\/t\.me\/kotyky"/, 'введена адреса лишається');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
