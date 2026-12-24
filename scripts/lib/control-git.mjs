// Git for the page with buttons (scripts/control.mjs): what is new on GitHub, to take it, to send one's own data. Only
// what is safe without looking: the data alone is committed (src/data/), a merge with conflicts is undone (but for
// the lists of materials, which are put together), main is never written to. No history is rewritten, nothing is stashed.
import { spawn } from 'node:child_process';
import { settleMaterials } from '../merge-materials.mjs';

/** What the person is told instead of a trace. */
export class ControlProblem extends Error {}

export const dataPath = 'src/data';
export const dataMessage = 'Оновлення даних';
const guarded = new Set(['main', 'master']);

/** Runs a program without a shell; `say` gets its lines as they come. */
export function execute(command, args, { cwd, env = {}, say } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const output = { stdout: '', stderr: '' };
    for (const name of ['stdout', 'stderr']) {
      child[name].setEncoding('utf8');
      child[name].on('data', text => { output[name] += text; say?.(text); });
    }
    child.on('error', reject);
    child.on('close', code => resolve({ code, ...output }));
  });
}

/** Git in one folder. It must never wait for an answer in the terminal: a sign-in window of Git for Windows still opens. */
export function repository(cwd, { say = () => {}, validate = async () => {} } = {}) {
  const git = async (...args) => {
    try {
      return await execute('git', args, { cwd, env: { GIT_TERMINAL_PROMPT: '0', GIT_MERGE_AUTOEDIT: 'no', LC_ALL: 'C' } });
    } catch (error) {
      throw error.code === 'ENOENT' ? new ControlProblem('Git не знайдено на цьому компʼютері.') : error;
    }
  };
  const must = async (problem, ...args) => {
    const result = await git(...args);
    if (result.code) throw new ControlProblem(`${problem}\n${(result.stderr || result.stdout).trim()}`);
    return result.stdout;
  };
  const line = async (...args) => { const { code, stdout } = await git(...args); return code ? null : stdout.trim(); };

  async function changedFiles() {
    const parts = (await must('Не вдалося прочитати стан файлів.', 'status', '--porcelain=v1', '-z')).split('\0').filter(Boolean);
    const files = [];
    for (let i = 0; i < parts.length; i += 1) {
      files.push(parts[i].slice(3));
      // A renamed file is followed by its old name.
      if (/[RC]/.test(parts[i].slice(0, 2))) i += 1;
    }
    return files;
  }

  async function status() {
    const [branch, upstream, merging, files] = [
      await line('symbolic-ref', '--short', '-q', 'HEAD'), await line('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}'),
      Boolean(await line('rev-parse', '-q', '--verify', 'MERGE_HEAD')), await changedFiles(),
    ];
    const [behind, ahead] = upstream ? (await line('rev-list', '--left-right', '--count', '@{upstream}...HEAD')).split(/\s+/).map(Number) : [0, 0];
    const incoming = behind ? (await line('log', '--no-merges', '-n', '20', '--format=%s', 'HEAD..@{upstream}')).split('\n').filter(Boolean) : [];
    const data = files.filter(file => file.startsWith(`${dataPath}/`));
    return { branch, upstream, merging, behind, ahead, incoming, data, other: files.filter(file => !data.includes(file)) };
  }

  const fetchNews = () => must('Не вдалося звʼязатися з GitHub.', 'fetch', '--prune');

  /** Ready to commit and merge: on a branch of one's own, with nothing left half-done. */
  async function ready() {
    const now = await status();
    if (!now.branch) throw new ControlProblem('Зараз не вибрано гілки. Перемкніться на робочу: git switch <гілка>.');
    if (now.merging) throw new ControlProblem('Попереднє злиття не завершено. Розвʼяжіть конфлікти й закомітьте або скасуйте його: git merge --abort.');
    return now;
  }

  /** Commits the data, only the data and only when it passes the check of the build. */
  async function saveData(now) {
    if (!now.data.length) return false;
    if (guarded.has(now.branch)) throw new ControlProblem(`Ви на гілці ${now.branch}, а правки даних робимо в робочій. Перейдіть на неї: git switch <гілка> — незбережені дані перейдуть разом із вами.`);
    await validate();
    await must('Не вдалося додати дані до коміту.', 'add', '-A', '--', dataPath);
    // Only the ends of lines may differ: then there is nothing to commit.
    if (!(await git('diff', '--cached', '--quiet', '--', dataPath)).code) return false;
    await must('Не вдалося закомітити дані.', 'commit', '-m', dataMessage, '--', dataPath);
    say(`Закомічено «${dataMessage}»: ${now.data.map(file => file.slice(dataPath.length + 1)).join(', ')}.\n`);
    return true;
  }

  async function merge() {
    const result = await git('merge', '--no-edit', '@{upstream}');
    if (!result.code) return;
    // A failure here leaves the conflict to be told below.
    const root = await line('rev-parse', '--show-toplevel');
    const settled = await settleMaterials(git, root).catch(() => null);
    if (settled && !settled.left.length) {
      await must('Не вдалося завершити злиття.', 'commit', '--no-edit');
      say('Матеріали змінено і тут, і на GitHub: списки обʼєднано.\n');
      if (settled.clashes.length) say(`Лишився ваш варіант: ${settled.clashes.join('; ')}.\n`);
      return;
    }
    const conflicts = settled?.left ?? (await line('diff', '--name-only', '--diff-filter=U'))?.split('\n').filter(Boolean) ?? [];
    if (await line('rev-parse', '-q', '--verify', 'MERGE_HEAD')) await must('Не вдалося скасувати злиття.', 'merge', '--abort');
    throw new ControlProblem(conflicts.length
      ? `Ваші зміни й зміни з GitHub суперечать одна одній: ${conflicts.join(', ')}. Злиття скасовано, ваші дані на місці. Попросіть Claude злити гілку або зробіть це вручну: git pull.`
      : `Git не зміг злити оновлення, нічого не змінено.\n${(result.stderr || result.stdout).trim()}`);
  }

  /** Takes what is new; one's own data is committed first, so nothing can be lost. */
  async function take() {
    await fetchNews();
    const now = await ready();
    if (!now.upstream) throw new ControlProblem(`Гілки ${now.branch} немає на GitHub, тож отримувати нічого.`);
    if (!now.behind) return { merged: false };
    await saveData(now);
    const before = await line('rev-parse', 'HEAD');
    await merge();
    const files = (await must('Не вдалося порівняти версії.', 'diff', '--name-only', before, 'HEAD')).split('\n');
    say(`Отримано комітів: ${now.behind}.\n`);
    return { merged: true, packages: files.includes('package-lock.json') };
  }

  /** Commits the data and sends the branch, with what is new there taken first. */
  async function send() {
    await fetchNews();
    const now = await ready();
    if (guarded.has(now.branch)) throw new ControlProblem(`Ви на гілці ${now.branch}: у неї зміни потрапляють лише через pull request. Перейдіть на робочу гілку.`);
    await saveData(now);
    const taken = now.behind ? await take() : { merged: false };
    if (taken.merged) await validate();
    const { ahead } = await status();
    if (now.upstream && !ahead) return { ...taken, sent: 0 };
    const [remote, ...name] = now.upstream?.split('/') ?? ['origin', now.branch];
    await must('Не вдалося надіслати на GitHub.', 'push', ...(now.upstream ? [] : ['-u']), remote, `HEAD:refs/heads/${name.join('/')}`);
    return { ...taken, sent: ahead || 1 };
  }

  return { status, fetchNews, take, send };
}
