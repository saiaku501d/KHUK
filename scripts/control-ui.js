// The page of scripts/control.mjs in the browser: asks for the state again and again, shows it, sends the actions.
const token = document.querySelector('meta[name=control-token]').content;
const one = (selector, within = document) => within.querySelector(selector);
const words = { running: 'працює', starting: 'запускається…', stopped: 'зупинено', failed: 'не працює', busy: 'порт зайнято' };
const jobWords = { running: 'виконується…', done: 'готово', failed: 'не вийшло' };
const chosenKey = 'control-tasks';
let run = null;
let shown = '';

/** «1 коміт», «3 коміти», «5 комітів». */
const count = (number, one, few, many) => `${number} ${{ one, few }[new Intl.PluralRules('uk').select(number)] ?? many}`;
const element = (tag, props = {}, ...children) => {
  const result = Object.assign(document.createElement(tag), props);
  result.append(...children);
  return result;
};
const button = (label, action, input) => element('button', { type: 'button', textContent: label, onclick: () => act(action, input) });

function serviceCard({ id, name, url, state, note, log }) {
  const badge = element('span', { className: 'state', textContent: words[state] });
  badge.dataset.state = state;
  const open = element('a', { className: 'button main', href: url, target: `khuk-${id}`, textContent: 'Відкрити' });
  return element('section', {}, element('div', { className: 'head' }, element('h2', { textContent: name }), badge),
    ...(note ? [element('p', { className: 'bad', textContent: note })] : []), ...(log ? [element('pre', { textContent: log })] : []),
    element('div', { className: 'row' }, ...(state === 'running' ? [open] : []), button('Перезапустити', 'restart', { id })));
}

function showGit(git) {
  const box = one('#git');
  const set = (name, text) => { one(`[data-${name}]`, box).textContent = text; };
  const known = Boolean(git?.data);
  set('branch', git?.branch ?? '');
  set('problem', git?.problem ?? '');
  set('news', !known ? (git ? '' : 'Перевіряю…') : !git.upstream ? 'Цієї гілки ще немає на GitHub.' : git.behind ? `Нове на GitHub: ${count(git.behind, 'коміт', 'коміти', 'комітів')}` : 'Нового на GitHub немає.');
  one('[data-incoming]', box).replaceChildren(...(git?.incoming ?? []).map(text => element('li', { textContent: text })));
  const own = known ? [git.data.length && `дані змінено (${git.data.map(file => file.split('/').pop()).join(', ')})`, git.ahead && `не надіслано ${count(git.ahead, 'коміт', 'коміти', 'комітів')}`].filter(Boolean) : [];
  set('own', !known ? '' : git.merging ? 'Злиття не завершено: є конфлікти.' : own.length ? `У вас: ${own.join('; ')}.` : 'Ваші дані надіслано.');
  set('other', git?.other?.length ? `Інші змінені файли, їх ці кнопки не комітять: ${git.other.slice(0, 5).join(', ')}${git.other.length > 5 ? '…' : ''}` : '');
  one('[data-do=take]', box).classList.toggle('main', Boolean(git?.behind));
  one('[data-do=send]', box).classList.toggle('main', own.length > 0);
}

function show(state) {
  one('#lost').hidden = true;
  // Started anew: the page's own code and token are new too.
  if (run && run !== state.run) return location.reload();
  run = state.run;
  const text = JSON.stringify(state);
  if (text === shown) return;
  shown = text;
  one('#services').replaceChildren(...state.services.map(serviceCard));
  showGit(state.git);
  const { job } = state;
  const box = one('#job');
  box.hidden = !job;
  if (job) {
    one('h2', box).textContent = job.title;
    Object.assign(one('.state', box), { textContent: jobWords[job.state] }).dataset.state = job.state;
    one('p', box).textContent = job.message;
    const log = one('pre', box);
    const atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 30;
    log.hidden = !job.log.trim();
    log.textContent = job.log.trim();
    if (atEnd) log.scrollTop = log.scrollHeight;
  }
  for (const item of document.querySelectorAll('button')) item.disabled = job?.state === 'running';
}

async function act(action, input = {}) {
  try {
    const response = await fetch(`/do/${action}`, { method: 'POST', headers: { 'x-control-token': token }, body: JSON.stringify(input) });
    const answer = await response.json();
    if (!response.ok) return alert(answer.error);
    show(answer);
    one('#job').scrollIntoView({ block: 'nearest' });
  } catch {
    one('#lost').hidden = false;
  }
}

const boxes = [...document.querySelectorAll('#tasks input')];
const chosen = () => boxes.filter(box => box.checked).map(box => box.value);
const kept = (localStorage.getItem(chosenKey) ?? 'telegram,youtube').split(',');
for (const box of boxes) {
  box.checked = kept.includes(box.value);
  box.addEventListener('change', () => localStorage.setItem(chosenKey, chosen().join(',')));
}
for (const item of document.querySelectorAll('[data-do]')) item.addEventListener('click', () => act(item.dataset.do, item.dataset.do === 'tasks' ? { ids: chosen() } : {}));

async function follow() {
  try {
    show(await (await fetch('/state')).json());
  } catch {
    one('#lost').hidden = false;
  }
  // A hidden page asks seldom.
  setTimeout(follow, document.hidden ? 10_000 : 1000);
}
follow();
