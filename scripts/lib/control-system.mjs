// What differs between systems for scripts/control.mjs: ending a process with those it started, opening a page, npm.
import { spawn } from 'node:child_process';
import { connect } from 'node:net';

/** `null` — a signal is enough. On Windows a signal leaves the process's own children running. */
export const endCommand = (pid, platform = process.platform) => (platform === 'win32' ? ['taskkill', ['/pid', String(pid), '/T', '/F']] : null);

export const openCommand = (url, platform = process.platform) => ({
  win32: ['rundll32', ['url.dll,FileProtocolHandler', url]], darwin: ['open', [url]],
}[platform] ?? ['xdg-open', [url]]);

/** npm without a shell: npm start names its own file, which Node runs itself; otherwise npm is found by the system. */
export const npmCommand = (args, { script = process.env.npm_execpath, platform = process.platform } = {}) => {
  if (script && /\.c?js$/.test(script)) return [process.execPath, [script, ...args]];
  return platform === 'win32' ? ['cmd.exe', ['/d', '/s', '/c', `npm ${args.join(' ')}`]] : ['npm', args];
};

export function openPage(url) {
  const [command, args] = openCommand(url);
  spawn(command, args, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => {}).unref();
}

/** Whether something already answers on the port of this computer. */
export const isBusy = port => new Promise(resolve => {
  const socket = connect({ port, host: '127.0.0.1' });
  const end = answer => { socket.destroy(); resolve(answer); };
  socket.setTimeout(1000, () => end(false));
  socket.once('connect', () => end(true)).once('error', () => end(false));
});

/** Ends the child and waits until it has: its port must be free before the next start. */
export async function endProcess(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = new Promise(resolve => { child.once('exit', resolve); });
  const command = endCommand(child.pid);
  if (command) spawn(...command, { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill());
  else child.kill('SIGTERM');
  const hard = setTimeout(() => child.kill('SIGKILL'), 5000);
  await ended;
  clearTimeout(hard);
}
