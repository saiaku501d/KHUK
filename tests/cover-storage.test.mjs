import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { bucketMark, coverKey, planCovers, syncCovers } from '../scripts/lib/cover-storage.mjs';
import { listPage } from '../scripts/lib/editor-pages.mjs';
import { r2Client, r2Settings, signRequest } from '../scripts/lib/r2.mjs';
import { coverUrl } from '../src/lib/covers.ts';
import worker from '../worker/index.js';

const md5 = data => createHash('md5').update(data).digest('hex');
const png = text => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(text)]);
const project = (name, extra = {}) => ({
  id: `ch-${name}`, slug: name, name, aliases: [], authorIds: [], links: [], categories: [], kinds: [], styles: [], activities: [], depicted: [], interactions: [], sourceDescriptions: [], tags: [], comment: null, level: null, updatedAt: null,
  cover: `/covers/${name}.png`, coverNsfw: false, verified: true, ...extra,
});
/** A bucket in memory: key → content. */
const memory = (objects = {}) => {
  const all = new Map(Object.entries(objects));
  return { all, async list() { return new Map([...all].map(([key, body]) => [key, md5(body)])); }, async put(key, body, type) { all.set(key, body); this.types = { ...this.types, [key]: type }; }, async remove(key) { all.delete(key); } };
};

test('у сховище йдуть лише обкладинки, які показує сайт', () => {
  assert.equal(coverKey(project('a')), 'covers/a.png');
  assert.equal(coverKey(project('a', { coverNsfw: true })), 'covers/a.png', 'відверті поки показуємо');
  for (const extra of [{ verified: false }, { inRussian: true }, { cover: null }, { cover: 'https://i.postimg.cc/a.png' }]) assert.equal(coverKey(project('a', extra)), null);
});

test('зайве прибирається, коли його не показує й опублікований сайт; --now — одразу', () => {
  const channels = [project('new'), project('same'), project('lost')];
  const stored = new Map([['covers/same.png', 'x'], ['covers/old.png', 'y'], ['covers/gone.png', 'z'], [bucketMark, 'm']]);
  const files = new Map([['covers/new.png', 'n'], ['covers/same.png', 'x']]);
  const pick = ({ upload, missing, remove, later }) => ({ upload, missing, remove, later });
  assert.deepEqual(pick(planCovers({ channels, live: [project('old')], stored, files })),
    { upload: ['covers/new.png'], missing: ['covers/lost.png'], remove: ['covers/gone.png'], later: ['covers/old.png'] });
  assert.deepEqual(planCovers({ channels, live: null, stored, files }).remove, [], 'що показує сайт, невідомо — нічого не прибираємо');
  assert.deepEqual(planCovers({ channels, live: null, stored, files, now: true }).remove, ['covers/gone.png', 'covers/old.png']);
});

