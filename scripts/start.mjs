// npm start (on Windows — a double click on start.cmd): the site, the editing panel and the page with buttons for them
// and for git, all at once. This file only keeps scripts/control.mjs running: after an update it is started anew, with
// the new code. Code 75 asks for that.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const restartCode = 75;
const control = fileURLToPath(new URL('./control.mjs', import.meta.url));

function run(env) {
  return new Promise(resolve => {
    let notice = '';
    const child = spawn(process.execPath, [control, ...process.argv.slice(2)], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, ...env } });
    child.on('message', message => { notice = String(message?.notice ?? ''); });
    child.on('exit', code => { running = null; resolve({ code: code ?? 0, notice }); });
    running = child;
  });
}

let running = null;
// Ctrl+C reaches the child too: it stops what it has started, then this process ends after it.
process.on('SIGINT', () => {});
for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => running?.kill('SIGTERM'));

let result = await run({});
while (result.code === restartCode) result = await run({ KHUK_RESTARTED: '1', KHUK_NOTICE: result.notice });
process.exitCode = result.code;
