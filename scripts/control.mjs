// The page with buttons, http://127.0.0.1:4310: runs the site (npm run dev) and the editing panel, takes updates from
// GitHub and starts everything anew, sends one's data, runs the checks. Started by scripts/start.mjs (npm start,
// start.cmd). It imports nothing of the catalog and reads no data: when a merge has broken them, this page still works.
// Only on this computer: like the panel, it takes requests of its own page alone, and only the actions named here.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { ControlProblem, execute, repository } from './lib/control-git.mjs';
import { endProcess, isBusy, npmCommand, openPage } from './lib/control-system.mjs';
import { isMain } from './lib/is-main.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const restartCode = 75;
export const controlPort = 4310;

/** Node runs the scripts themselves, without npm between: ending the process ends the server. */
const defaultServices = [
  { id: 'site', name: 'Сайт', port: 4321, url: 'http://127.0.0.1:4321/', args: ['node_modules/astro/bin/astro.mjs', 'dev', '--ignore-lock'] },
  { id: 'panel', name: 'Панель редагування', port: 4311, url: 'http://127.0.0.1:4311/', args: ['scripts/editor-panel.mjs'] },
];
const defaultTasks = [
  { id: 'telegram', name: 'Telegram', about: 'Підписники, описи й останні дописи; кілька хвилин', args: ['scripts/sync-telegram.mjs'] },
  { id: 'youtube', name: 'YouTube', about: 'Підписники й описи; потрібен ключ у .env', args: ['scripts/sync-youtube.mjs'] },
  { id: 'videos', name: 'Відео', about: 'Нові відео YouTube; далі їх розібрати в панелі; потрібен ключ у .env', args: ['scripts/sync-videos.mjs'] },
  { id: 'links', name: 'Посилання', about: 'Чи відкриваються; даних проєктів не змінює', args: ['scripts/check-links.mjs'] },
  { id: 'kkhui', name: 'KKHUI', about: 'Ресурси, описи й девлоґи авторів, повʼязаних із KKHUI', args: ['scripts/sync-kkhui.mjs'] },
  { id: 'covers', name: 'Обкладинки', about: 'Перенести решту з postimg.cc на цей компʼютер', args: ['scripts/download-covers.mjs'] },
  { id: 'upload', name: 'Сховище обкладинок', about: 'Викласти нові на Cloudflare R2 і прибрати зайві; перед злиттям у main; потрібні ключі в .env', args: ['scripts/upload-covers.mjs'] },
  { id: 'avatars', name: 'Архів аватарів', about: 'Зібрати аватари всіх каналів Telegram, 5–10 хвилин; далі вибрати їх у панелі на сторінці «Аватари»', args: ['scripts/collect-telegram-avatars.mjs', '--all'] },
];

/** The last lines of a program: enough to see what went wrong. */
function journal(limit) {
  let text = '';
  return { add: part => { text = (text + stripVTControlCharacters(part).replace(/\r\n?/g, '\n')).split('\n').slice(-limit).join('\n'); }, get text() { return text; } };
}

