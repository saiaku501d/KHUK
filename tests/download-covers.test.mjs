import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { downloadCovers } from '../scripts/download-covers.mjs';
import { saveCover } from '../scripts/lib/covers.mjs';
import { validateChannels } from '../scripts/validate-data.mjs';

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const reply = (bytes, status = 200) => ({
  ok: status < 400, status, headers: new Headers(), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length),
});
const project = (slug, cover, extra = {}) => ({
  id: `ch-${slug.padEnd(8, '0').slice(0, 8)}`, slug, name: slug, authorIds: [], links: [{ platform: 'telegram', url: `https://t.me/${slug}` }],
  categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false, styles: [], selfDepicted: false, activities: [],
  explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, description: null, sourceDescriptions: [],
  cover, coverNsfw: false, verified: true, submittedAt: '2026-11-01T10:00:00+02:00', updatedAt: '2026-11-01T10:00:00+02:00', ...extra,
});

test('обкладинки з postimg: завантажуються локально, дані — з шляхом, updatedAt той самий', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'covers-'));
  try {
    const asked = [];
    let stumbles = 1;
    const fetcher = async url => {
      asked.push(url);
      if (url.includes('flaky') && stumbles-- > 0) return reply(Buffer.from('busy'), 503);
      if (url.includes('gone')) return reply(Buffer.from('<html>'), 404);
      if (url.includes('page')) return reply(Buffer.from('<html>not an image</html>'));
      return reply(png);
    };
    const save = (url, { name }) => saveCover(url, { name, dir, fetcher });
    const channels = [
      project('kotyky', 'https://i.postimg.cc/abc/kotyky.png'),
      project('flaky', 'https://i.postimg.cc/def/flaky.png'),
      project('gone', 'https://i.postimg.cc/ghi/gone.png'),
      project('page', 'https://postimg.cc/page-xyz'),
      project('local', '/covers/local-0123456789.png'),
      project('none', null, { coverNsfw: true }),
    ];
    const { channels: next, report } = await downloadCovers(channels, { save, pause: 1 });

    const cover = slug => next.find(channel => channel.slug === slug).cover;
    assert.match(cover('kotyky'), /^\/covers\/kotyky-[0-9a-f]{10}\.png$/);
    assert.match(cover('flaky'), /^\/covers\/flaky-[0-9a-f]{10}\.png$/, 'після збою сервера — ще спроба');
    assert.equal(cover('gone'), 'https://i.postimg.cc/ghi/gone.png', 'не завантажена — стара адреса лишається');
    assert.equal(cover('page'), 'https://postimg.cc/page-xyz', 'сторінка замість зображення — теж');
    assert.equal(cover('local'), '/covers/local-0123456789.png');
    assert.equal(next.find(channel => channel.slug === 'none').coverNsfw, true, 'NSFW не чіпаємо');
    assert.deepEqual(next.map(channel => channel.updatedAt), channels.map(channel => channel.updatedAt));
    assert.deepEqual([report.saved.length, report.failed.length, report.local], [2, 2, 1]);
    assert.equal(asked.filter(url => url.includes('gone')).length, 1, 'на 404 не повторюємо');
    assert.deepEqual((await readdir(dir)).sort(), [cover('flaky').slice(8), cover('kotyky').slice(8)].sort());
    assert.deepEqual(validateChannels(next).filter(line => /cover/.test(line)), []);

    // Again: only what failed is tried; --only limits it to some projects.
    asked.length = 0;
    const again = await downloadCovers(next, { save, pause: 1, only: new Set(['page']) });
    assert.deepEqual(asked, ['https://postimg.cc/page-xyz']);
    assert.equal(again.report.saved.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
