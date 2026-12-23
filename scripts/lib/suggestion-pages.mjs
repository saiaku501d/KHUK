// The panel's queue of visitors' suggestions (scripts/lib/suggestions.mjs): each with what it changes, before and after,
// to accept, to open in the editor or to reject. Everything in it is written by strangers: escaped, addresses are text.
import { changedFields, historyTime } from '../../src/lib/edit-history.ts';
import { recordVersion } from './channel-editor.mjs';
import { historyEntries } from './edit-history.mjs';
import { attr, errorBlock, escapeHtml, layout, noticeBlock, siteBase } from './editor-pages.mjs';
import { withSuggestion } from './suggestions.mjs';

const hidden = (name, value) => `<input type="hidden" name="${name}" value="${attr(value)}">`;
const side = (kind, caption, values) => `<div class="${kind}"><span>${caption}</span>${values.length ? values.map(value => `<p>${escapeHtml(value)}</p>`).join('') : '<p>—</p>'}</div>`;

/** What a suggestion would change in the project as it is now. */
export function suggestedFields(channel, suggestion, tagGroups) {
  const after = withSuggestion(channel, suggestion, { tagGroups });
  const [entry] = historyEntries({ channels: [channel] }, { channels: [after] }, { origin: 'community', appliedAt: '' });
  return changedFields(entry?.changes ?? [], after, { reveal: true });
}

export const suggestionWords = ({ author, comment }) => `${author ? `<p>Підпис: <strong>${escapeHtml(author)}</strong></p>` : ''}${
  comment ? `<p class="words">${escapeHtml(comment)}</p>` : ''}`;

function card(suggestion, channel, { token, tagGroups, error }) {
  const button = (decision, label, kind = 'secondary') => `<button type="submit" name="decision" value="${decision}"${kind ? ` class="${kind}"` : ''}>${label}</button>`;
  const asked = Object.keys(suggestion.changes).length > 0;
  const fields = channel ? suggestedFields(channel, suggestion, tagGroups) : [];
  const note = !channel ? 'Цього проєкту в каталозі вже немає.'
    : !asked ? 'Лише коментар, без змін у полях.'
      : !fields.length ? 'У каталозі це вже враховано: пропозиція нічого не змінить.' : '';
  return `<section class="box suggestion" id="s-${attr(suggestion.id)}">
      <h2>${channel ? `<a href="/channel?id=${encodeURIComponent(channel.id)}">${escapeHtml(channel.name)}</a>` : escapeHtml(suggestion.projectId)}
        <span class="muted">${escapeHtml(historyTime(suggestion.createdAt))}${channel ? ` · <a href="${siteBase}/projects/${encodeURIComponent(channel.slug)}/" target="_blank" rel="noopener">на сайті</a>` : ''}</span></h2>
      ${errorBlock(error)}
      ${suggestionWords(suggestion)}
      ${note ? `<p class="muted">${note}</p>` : ''}
      ${fields.map(field => `<h3 class="subhead">${escapeHtml(field.label)}</h3><div class="values">${side('before', 'Є', field.before)}${side('after', 'Пропонують', field.after)}</div>`).join('')}
      <form method="post" action="/suggestions" class="decisions">${hidden('token', token)}${hidden('id', suggestion.id)}${channel ? hidden('version', recordVersion(channel)) : ''}
        ${fields.length ? button('accept', 'Прийняти', '') : button('done', 'Опрацьовано', '')}
        ${fields.length ? `<a class="button secondary" href="/channel?${attr(new URLSearchParams({ id: channel.id, suggestion: suggestion.id }))}">Відкрити в редакторі</a>` : ''}
        ${button('reject', 'Відхилити')}
      </form>
    </section>`;
}

/** The queue, the oldest first, then the latest decisions. `failed` is the suggestion an error is about. */
export function suggestionListPage(suggestions, channels, { token, tagGroups, notice = '', source = '', error = null, failed = '' }) {
  const project = suggestion => channels.find(channel => channel.id === suggestion.projectId);
  const waiting = suggestions.filter(item => item.status === 'new').toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const past = suggestions.filter(item => item.status !== 'new').toSorted((a, b) => Date.parse(b.decidedAt) - Date.parse(a.decidedAt)).slice(0, 30);
  return layout('Пропозиції', `
    <h1>Пропозиції відвідувачів</h1>
    <p class="muted">Прийнята одразу стає правкою проєкту й записується в історію з підписом. «Відкрити в редакторі» — щоб щось підправити перед збереженням. ${escapeHtml(source)}</p>
    ${noticeBlock(notice)}
    ${failed ? '' : errorBlock(error)}
    ${waiting.map(item => card(item, project(item), { token, tagGroups, error: item.id === failed ? error : null })).join('') || '<p>Нових пропозицій немає.</p>'}
    ${past.length ? `<details class="box"><summary><h2>Останні рішення</h2><span class="muted" data-state>${past.length}</span></summary>
      <table><tbody>${past.map(item => `<tr><td>${escapeHtml(project(item)?.name ?? item.projectId)}</td><td>${item.status === 'accepted' ? 'опрацьовано' : 'відхилено'}</td>
        <td class="muted">${escapeHtml(historyTime(item.decidedAt))}</td><td>${item.status === 'rejected'
          ? `<form method="post" action="/suggestions">${hidden('token', token)}${hidden('id', item.id)}<button type="submit" name="decision" value="restore" class="secondary">Повернути в чергу</button></form>` : ''}</td></tr>`).join('')}</tbody></table>
    </details>` : ''}`);
}
