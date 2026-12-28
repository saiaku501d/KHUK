import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPanelServer } from '../scripts/editor-panel.mjs';
import { avatarReview } from '../scripts/lib/avatar-archive.mjs';

const old = '2026-11-01T10:00:00+02:00';
const project = (slug, extra = {}) => ({
  id: `ch-${slug.padEnd(8, '0')}`, slug, name: slug, authorIds: [], links: [{ platform: 'telegram', url: `https://t.me/${slug}` }], categories: ['Арт'], kinds: [], origin: null, sources: null, ai: false,
  styles: [], selfDepicted: false, activities: [], explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, description: null, sourceDescriptions: [],
  cover: `/covers/${slug}-0000000000.jpg`, coverNsfw: false, verified: true, submittedAt: old, updatedAt: old, ...extra,
});
const entry = (slug, ...hashes) => [`https://t.me/${slug}`, { page: `https://t.me/${slug}`, current: `${slug}-${hashes[0].repeat(10)}.jpg`,
  versions: hashes.map((hash, i) => ({ file: `${slug}-${hash.repeat(10)}.jpg`, firstSeen: '2026-12-01', lastSeen: `2026-12-2${5 - i}` })) }];

test('аватари: вибір лише там, де обкладинка не є поточним аватаром; переглянуте не повертається', () => {
  const channels = [project('fresh', { cover: '/covers/fresh-aaaaaaaaaa.jpg' }), project('stale'), project('bare', { cover: null }), project('none')];
  const archive = Object.fromEntries([entry('fresh', 'a', 'b'), entry('stale', 'a', 'b'), entry('bare', 'a')]);
  const brief = ({ cards, rest }) => [cards.map(({ channel, choices }) => [channel.slug, choices.length]), rest.map(channel => channel.slug)];
  assert.deepEqual(brief(avatarReview(channels, archive)), [[['bare', 1], ['stale', 2]], ['fresh', 'none']]);
  assert.deepEqual(brief(avatarReview(channels, archive, { [channels[1].id]: ['stale-aaaaaaaaaa.jpg'] })), [[['bare', 1], ['stale', 1]], ['fresh', 'none']]);
});

test('аватари: вибір гуртом — те саме в кращій якості не є правкою, інше — є; лишене запамʼятовується', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'avatars-'));
  const [archiveDir, coversDir, dataFile, tagsFile] = ['archive', 'covers', 'channels.json', 'tags.json'].map(name => join(dir, name));
  const [same, other, left, untouched] = ['same', 'other', 'left', 'later'].map(slug => project(slug));
  const channels = [same, other, left, untouched];
  await mkdir(archiveDir);
  await writeFile(join(archiveDir, 'index.json'), JSON.stringify(Object.fromEntries(channels.map(({ slug }) => entry(slug, 'a')))));
  for (const { slug } of channels) await writeFile(join(archiveDir, `${slug}-aaaaaaaaaa.jpg`), slug);
  await writeFile(dataFile, JSON.stringify(channels));
  await writeFile(join(dir, 'authors.json'), '[]');
  await writeFile(tagsFile, '[]');
  const server = createPanelServer({ dataFile, tagsFile, archiveDir, coversDir });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await (await fetch(`${base}/avatars`)).text();
    assert.equal(page.match(/data-card>/g).length, 4);
    const token = /name="token" value="([0-9a-f]+)"/.exec(page)[1];
    const post = fields => fetch(`${base}/avatars`, { method: 'POST', redirect: 'manual', headers: { origin: base, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
    assert.equal((await post({ [`take.${same.id}`]: 'same-aaaaaaaaaa.jpg' })).status, 403, 'без токена');
    assert.equal((await post({ token, [`take.${same.id}`]: 'other-aaaaaaaaaa.jpg' })).status, 422, 'чужий аватар');
    const done = await post({
      token, [`take.${same.id}`]: 'same-aaaaaaaaaa.jpg', [`same.${same.id}`]: 'same-aaaaaaaaaa.jpg', [`take.${other.id}`]: 'other-aaaaaaaaaa.jpg', [`nsfw.${other.id}`]: '1', [`take.${left.id}`]: 'keep',
    });
    assert.equal(done.status, 303);
    assert.match(decodeURIComponent(done.headers.get('location')), /Нових\+обкладинок:\+2,\+лишено\+як\+є:\+1/);
    const saved = JSON.parse(await readFile(dataFile, 'utf8'));
    assert.deepEqual(saved.map(channel => [channel.cover, channel.coverNsfw]), [['/covers/same-aaaaaaaaaa.jpg', false], ['/covers/other-aaaaaaaaaa.jpg', true], [left.cover, false], [untouched.cover, false]]);
    assert.equal(saved[0].updatedAt, old);
    assert.notEqual(saved[1].updatedAt, old);
    const history = (await readFile(join(dir, 'edit-history.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line));
    assert.deepEqual(history.map(row => row.subject.id), [other.id]);
    assert.deepEqual((await readdir(coversDir)).sort(), ['other-aaaaaaaaaa.jpg', 'same-aaaaaaaaaa.jpg']);
    const after = await (await fetch(`${base}/avatars`)).text();
    assert.equal(after.match(/data-card>/g).length, 1, 'лишився тільки невибраний');
  } finally {
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  }
});
