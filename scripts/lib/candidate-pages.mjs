// The panel's pages of the candidates (scripts/lib/candidates.mjs): the list with a short form to add one, and the
// form of one candidate.
import { formatDate } from '../../src/lib/channels.ts';
import { platformName } from '../../src/lib/platforms.ts';
import { ownerOf } from './candidates.mjs';
import { recordVersion } from './channel-editor.mjs';
import { attr, errorBlock, escapeHtml, field, layout, noticeBlock } from './editor-pages.mjs';
import { channelAt, mainChannelLink } from './channel-readers.mjs';

const urlsField = value => `<label class="field"><span>Адреси — по одній у рядку</span><textarea name="urls" rows="3" required placeholder="https://t.me/назва">${escapeHtml(value)}</textarea></label>`;
const noteField = value => `<label class="field"><span>Нотатка — чому ще не в каталозі</span><textarea name="note" rows="2">${escapeHtml(value)}</textarea></label>`;
const hidden = (name, value) => `<input type="hidden" name="${name}" value="${attr(value)}">`;

/** The candidates, those looked at longest ago first; `entered` is the short form after a mistake. */
export function candidateListPage(candidates, { token, channels, authors, query = '', notice = '', error = null, entered = null }) {
  const words = query.toLocaleLowerCase('uk').split(/\s+/).filter(Boolean);
  const shown = candidates
    .filter(item => {
      const text = [item.name, item.note, ...item.links.map(link => link.url)].join(' ').toLocaleLowerCase('uk');
      return words.every(word => text.includes(word));
    })
    .toSorted((a, b) => a.reviewedAt.localeCompare(b.reviewedAt) || a.name.localeCompare(b.name, 'uk'));
  const rows = shown.map(item => {
    // Added to the catalog past the candidate: to an existing project, an author or in the file itself.
    const place = ownerOf(item.links, channels) ?? ownerOf(item.links, authors);
    return `<tr>
      <td><a href="/candidate?id=${encodeURIComponent(item.id)}">${escapeHtml(item.name)}</a>${place ? ` <span class="badge bad">уже в каталозі: ${escapeHtml(place.name)}</span>` : ''}</td>
      <td>${item.links.map(link => `<a href="${attr(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(platformName(link.platform))}</a>`).join(', ')}</td>
      <td>${item.note ? escapeHtml(item.note) : '<span class="muted">—</span>'}</td>
      <td class="muted">${escapeHtml(formatDate(item.reviewedAt))}</td>
      <td><form method="post" action="/candidate/reviewed">${hidden('token', token)}${hidden('id', item.id)}<button type="submit" class="secondary">Переглянуто сьогодні</button></form></td>
    </tr>`;
  }).join('');
  return layout('Кандидати', `
    <h1>Кандидати</h1>
    <p class="muted">Канали, які вже переглянуто, але додавати їх поки немає підстав. На сайті їх немає; якщо додавати такий канал до каталогу, панель попередить. Список зберігається лише на цьому комп’ютері (<code>data/candidates.json</code>, не в git).</p>
    ${noticeBlock(notice)}
    ${errorBlock(error)}
    <form method="post" action="/candidates" class="box">
      ${hidden('token', token)}
      <h2>Додати кандидата</h2>
      <div class="grid">${urlsField(entered?.get('urls'))}${noteField(entered?.get('note'))}
        ${field('Назва', 'name', entered?.get('name'), { hint: 'Порожньо — з Telegram або з адреси.' })}</div>
      <p><button type="submit">Додати кандидата</button></p>
    </form>
    <form class="filters" method="get" action="/candidates">
      <label class="field"><span>Пошук</span><input type="search" name="q" value="${attr(query)}" placeholder="Назва, адреса, нотатка…"></label>
      <button type="submit" class="secondary">Знайти</button>
    </form>
    <p class="muted">Знайдено: ${shown.length} із ${candidates.length}. Спершу — ті, кого не переглядали найдовше.</p>
    <table>
      <thead><tr><th>Назва</th><th>Посилання</th><th>Нотатка</th><th>Переглянуто</th><th></th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="muted">Кандидатів немає.</td></tr>'}</tbody>
    </table>`);
}

/** One candidate: its fields, the way into the catalog and out of the list. */
export function candidatePage(candidate, { token, notice = '', error = null, entered = null }) {
  const value = (name, stored) => entered?.get(name) ?? stored;
  const own = `${hidden('token', token)}${hidden('id', candidate.id)}${hidden('version', entered?.get('version') ?? recordVersion(candidate))}`;
  const main = mainChannelLink(candidate.links);
  return layout(candidate.name, `
    <h1>${escapeHtml(candidate.name)}</h1>
    <p class="muted">Кандидат · додано ${escapeHtml(formatDate(candidate.addedAt))} · ${candidate.links.map(link =>
      `<a href="${attr(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(platformName(link.platform))}</a>`).join(', ')}</p>
    ${noticeBlock(notice)}
    ${errorBlock(error)}
    <form method="post" action="/candidate" class="box" data-editor>
      ${own}
      ${field('Назва', 'name', value('name', candidate.name), { extra: ' required' })}
      ${urlsField(value('urls', candidate.links.map(link => link.url).join('\n')))}
      ${noteField(value('note', candidate.note))}
      ${field('Переглянуто', 'reviewedAt', value('reviewedAt', candidate.reviewedAt), { type: 'date' })}
      <p><button type="submit">Зберегти</button> <a href="/candidates">До списку</a></p>
    </form>
    <section class="box">
      <h2>Додати в каталог</h2>
      <p class="hint">Відкриє форму нового проєкту з цими посиланнями${main ? ` і тим, що каже ${platformName(channelAt(main.url).platform)}` : ''}. Коли проєкт буде додано, кандидат зникне зі списку. Нотатка в проєкт не переноситься.</p>
      ${main ? `<form method="post" action="/lookup">${hidden('token', token)}${hidden('candidate', candidate.id)}${hidden('url', main.url)}<button type="submit">Заповнити проєкт</button></form>`
        : `<p><a class="button" href="/new?candidate=${encodeURIComponent(candidate.id)}">Заповнити проєкт</a></p>`}
    </section>
    <form method="post" action="/candidate/delete" class="box">
      ${own}
      <h2>Прибрати з кандидатів</h2>
      <p><label><input type="checkbox" name="confirm" value="1" required> Так, прибрати</label></p>
      <p><button type="submit" class="secondary">Прибрати</button></p>
    </form>`);
}
