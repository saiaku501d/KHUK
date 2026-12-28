import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import * as entry from '../worker/index.js';

const file = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('Worker: головний файл віддає лише обробник, інакше Cloudflare його не запустить', () => {
  assert.deepEqual(Object.keys(entry), ['default']);
});

test('wrangler.jsonc: шляхи Worker, бакет як у зразку .env, те саме для тестових версій', async () => {
  const config = JSON.parse((await file('wrangler.jsonc')).replace(/^\s*\/\/.*$/gm, ''));
  assert.equal(config.main, 'worker/index.js');
  assert.deepEqual(config.assets.run_worker_first, ['/images/*', '/api/*']);
  const bucket = /^R2_BUCKET=(.+)$/m.exec(await file('.env.example'))[1];
  assert.deepEqual(config.r2_buckets, [{ binding: 'IMAGES', bucket_name: bucket }]);
  for (const binding of ['r2_buckets', 'd1_databases']) assert.deepEqual(config.previews[binding], config[binding], binding);
});

test('npm run dev бере пропозиції з того самого обробника, що й сайт', async () => {
  const { handleApi } = await import('../worker/suggestions.js');
  assert.equal(typeof handleApi, 'function');
  for (const path of ['astro.config.mjs', 'scripts/lib/local-suggestions.mjs']) assert.match(await file(path), /worker\/suggestions\.js'\)/, path);
});
