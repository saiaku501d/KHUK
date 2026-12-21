import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { archivePage, collectAvatars, selectProjects } from '../scripts/collect-telegram-avatars.mjs';

const jpg = n => Buffer.from([0xff, 0xd8, 0xff, 0xe0, n]);
const reply = bytes => ({ ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) });
const tgPage = image => `<div class="tgme_page">${image ? `<img class="tgme_page_photo_image" src="https://cdn4.telesco.pe/file/${image}.jpg">` : ''}
<div class="tgme_page_title"><span>Канал</span></div><div class="tgme_page_extra">5 subscribers</div></div>`;
const project = (id, slug, extra) => ({
  id, slug, name: slug === 'nsfw' ? 'Відверте <b>' : slug, links: [{ platform: 'telegram', url: `https://t.me/${slug}_tg` }], cover: null, coverNsfw: false, ...extra,
});
const channels = [
  project('ch-1', 'nsfw', { coverNsfw: true }),
  project('ch-2', 'bare', { links: [{ platform: 'telegram', url: 'https://t.me/s/Bare_tg/12' }, { platform: 'telegram', url: 'https://t.me/c/123/4' }] }),
  project('ch-3', 'covered', { cover: 'https://i.postimg.cc/x.jpg' }),
  project('ch-4', 'youtube', { links: [{ platform: 'youtube', url: 'https://www.youtube.com/@y' }] }),
];

test('аватари: читаються проєкти без обкладинки (і NSFW) з Telegram; --all — усі; --only — за slug', () => {
  assert.deepEqual(selectProjects(channels).map(channel => channel.slug), ['nsfw', 'bare']);
  assert.deepEqual(selectProjects(channels, { all: true }).map(channel => channel.slug), ['nsfw', 'bare', 'covered']);
  assert.deepEqual(selectProjects(channels, { only: new Set(['covered']) }).map(channel => channel.slug), ['covered']);
});

test('аватари: архів зберігає всі версії, той самий аватар — один файл, новий — додається; дані проєктів не змінюються', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-avatars-'));
  try {
    let images = { nsfw_tg: 'a', bare_tg: null };
    const pictures = { a: jpg(1), b: jpg(2) };
    const options = {
      dir, fetchPage: async page => tgPage(images[page.slice('https://t.me/'.length).toLowerCase()]),
      fetcher: async url => reply(pictures[/file\/(\w+)\.jpg/.exec(url)[1]]),
    };
    const before = structuredClone(channels);
    const first = await collectAvatars(channels, { ...options, today: '2026-12-21' });
    assert.deepEqual(channels, before, 'записи проєктів не змінено');
    assert.equal(first.report.read, 2);
    assert.deepEqual(first.report.skipped.map(item => item.url), ['https://t.me/c/123/4']);
    const nsfw = first.archive['https://t.me/nsfw_tg'];
    assert.match(nsfw.current, /^nsfw-tg-[0-9a-f]{10}\.jpg$/);
    assert.deepEqual(nsfw.versions, [{ file: nsfw.current, firstSeen: '2026-12-21', lastSeen: '2026-12-21' }]);
    assert.equal(first.archive['https://t.me/bare_tg'].page, 'https://t.me/Bare_tg', 'ключ — сторінка малими літерами');
    assert.equal(first.archive['https://t.me/bare_tg'].note, 'На t.me немає або приховано');

    const same = await collectAvatars(channels, { ...options, archive: first.archive, today: '2026-12-28' });
    assert.equal(same.report.unchanged, 1);
    assert.deepEqual(same.archive['https://t.me/nsfw_tg'].versions, [{ file: nsfw.current, firstSeen: '2026-12-21', lastSeen: '2026-12-28' }]);

    images = { nsfw_tg: 'b', bare_tg: 'a' };
    const changed = await collectAvatars(channels, { ...options, archive: same.archive, today: '2027-01-04' });
    assert.equal(changed.report.changed.length, 1);
    assert.equal(changed.report.added.length, 1, 'у bare аватар з’явився вперше');
    const entry = changed.archive['https://t.me/nsfw_tg'];
    assert.deepEqual(entry.versions.map(version => version.file), [nsfw.current, entry.current], 'старий аватар лишається');
    assert.notEqual(entry.current, nsfw.current);
    assert.equal((await readdir(dir)).length, 3, 'a для nsfw, b для nsfw, a для bare');

    // A page that cannot be read leaves the entry as it was.
    const failed = await collectAvatars(channels, { ...options, archive: changed.archive, today: '2027-01-11', fetchPage: async () => { throw new Error('HTTP 500'); } });
    assert.equal(failed.report.failed.length, 2);
    assert.deepEqual(failed.archive, changed.archive);

    const html = archivePage(changed.archive, channels);
    assert.match(html, /<h2>NSFW · 1<\/h2>/);
    assert.match(html, /<h2>Без обкладинки · 1<\/h2>/);
    assert.ok(html.includes('Відверте &lt;b&gt;') && !html.includes('Відверте <b>'));
    assert.ok(html.includes(`<img src="${entry.current}"`) && html.includes(`<img src="${nsfw.current}"`), 'поточний і попередній');
    assert.match(html, /http:\/\/127\.0\.0\.1:4311\/channel\?id=ch-1/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