export function createControl({ cwd = root, services = defaultServices, tasks = defaultTasks, notice = '', onRestart = () => {}, onStop = () => {}, validate } = {}) {
  const token = randomBytes(24).toString('hex');
  const run = randomBytes(6).toString('hex');
  const running = services.map(service => ({ ...service, state: 'stopped', note: '', child: null, log: journal(40) }));
  let job = notice ? { title: 'Готово', state: 'done', message: notice, log: journal(1) } : null;
  let stopping = false;
  let git = null;
  let origin = '';

  const checkData = validate ?? (async () => {
    const { code, stdout, stderr } = await execute(process.execPath, ['scripts/validate-data.mjs'], { cwd });
    if (code) throw new ControlProblem(`Дані не пройшли перевірку, тож їх не закомічено.\n${(stderr || stdout).trim()}`);
  });
  const repo = repository(cwd, { say: text => job?.log.add(text), validate: checkData });

  async function start(service) {
    if (service.child || stopping) return;
    if (await isBusy(service.port)) {
      Object.assign(service, { state: 'busy', note: `Порт ${service.port} зайнято: мабуть, це вже запущено в іншому вікні. Закрийте його й натисніть «Перезапустити».` });
      return;
    }
    const child = spawn(process.execPath, service.args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, KHUK_CONTROL: origin } });
    Object.assign(service, { child, state: 'starting', note: '', log: journal(40) });
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', service.log.add);
    child.once('error', error => service.log.add(error.message));
    child.once('close', () => {
      if (service.child !== child) return;
      Object.assign(service, { child: null, state: 'failed', note: 'Зупинилося саме.' });
    });
    void (async () => {
      while (service.child === child && !(await isBusy(service.port))) await new Promise(resolve => setTimeout(resolve, 250));
      if (service.child === child) service.state = 'running';
    })();
  }

  async function stop(service) {
    const { child } = service;
    Object.assign(service, { child: null, state: 'stopped', note: '' });
    if (child) await endProcess(child);
  }
  const stopAll = () => Promise.all(running.map(stop));

  async function readGit({ news = false } = {}) {
    let problem = '';
    if (news) await repo.fetchNews().catch(error => { problem = error.message; });
    try {
      git = { ...await repo.status(), problem, at: Date.now() };
    } catch (error) {
      git = { problem: error.message, at: Date.now() };
    }
  }

  /** One thing at a time: two at once could write the same files. Returns at once, the page follows the state. */
  function begin(title, work) {
    if (job?.state === 'running') throw new ControlProblem('Ще виконується попередня дія.');
    const own = { title, state: 'running', message: '', log: journal(200) };
    job = own;
    own.done = (async () => {
      try {
        own.message = await work(own.log.add) ?? '';
        own.state = 'done';
      } catch (error) {
        own.message = error.message;
        own.state = 'failed';
        if (!(error instanceof ControlProblem)) console.error(error);
      }
      await readGit();
    })();
  }

  const install = async say => {
    say('Встановлюю пакети (npm ci)…\n');
    const [command, args] = npmCommand(['ci', '--no-fund', '--no-audit']);
    const { code } = await execute(command, args, { cwd, say });
    if (code) throw new ControlProblem('Пакети не встановилися. Подробиці — нижче; спробуйте ще раз або виконайте npm ci в терміналі.');
  };

  /** Everything anew with the new code, this page too. The packages change while nothing holds them. */
  async function renew(message, say, packages) {
    await stopAll();
    if (packages) {
      try {
        await install(say);
      } catch (error) {
        await Promise.all(running.map(start));
        throw error;
      }
    }
    stopping = true;
    onRestart(message);
    return message;
  }

  const actions = {
    take: () => begin('Отримання оновлень', async say => {
      const { merged, packages } = await repo.take();
      return merged ? renew('Оновлення отримано, усе перезапущено.', say, packages) : 'Нового на GitHub немає.';
    }),
    send: () => begin('Надсилання даних', async say => {
      const { merged, packages, sent } = await repo.send();
      const message = sent ? 'Надіслано на GitHub.' : 'Надсилати нічого: усе вже на GitHub.';
      return merged ? renew(`${message} Заодно отримано оновлення, усе перезапущено.`, say, packages) : message;
    }),
    news: () => begin('Перевірка GitHub', async () => { await readGit({ news: true }); if (git.problem) throw new ControlProblem(git.problem); }),
    restart: ({ id }) => {
      const service = running.find(item => item.id === id);
      if (id && !service) throw new ControlProblem('Невідома програма.');
      return service ? begin(`Перезапуск: ${service.name}`, async () => { await stop(service); await start(service); })
        : begin('Перезапуск', say => renew('Усе перезапущено.', say, false));
    },
    tasks: ({ ids }) => {
      const chosen = tasks.filter(task => Array.isArray(ids) && ids.includes(task.id));
      if (!chosen.length) throw new ControlProblem('Виберіть хоча б одну перевірку.');
      begin(chosen.map(task => task.name).join(', '), async say => {
        const failed = [];
        for (const task of chosen) {
          say(`\n— ${task.name} —\n`);
          const { code } = await execute(process.execPath, task.args, { cwd, say });
          if (code) failed.push(task.name);
        }
        if (failed.length) throw new ControlProblem(`Не вийшло: ${failed.join(', ')}. Подробиці — нижче.`);
        return 'Готово. Якщо дані змінилися, надішліть їх.';
      });
    },
    stop: () => begin('Зупинка', async () => { stopping = true; await stopAll(); onStop(); return 'Усе зупинено, цю сторінку можна закрити.'; }),
  };

  const state = () => ({
    app: 'khuk-control', run,
    services: running.map(({ id, name, url, state: now, note, log }) => ({ id, name, url, state: now, note, log: now === 'failed' ? log.text : '' })),
    job: job && { title: job.title, state: job.state, message: job.message, log: job.log.text }, git,
  });

  const files = { '/palettes.css': ['../src/styles/palettes.css', 'text/css'], '/ui.js': ['control-ui.js', 'text/javascript'] };
  const server = createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, {
        'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
      });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      // Another name for this address, or another site's page: refused.
      if (`http://${req.headers.host}` !== origin || !['same-origin', 'none', undefined].includes(req.headers['sec-fetch-site'])) {
        if (!(req.method === 'GET' && req.url === '/' && `http://${req.headers.host}` === origin)) return send(403, { error: 'Доступ заборонено.' });
      }
      if (req.method === 'GET' && req.url === '/') {
        const page = await readFile(new URL('./control.html', import.meta.url), 'utf8');
        const list = tasks.map(({ id, name, about }) => `<label><input type="checkbox" value="${id}"><span><strong>${name}</strong><small>${about}</small></span></label>`).join('');
        return send(200, page.replace('{{token}}', token).replace('{{tasks}}', list), 'text/html');
      }
      if (req.method === 'GET' && Object.hasOwn(files, req.url)) {
        const [file, type] = files[req.url];
        return send(200, await readFile(new URL(file, import.meta.url), 'utf8'), type);
      }
      if (req.method === 'GET' && req.url === '/state') {
        if (job?.state !== 'running' && Date.now() - (git?.at ?? 0) > 10_000) await readGit();
        return send(200, state());
      }
      const action = req.method === 'POST' && req.url.startsWith('/do/') ? req.url.slice(4) : '';
      if (!Object.hasOwn(actions, action)) return send(404, { error: 'Сторінки немає.' });
      if (req.headers['x-control-token'] !== token) return send(403, { error: 'Сторінка застаріла: оновіть її.' });
      let body = '';
      for await (const part of req) if ((body += part).length > 10_000) return send(413, { error: 'Запит завеликий.' });
      let input;
      try { input = JSON.parse(body || '{}'); } catch { return send(400, { error: 'Неправильний запит.' }); }
      actions[action](input ?? {});
      return send(202, state());
    } catch (error) {
      if (!(error instanceof ControlProblem)) console.error(error);
      return send(error instanceof ControlProblem ? 409 : 500, { error: error.message });
    }
  });

  return {
    /** Opens the page first, then starts the rest: a failure is seen there. */
    async listen(port = controlPort) {
      await new Promise((resolve, reject) => { server.once('error', reject).listen(port, '127.0.0.1', resolve); });
      origin = `http://127.0.0.1:${server.address().port}`;
      if (services === defaultServices && !existsSync(new URL('../node_modules/astro', import.meta.url)))
        begin('Перший запуск', async say => { await install(say); await Promise.all(running.map(start)); return 'Пакети встановлено.'; });
      else await Promise.all(running.map(start));
      void readGit({ news: true });
      return origin;
    },
    async close() {
      stopping = true;
      await stopAll();
      server.closeAllConnections();
      await new Promise(resolve => { server.close(resolve); });
    },
    get job() { return job; },
    state,
  };
}

if (isMain(import.meta.url)) {
  const open = !process.argv.includes('--no-open') && !process.env.KHUK_RESTARTED;
  const address = `http://127.0.0.1:${controlPort}`;
  const end = async (code, notice) => {
    // The page gets the answer to its last question first.
    await new Promise(resolve => setTimeout(resolve, 300));
    if (notice) await new Promise(resolve => { process.send ? process.send({ notice }, resolve) : resolve(); });
    await control.close();
    process.exit(code);
  };
  const control = createControl({ notice: process.env.KHUK_NOTICE, onRestart: message => void end(restartCode, message), onStop: () => void end(0) });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(signal, () => void end(0));
  try {
    await control.listen();
    console.log(`\nКерування: ${address}\nСайт — http://127.0.0.1:4321, панель — http://127.0.0.1:4311.\nЗупинити все: закрийте це вікно або Ctrl+C.\n`);
    if (open) openPage(address);
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const other = await fetch(`${address}/state`).then(response => response.json()).catch(() => null);
    if (other?.app === 'khuk-control') {
      console.log(`Уже запущено: ${address}`);
      if (open) openPage(address);
      process.exit(0);
    }
    console.error(`Порт ${controlPort} зайнято іншою програмою.`);
    process.exit(1);
  }
}