test('сховище стає таким, як дані; чужий бакет і порожні дані його не чіпають', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'storage-'));
  try {
    await writeFile(join(dir, 'a.png'), png('a'));
    await writeFile(join(dir, 'b.png'), png('b'));
    const channels = [project('a'), project('b')];
    const client = memory();
    assert.equal((await syncCovers({ channels, live: [], client, dir, dryRun: true })).upload.length, 2);
    assert.equal(client.all.size, 0, 'пробний запуск нічого не змінює');
    await syncCovers({ channels, live: [], client, dir });
    assert.deepEqual([...client.all.keys()].sort(), ['covers/a.png', 'covers/b.png', bucketMark].sort());
    assert.equal(client.types['covers/a.png'], 'image/png');
    assert.deepEqual((await syncCovers({ channels, live: [], client, dir })).upload, [], 'другий запуск — нічого нового');
    await syncCovers({ channels: [project('a')], live: channels, client, dir });
    assert.ok(client.all.has('covers/b.png'), 'сайт ще показує');
    await syncCovers({ channels: [project('a')], live: channels, client, dir, now: true });
    assert.ok(!client.all.has('covers/b.png'));
    await assert.rejects(syncCovers({ channels: [], live: [], client, dir }), /жодної обкладинки/);
    assert.ok(client.all.has('covers/a.png'));

    const foreign = memory({ 'covers/game.png': 'x', 'avatars/dev.png': 'y' });
    await assert.rejects(syncCovers({ channels, live: [], client: foreign, dir, now: true }), /не бакет каталогу/);
    assert.equal(foreign.all.size, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// The reference signature is of botocore (the AWS SDK for Python), from the tests of KKHUI.
test('R2: підпис запиту, перелік частинами, зрозумілі помилки', async () => {
  const signed = signRequest({ accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', date: new Date('2026-12-08T12:34:56Z'),
    method: 'GET', url: 'https://example.amazonaws.com/', region: 'us-east-1', service: 'service' });
  assert.equal(signed.authorization, 'AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261208/us-east-1/service/aws4_request, SignedHeaders=host;x-amz-date, Signature=c9170e73683e40dc3720c048ada04093b9832565426b46450a17cdc3832a56cd');

  assert.deepEqual(r2Settings({ R2_BUCKET: 'b' }).missing, ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']);
  const asked = [];
  const settings = { accountId: '0'.repeat(32), accessKeyId: 'a', secretAccessKey: 's', bucket: 'khuk-images' };
  const pages = ['<IsTruncated>true</IsTruncated><Contents><Key>covers/a.png</Key><ETag>&quot;11&quot;</ETag></Contents><NextContinuationToken>t+/=</NextContinuationToken>',
    '<IsTruncated>false</IsTruncated><Contents><ETag>"22"</ETag><Key>covers/b.png</Key></Contents>'];
  const client = r2Client(settings, { fetcher: async (url, { method }) => { asked.push(`${method} ${url}`); return new Response(method === 'GET' ? pages.shift() : null); } });
  assert.deepEqual([...await client.list()], [['covers/a.png', '11'], ['covers/b.png', '22']]);
  await client.remove('covers/a.png');
  const base = `https://${settings.accountId}.r2.cloudflarestorage.com/khuk-images`;
  assert.deepEqual(asked, [`GET ${base}?list-type=2`, `GET ${base}?list-type=2&continuation-token=t%2B%2F%3D`, `DELETE ${base}/covers/a.png`]);
  await assert.rejects(r2Client(settings, { fetcher: async () => new Response('', { status: 403 }) }).list(), /403 \(перевірте ключі/);
  assert.throws(() => r2Client({ ...settings, accountId: 'x' }), /R2_ACCOUNT_ID/);
});

test('Worker віддає лише обкладинки каталогу: не для пошуку й не для інших сайтів', async () => {
  const asked = [];
  const env = {
    ASSETS: { fetch: async () => new Response('page') },
    IMAGES: { async get(key, { onlyIf }) {
      asked.push(key);
      if (key !== 'covers/a-1.png') return null;
      return { httpEtag: '"1"', httpMetadata: { contentType: 'image/png' }, ...(onlyIf.get('if-none-match') === '"1"' ? {} : { body: 'bytes' }) };
    } },
  };
  const get = (path, init) => worker.fetch(new Request(`https://site.example${path}`, init), env);
  const image = await get('/images/covers/a-1.png');
  assert.equal(await image.text(), 'bytes');
  assert.deepEqual(['content-type', 'x-robots-tag', 'cross-origin-resource-policy', 'cache-control'].map(name => image.headers.get(name)), ['image/png', 'noindex', 'same-origin', 'public, max-age=86400']);
  assert.equal((await get('/images/covers/a-1.png', { headers: { 'if-none-match': '"1"' } })).status, 304);
  assert.equal((await get('/images/covers/none.png')).status, 404);
  assert.equal((await get('/images/covers/a-1.png', { method: 'DELETE' })).status, 405);
  asked.length = 0;
  for (const path of [`/images/${bucketMark}`, '/images/covers/', '/images/covers/%2e%2e/x.png', '/images/avatars/a.png']) assert.equal((await get(path)).status, 404, path);
  assert.deepEqual(asked, [], 'решти бакета не торкаємося');
  assert.equal(await (await get('/projects/')).text(), 'page');
});

test('адреса обкладинки: локально — файл, на сайті — через Worker; панель нагадує про невикладені', () => {
  assert.equal(coverUrl('/covers/a.png', ''), '/covers/a.png');
  assert.equal(coverUrl('/covers/a.png', '/images'), '/images/covers/a.png');
  assert.equal(coverUrl('https://i.postimg.cc/a.png', '/images'), 'https://i.postimg.cc/a.png');
  const channels = [project('a'), project('b')];
  assert.match(listPage(channels, { stored: new Set(['covers/a.png']) }), /немає в сховищі: 1</);
  assert.doesNotMatch(listPage(channels, { stored: new Set(['covers/a.png', 'covers/b.png']) }), /немає в сховищі/);
  assert.doesNotMatch(listPage(channels), /сховищ/, 'до першого викладання — без нагадувань');
});

test('обкладинка на весь екран: чия вона, з дорогою до ресурсу проєкту, а не до чужих сторінок', async () => {
  const viewer = await readFile(new URL('../src/components/CoverViewer.astro', import.meta.url), 'utf8');
  assert.match(viewer, /isWorking\(link\) && isOwn\(link\) && !link\.private/);
  assert.match(viewer, /<figcaption>[\s\S]*Права на зображення має його автор[\s\S]*href=\{source\.url\}[\s\S]*<\/figcaption>/);
});
