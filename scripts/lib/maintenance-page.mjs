// The panel's page of upkeep: the works planned ahead, to add and to take away, and when the checks last ran
// (scripts/lib/maintenance.mjs).
import { maintenanceTasks, plannedTextLimit, plannedUntil, plannedWhen, runWhen } from '../../src/lib/maintenance.ts';
import { attr, errorBlock, escapeHtml, layout, noticeBlock } from './editor-pages.mjs';

const hidden = (name, value) => `<input type="hidden" name="${name}" value="${attr(value)}">`;

export function maintenancePage({ planned, runs }, { token, notice = '', error = null, entered = null, now = Date.now() }) {
  const value = name => attr(entered?.get(name) ?? '');
  return layout('Обслуговування', `
    <h1>Обслуговування</h1>
    <p class="muted">Заплановані роботи видно на сторінці «Долучитися» після оновлення сайту; коли вони минають, сторінка ховає їх сама.</p>
    ${noticeBlock(notice)}
    ${errorBlock(error)}
    <form method="post" action="/maintenance" class="box">${hidden('token', token)}
      <h2>Запланувати роботи</h2>
      <div class="grid">
        <label>Початок <input type="datetime-local" name="from" value="${value('from')}" required></label>
        <label>Кінець <input type="datetime-local" name="to" value="${value('to')}"><small>Необовʼязково; час — за Києвом.</small></label>
      </div>
      <label>Що планується <input type="text" name="text" value="${value('text')}" maxlength="${plannedTextLimit}" required placeholder="Оновлення сайту: форма пропозицій не працюватиме"></label>
      <p><button type="submit" name="action" value="add">Додати</button></p>
    </form>
    <section class="box"><h2>Заплановано</h2>
      ${planned.length ? `<table><tbody>${planned.map(work => `<tr><td>${escapeHtml(plannedWhen(work))}</td><td>${escapeHtml(work.text)}${plannedUntil(work) <= now ? ' <span class="muted">минуло</span>' : ''}</td>
        <td><form method="post" action="/maintenance">${hidden('token', token)}${hidden('id', work.id)}<button type="submit" name="action" value="remove" class="secondary">Прибрати</button></form></td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Нічого не заплановано.</p>'}
    </section>
    <section class="box"><h2>Останні перевірки</h2>
      <p class="muted">Записуються самі, коли скрипт пройшов увесь каталог.</p>
      <table><tbody>${Object.entries(maintenanceTasks).map(([task, { label }]) => `<tr><td>${label}</td><td>${runs[task] ? `${escapeHtml(runWhen(runs[task]))} · сторінок: ${runs[task].checked}` : '<span class="muted">ще не записано</span>'}</td>
        <td><code>npm run ${task === 'links' ? 'check:links' : `sync:${task}`}</code></td></tr>`).join('')}</tbody></table>
    </section>`);
}
