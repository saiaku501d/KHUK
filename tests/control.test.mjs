// The page with buttons (npm start): git without losses, the programs and the checks it runs, requests of its own page only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createControl } from '../scripts/control.mjs';
import { repository } from '../scripts/lib/control-git.mjs';
import { endCommand, npmCommand, openCommand } from '../scripts/lib/control-system.mjs';
import { writeRefreshed } from '../scripts/lib/channel-editor.mjs';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = async (dir, name, text) => { await mkdir(dirname(join(dir, name)), { recursive: true }); await writeFile(join(dir, name), text); };
const subjects = dir => git(dir, 'log', '--no-merges', '--format=%s').split('\n');

/** GitHub (a bare repository), the editor's folder and another one, both on the working branch. */
async function withFolders(run) {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-git-'));
  const [hub, mine, other] = ['hub', 'mine', 'other'].map(name => join(dir, name));
  const clone = to => {
    git(dir, 'clone', '-q', hub, to);
    for (const [key, value] of [['user.name', 'Тест'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['core.hooksPath', '/dev/null']]) git(to, 'config', key, value);
  };
  try {
    git(dir, 'init', '-q', '--bare', '-b', 'main', hub);
    clone(other);
    git(other, 'checkout', '-q', '-B', 'main');
    await put(other, 'src/data/channels.json', '1\n2\n3\n');
    await put(other, 'code.js', 'старий\n');
    git(other, 'add', '-A'); git(other, 'commit', '-q', '-m', 'Початок'); git(other, 'push', '-q', '-u', 'origin', 'main');
    git(other, 'switch', '-q', '-c', 'work'); git(other, 'push', '-q', '-u', 'origin', 'work');
    clone(mine);
    git(mine, 'switch', '-q', 'work');
    await run({ mine, other, push: async (name, text, message) => { await put(other, name, text); git(other, 'add', '-A'); git(other, 'commit', '-q', '-m', message); git(other, 'push', '-q'); } });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('отримати: незбережені дані комітяться, нове зливається; чуже поза даними лишається незакоміченим', async () => withFolders(async ({ mine, push }) => {
  const repo = repository(mine);
  assert.deepEqual(await repo.take(), { merged: false });
  await push('code.js', 'новий\n', 'Новий код');
  await put(mine, 'src/data/channels.json', '1 мій\n2\n3\n');
  await put(mine, '.env', 'KEY=таємний');
  await put(mine, 'нотатки.txt', 'моє');
  await repo.fetchNews();
  const before = await repo.status();
  assert.deepEqual([before.branch, before.behind, before.ahead, before.incoming, before.data, before.other.sort()], ['work', 1, 0, ['Новий код'], ['src/data/channels.json'], ['.env', 'нотатки.txt']]);
  assert.deepEqual(await repo.take(), { merged: true, packages: false });
  assert.equal(await readFile(join(mine, 'code.js'), 'utf8'), 'новий\n');
  assert.equal(await readFile(join(mine, 'src/data/channels.json'), 'utf8'), '1 мій\n2\n3\n');
  assert.deepEqual(subjects(mine).sort(), ['Новий код', 'Оновлення даних', 'Початок']);
  assert.deepEqual((await repo.status()).other.sort(), ['.env', 'нотатки.txt']);
  await push('package-lock.json', '{}', 'Пакети');
  assert.equal((await repo.take()).packages, true);
}));

test('отримати: суперечність скасовується, дані на місці', async () => withFolders(async ({ mine, push }) => {
  await push('src/data/channels.json', '1 чужий\n2\n3\n', 'Чужа правка');
  await put(mine, 'src/data/channels.json', '1 мій\n2\n3\n');
  const repo = repository(mine);
  await assert.rejects(repo.take(), /суперечать[\s\S]*channels\.json[\s\S]*скасовано/);
  assert.equal(await readFile(join(mine, 'src/data/channels.json'), 'utf8'), '1 мій\n2\n3\n');
  assert.deepEqual([(await repo.status()).merging, subjects(mine)[0]], [false, 'Оновлення даних']);
}));

test('отримати: матеріали, змінені з обох боків, обʼєднуються; з іншим конфліктом злиття скасовується', async () => withFolders(async ({ mine, push }) => {
  const [file, removedFile] = ['src/data/materials.json', 'src/data/materials-removed.json'];
  const item = (name, day, more = {}) => ({ url: `https://t.me/kotyky/${name}`, project: 'ch-1', title: name, publishedAt: `2026-12-0${day}`, ...more });
  const json = value => `${JSON.stringify(value, null, 2)}\n`;
  const read = async name => JSON.parse(await readFile(join(mine, name), 'utf8'));
  await push(file, json([item('a', 3), item('b', 2)]), 'Матеріали');
  await push(removedFile, json({ withoutShorts: ['ch-1'], removed: [] }), 'Видалені');
  const repo = repository(mine);
  await repo.take();
  await push(file, json([item('new', 5), item('b', 2)]), 'Нове');
  await push(removedFile, json({ withoutShorts: ['ch-1', 'ch-2'], removed: [item('x', 4)] }), 'Чужі видалені');
  await put(mine, file, json([item('a', 3, { show: 'corners' })]));
  await put(mine, removedFile, json({ withoutShorts: ['ch-1'], removed: [item('b', 2)] }));
  assert.equal((await repo.take()).merged, true);
  assert.deepEqual(await read(file), [item('new', 5), item('a', 3, { show: 'corners' })]);
  assert.deepEqual(await read(removedFile), { withoutShorts: ['ch-1', 'ch-2'], removed: [item('x', 4), item('b', 2)] });
  const after = await repo.status();
  assert.deepEqual([after.merging, after.data, after.behind], [false, [], 0]);

  await push(removedFile, json({ withoutShorts: [], removed: [item('y', 6)] }), 'Ще');
  await push('src/data/channels.json', '1 чужий\n2\n3\n', 'Чужа правка');
  const mineNow = json({ withoutShorts: ['ch-1', 'ch-2'], removed: [item('z', 7), item('x', 4), item('b', 2)] });
  await put(mine, removedFile, mineNow);
  await put(mine, 'src/data/channels.json', '1 мій\n2\n3\n');
  await assert.rejects(repo.take(), error => /channels\.json/.test(error.message) && !/materials/.test(error.message));
  assert.equal(await readFile(join(mine, removedFile), 'utf8'), mineNow);
}));

test('надіслати: лише дані, перевірені, і ніколи в main', async () => withFolders(async ({ mine, other, push }) => {
  await push('code.js', 'новий\n', 'Новий код');
  await put(mine, 'src/data/channels.json', 'зламано');
  await put(mine, 'code2.js', 'чернетка');
  await assert.rejects(repository(mine, { validate: async () => { throw new Error('Дані не пройшли перевірку'); } }).send(), /не пройшли/);
  assert.deepEqual(subjects(mine), ['Початок'], 'зламане не комітиться');
  await put(mine, 'src/data/channels.json', '1\n2\n3 мій\n');
  assert.deepEqual(await repository(mine).send(), { merged: true, packages: false, sent: 2 });
  assert.deepEqual(await repository(mine).send(), { merged: false, sent: 0 });
  git(other, 'pull', '-q');
  assert.equal(await readFile(join(other, 'src/data/channels.json'), 'utf8'), '1\n2\n3 мій\n');
  assert.doesNotMatch(git(other, 'ls-files'), /code2/);

  git(mine, 'switch', '-q', 'main');
  await put(mine, 'src/data/channels.json', '1\n2\n3 у main\n');
  await assert.rejects(repository(mine).send(), /pull request/);
  assert.deepEqual(subjects(mine), ['Початок']);
}));

test('довгий скрипт не затирає того, що тим часом змінено в панелі', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'khuk-'));
  try {
    const file = join(dir, 'channels.json');
    const [a, b, c] = ['a', 'b', 'c'].map(id => ({ id, name: id, count: 1 }));
    // Meanwhile: b edited, c deleted, d added.
    await writeFile(file, JSON.stringify([a, { ...b, name: 'нова' }, { id: 'd', name: 'd' }]));
    assert.deepEqual(await writeRefreshed(file, [a, b, c], [a, b, c].map(item => ({ ...item, count: 2 }))), ['нова', 'd']);
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), [{ ...a, count: 2 }, { ...b, name: 'нова' }, { id: 'd', name: 'd' }]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('Windows: процес зупиняється з усіма дочірніми, npm і сторінка — без оболонки', () => {
  assert.deepEqual(endCommand(7, 'win32'), ['taskkill', ['/pid', '7', '/T', '/F']]);
  assert.equal(endCommand(7, 'linux'), null);
  assert.deepEqual(openCommand('http://127.0.0.1:4310', 'win32'), ['rundll32', ['url.dll,FileProtocolHandler', 'http://127.0.0.1:4310']]);
  assert.deepEqual(npmCommand(['ci'], { script: 'C:\\npm\\bin\\npm-cli.js', platform: 'win32' }), [process.execPath, ['C:\\npm\\bin\\npm-cli.js', 'ci']]);
  assert.deepEqual(npmCommand(['ci'], { script: '', platform: 'win32' }), ['cmd.exe', ['/d', '/s', '/c', 'npm ci']]);
});

const freePort = async () => {
  const server = createServer();
  await new Promise(resolve => { server.listen(0, '127.0.0.1', resolve); });
  const { port } = server.address();
  await new Promise(resolve => { server.close(resolve); });
  return port;
};

test('сторінка: запускає, перезапускає, виконує вибране й слухає лише себе', async () => withFolders(async ({ mine, push }) => {
  const [port, busyPort] = [await freePort(), await freePort()];
  const stranger = createServer((_, res) => res.end()).listen(busyPort, '127.0.0.1');
  const serve = `require('http').createServer((q,r)=>r.end(String(process.pid))).listen(${port},'127.0.0.1')`;
  let restarted = '';
  const control = createControl({
    cwd: mine, validate: async () => {}, onRestart: message => { restarted = message; },
    services: [{ id: 'site', name: 'Сайт', port, url: '', args: ['-e', serve] }, { id: 'panel', name: 'Панель', port: busyPort, url: '', args: ['-e', ''] }],
    tasks: [{ id: 'bad', name: 'Погана', about: '', args: ['-e', 'console.error("ой");process.exit(1)'] }, { id: 'good', name: 'Добра', about: '', args: ['-e', 'console.log("\\u001b[32mзроблено\\u001b[0m")'] }],
  });
  const base = await control.listen(0);
  try {
    const page = await (await fetch(base)).text();
    const token = /control-token" content="([0-9a-f]+)"/.exec(page)[1];
    assert.match(page, /value="good"/);
    const act = (action, input = {}, headers = {}) => fetch(`${base}/do/${action}`, { method: 'POST', headers: { 'x-control-token': token, ...headers }, body: JSON.stringify(input) });
    assert.equal((await act('restart', {}, { 'x-control-token': 'x' })).status, 403);
    assert.equal((await act('restart', {}, { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await act('constructor')).status, 404);
    assert.equal((await act('tasks', { ids: ['rm'] })).status, 409);

    const site = () => control.state().services[0];
    const until = async check => { for (let i = 0; i < 100 && !check(); i += 1) await new Promise(resolve => setTimeout(resolve, 50)); assert.ok(check()); };
    await until(() => site().state === 'running');
    assert.equal(control.state().services[1].state, 'busy');
    const pid = await (await fetch(`http://127.0.0.1:${port}`)).text();
    assert.equal((await act('restart', { id: 'site' })).status, 202);
    await control.job.done;
    await until(() => site().state === 'running');
    assert.notEqual(await (await fetch(`http://127.0.0.1:${port}`)).text(), pid, 'новий процес');

    assert.equal((await act('tasks', { ids: ['bad', 'good'] })).status, 202);
    assert.equal((await act('take')).status, 409, 'одна дія за раз');
    await control.job.done;
    assert.deepEqual([control.job.state, control.job.message], ['failed', 'Не вийшло: Погана. Подробиці — нижче.']);
    assert.match(control.job.log.text, /ой[\s\S]*— Добра —\nзроблено/, 'невдача не спиняє решти, без кольорів терміналу');

    await act('take');
    await control.job.done;
    assert.deepEqual([control.job.message, restarted], ['Нового на GitHub немає.', '']);
    await push('code.js', 'новий\n', 'Новий код');
    await act('take');
    await control.job.done;
    assert.equal(restarted, 'Оновлення отримано, усе перезапущено.');
    assert.equal(site().state, 'stopped', 'програми зупинено перед новим запуском');
  } finally {
    await control.close();
    await new Promise(resolve => { stranger.close(resolve); });
  }
}));

test('start.cmd: латиниця й закінчення рядків Windows', async () => {
  const root = new URL('../', import.meta.url);
  assert.match(await readFile(new URL('start.cmd', root), 'utf8'), /^[\x00-\x7f]*$/);
  assert.match(await readFile(new URL('.gitattributes', root), 'utf8'), /^\*\.cmd text eol=crlf$/m);
});
