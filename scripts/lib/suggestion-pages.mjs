// The panel's queue of visitors' suggestions (scripts/lib/suggestions.mjs): each with what it changes, before and after,
// to accept, to open in the editor or to reject; a new project is always finished in the editor. Everything in it is
// written by strangers: escaped; the addresses have passed the link policy (checkSuggestion).
import { isPublished } from '../../src/lib/channels.ts';
import { changedFields, historyTime } from '../../src/lib/edit-history.ts';
import { platformFromUrl, platformName } from '../../src/lib/platforms.ts';
import { ownerOf, postOwner } from './candidates.mjs';
import { channelAt } from './channel-readers.mjs';
import { emptyChannel, recordVersion } from './channel-editor.mjs';
import { historyEntries } from './edit-history.mjs';
import { attr, errorBlock, escapeHtml, layout, noticeBlock, siteBase } from './editor-pages.mjs';
import { projectFromSuggestion, suggestedChannel, withSuggestion } from './suggestions.mjs';

const hidden = (name, value) => `<input type="hidden" name="${name}" value="${attr(value)}">`;
const side = (kind, caption, values) => `<div class="${kind}"><span>${caption}</span>${values.length ? values.map(value => `<p>${escapeHtml(value)}</p>`).join('') : '<p>—</p>'}</div>`;

/** What a suggestion would change in the project as it is now; without a project — what it says of a new one. */
export function suggestedFields(channel, suggestion, tagGroups) {
  if (suggestion.isNew) channel = { ...emptyChannel(), id: 'new' };
  const after = suggestion.isNew ? { ...projectFromSuggestion(suggestion, { tagGroups }), id: 'new' } : withSuggestion(channel, suggestion, { tagGroups });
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

const nameOfNew = ({ changes }) => changes.name ?? changes.links.added[0].url.replace(/^https:\/\/(www\.)?/, '');

/**
 * A project the catalog does not have: the moderator opens its links, then fills in the form — from its Telegram
 * or YouTube channel when there is one. Whether it is here already (or was looked at and put aside) is said at once.
 */
function newCard(suggestion, { token, tagGroups, channels, authors, candidates, error }) {
  const { added } = suggestion.changes.links;
  const [twin, author] = [channels, authors].map(records => ownerOf(added, records));
  const candidate = ownerOf(added, candidates) ?? postOwner(added, candidates);
  const poster = twin ? null : postOwner(added, channels);
  // Only what is all in the catalog has nothing to add: a project may share one link with another.
  const known = added.every(link => ownerOf([link], channels));
  const main = suggestedChannel(suggestion, channels);
  const readable = main && channelAt(main.url);
  const fields = suggestedFields(null, suggestion, tagGroups).filter(field => !['name', 'links'].includes(field.field));
  const fill = readable ? `<button type="submit" formaction="/lookup">Заповнити з ${platformName(readable.platform)}</button>`
    : `<a class="button" href="/new?${attr(new URLSearchParams({ suggestion: suggestion.id, ...(candidate ? { candidate: candidate.id } : {}) }))}">Заповнити проєкт</a>`;
  return `<section class="box suggestion" id="s-${attr(suggestion.id)}">
      <h2>${escapeHtml(nameOfNew(suggestion))} <span class="badge">новий проєкт</span> <span class="muted">${escapeHtml(historyTime(suggestion.createdAt))}</span></h2>
      ${errorBlock(error)}
      ${twin ? `<p class="error">Уже є в каталозі: <a href="/channel?id=${encodeURIComponent(twin.id)}">${escapeHtml(twin.name)}</a>${isPublished(twin) ? '' : ' (не опубліковано)'}.</p>` : ''}
      ${poster ? `<p class="notice">Допис із каналу проєкту <a href="/channel?id=${encodeURIComponent(poster.id)}">${escapeHtml(poster.name)}</a>: окрема ініціатива чи лише рубрика?</p>` : ''}
      ${author ? `<p class="error">Посилання вже є в автора «${escapeHtml(author.name)}».</p>` : ''}
      ${candidate ? `<p class="error">Серед кандидатів: <a href="/candidate?id=${encodeURIComponent(candidate.id)}">${escapeHtml(candidate.name)}</a>${candidate.note ? ` — ${escapeHtml(candidate.note)}` : ''}.</p>` : ''}
      ${suggestionWords(suggestion)}
      <ul class="suggested-links">${added.map(({ url, label, private: hiddenChannel }) => `<li><strong>${escapeHtml(label ?? platformName(platformFromUrl(url)))}</strong>
        <a href="${attr(url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(url)}</a>${hiddenChannel ? ' <span class="muted">приватний</span>' : ''}</li>`).join('')}</ul>
      ${fields.length ? `<dl class="suggested">${fields.map(field => `<dt>${escapeHtml(field.label)}</dt><dd>${escapeHtml(field.after.join(', '))}</dd>`).join('')}</dl>` : ''}
      <form method="post" action="/suggestions" class="decisions">${hidden('token', token)}${hidden('id', suggestion.id)}${hidden('suggestion', suggestion.id)}${candidate ? hidden('candidate', candidate.id) : ''}${
        readable ? hidden('url', readable.page) : ''}
        ${known ? '<button type="submit" name="decision" value="done">Опрацьовано</button>' : fill}
        <button type="submit" name="decision" value="reject" class="secondary">Відхилити</button>
      </form>
    </section>`;
}

/** The queue, the oldest first, then the latest decisions. `failed` is the suggestion an error is about. */
export function suggestionListPage(suggestions, channels, { token, tagGroups, authors = [], candidates = [], notice = '', source = '', error = null, failed = '' }) {
  const project = suggestion => channels.find(channel => channel.id === suggestion.projectId);
  const waiting = suggestions.filter(item => item.status === 'new').toSorted((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const past = suggestions.filter(item => item.status !== 'new').toSorted((a, b) => Date.parse(b.decidedAt) - Date.parse(a.decidedAt)).slice(0, 30);
  return layout('Пропозиції', `
    <h1>Пропозиції відвідувачів</h1>
    <p class="muted">Прийнята одразу стає правкою проєкту й записується в історію з підписом. «Відкрити в редакторі» — щоб щось підправити перед збереженням. Новий проєкт додається лише з форми. ${escapeHtml(source)}</p>
    ${noticeBlock(notice)}
    ${failed ? '' : errorBlock(error)}
    ${waiting.map(item => {
      const own = { token, tagGroups, error: item.id === failed ? error : null };
      return item.isNew ? newCard(item, { ...own, channels, authors, candidates }) : card(item, project(item), own);
    }).join('') || '<p>Нових пропозицій немає.</p>'}
    ${past.length ? `<details class="box"><summary><h2>Останні рішення</h2><span class="muted" data-state>${past.length}</span></summary>
      <table><tbody>${past.map(item => `<tr><td>${escapeHtml(item.isNew ? `${nameOfNew(item)} (новий проєкт)` : project(item)?.name ?? item.projectId)}</td><td>${item.status === 'accepted' ? 'опрацьовано' : 'відхилено'}</td>
        <td class="muted">${escapeHtml(historyTime(item.decidedAt))}</td><td>${item.status === 'rejected'
          ? `<form method="post" action="/suggestions">${hidden('token', token)}${hidden('id', item.id)}<button type="submit" name="decision" value="restore" class="secondary">Повернути в чергу</button></form>` : ''}</td></tr>`).join('')}</tbody></table>
    </details>` : ''}`);
}
