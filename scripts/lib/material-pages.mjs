// The panel's page of materials (scripts/lib/materials.mjs): the list to sort, many rows with one button, and a new
// material by its address.
import { corners, takesMaterial } from '../../src/lib/corners.ts';
import { formatDate, isPublished } from '../../src/lib/channels.ts';
import {
  isShort, isVideo, materialPlaceLabels, materialTitle, materialTypeLabels, videoLength, videoThumbnail, youtubeId,
} from '../../src/lib/materials.ts';
import { attr, errorBlock, escapeHtml, layout, noticeBlock } from './editor-pages.mjs';
import { choiceOf } from './materials.mjs';

export const materialViews = {
  new: { label: 'Нерозібрані', test: item => !item.show && !item.gone },
  corners: { label: 'У кутках', test: item => item.show === 'corners' },
  project: { label: 'Лише на сторінці проєкту', test: item => item.show === 'project' },
  hidden: { label: 'Не показуються', test: item => item.show === 'hidden' },
  gone: { label: 'Зниклі', test: item => Boolean(item.gone) },
  all: { label: 'Усі', test: () => true },
};
const sorts = {
  '': { label: 'Усі види', test: () => true },
  long: { label: 'Відео', test: item => isVideo(item) && !isShort(item) },
  short: { label: 'Короткі відео', test: isShort },
  post: { label: 'Дописи й тексти', test: item => !isVideo(item) },
};
export const materialsPerPage = 25;

const hidden = (name, value) => `<input type="hidden" name="${name}" value="${attr(value)}">`;
const options = (labels, chosen, empty) => [['', empty], ...Object.entries(labels)].map(([value, label]) =>
  `<option value="${value}"${value === (chosen ?? '') ? ' selected' : ''}>${escapeHtml(label)}</option>`).join('');

/** Where the material is seen now, in a word. */
function placesOf(item, channel) {
  if (item.gone) return `зникло ${formatDate(item.gone)}`;
  if (!isPublished(channel)) return 'проєкт не опубліковано';
  if (item.show !== 'corners') return '';
  const names = corners.filter(corner => takesMaterial(corner, item)).map(corner => corner.name);
  return names.length ? `Видно: ${names.join(', ')}` : 'Жоден куток не підходить: додайте тему';
}

function row(item, index, { projects, tagGroups, near, entered }) {
  const name = `m.${index}`;
  const channel = projects.get(item.project);
  const video = youtubeId(item.url);
  // A form that came back with a mistake keeps what was chosen in it.
  const value = field => (entered ? entered.get(`${name}.${field}`) ?? '' : item[field] ?? '');
  const tags = entered ? entered.getAll(`${name}.tag`) : item.tags ?? [];
  const box = tag => `<label><input type="checkbox" name="${name}.tag" value="${attr(tag)}"${tags.includes(tag) ? ' checked' : ''}> ${escapeHtml(tag)}</label>`;
  const rest = tagGroups.flatMap(group => group.tags).filter(tag => !near.includes(tag));
  const places = placesOf(item, channel);
  return `<li class="material">${hidden(`${name}.url`, item.url)}${hidden(`${name}.was`, entered?.get(`${name}.was`) ?? choiceOf(item))}
    <a class="thumb" href="${attr(item.url)}" target="_blank" rel="noopener noreferrer">${video ? `<img src="${videoThumbnail(video)}" alt="" loading="lazy">` : '<span>Допис ↗</span>'}</a>
    <div>
      <a href="${attr(item.url)}" target="_blank" rel="noopener noreferrer"><strong>${escapeHtml(materialTitle(item.title))}</strong></a>
      <p class="muted">${[`<a href="/channel?id=${encodeURIComponent(item.project)}">${escapeHtml(channel?.name ?? item.project)}</a>`, escapeHtml(formatDate(item.publishedAt)), item.seconds && videoLength(item.seconds), item.kkhui && 'з KKHUI', escapeHtml(places)].filter(Boolean).join(' · ')}</p>
      <div class="material-fields">
        <label class="field"><span>Де показувати</span><select name="${name}.show">${options(materialPlaceLabels, value('show'), 'Не розібрано')}</select></label>
        <label class="field"><span>Що це</span><select name="${name}.type">${options(materialTypeLabels, value('type'), '—')}</select></label>
        <label class="field"><span>Гра чи твір</span><input type="text" name="${name}.game" value="${attr(value('game'))}" maxlength="120" list="material-games"></label>
        <label class="pin"><input type="checkbox" name="${name}.featured" value="1"${value('featured') ? ' checked' : ''}> ★ Обране</label>
      </div>
      <div class="choices">${near.map(box).join('')}</div>
      <details${tags.some(tag => rest.includes(tag)) ? ' open' : ''}><summary class="muted">Інші теми</summary><div class="choices">${rest.map(box).join('')}</div></details>
    </div>
  </li>`;
}

export function materialsPage(materials, channels, { token, tagGroups, query = new URLSearchParams(), notice = '', error = null, entered = null, adding = null }) {
  const projects = new Map(channels.map(channel => [channel.id, channel]));
  const project = projects.get(query.get('project') ?? '');
  const sort = Object.hasOwn(sorts, query.get('sort') ?? '') ? query.get('sort') ?? '' : '';
  const own = materials.filter(item => !project || item.project === project.id);
  const view = Object.hasOwn(materialViews, query.get('view') ?? '') ? query.get('view') : own.some(materialViews.new.test) ? 'new' : 'all';
  const words = (query.get('q') ?? '').trim().toLocaleLowerCase('uk');
  // The rows of a form that came back are the ones it had, whatever the list is by now.
  const sent = entered && [...entered.keys()].flatMap(name => (/^m\.\d+\.url$/.test(name) ? [entered.get(name)] : []));
  const found = sent ? sent.flatMap(url => materials.find(item => item.url === url) ?? [])
    : own.filter(item => materialViews[view].test(item) && sorts[sort].test(item) && (!words || `${item.title} ${item.game ?? ''}`.toLocaleLowerCase('uk').includes(words)));
  const pages = Math.max(1, Math.ceil(found.length / materialsPerPage));
  const page = Math.min(Math.max(1, Math.trunc(Number(query.get('page'))) || 1), pages);
  const shown = sent ? found : found.slice((page - 1) * materialsPerPage, page * materialsPerPage);
  const address = change => `/materials?${new URLSearchParams(Object.entries({ project: project?.id ?? '', view, sort, q: words, ...change }).filter(([, value]) => value))}`;
  const owners = channels.filter(channel => materials.some(item => item.project === channel.id));
  const games = [...new Set(materials.flatMap(item => item.game ?? []))].sort((a, b) => a.localeCompare(b, 'uk'));
  // The themes corners are gathered by and those in use are at hand, the rest of the dictionary is folded.
  const near = [...new Set([...corners.flatMap(corner => corner.rule.tags ?? []), ...materials.flatMap(item => item.tags ?? [])])];
  const add = name => attr(adding?.get(name) ?? '');
  return layout('Матеріали', `
    <h1>Матеріали</h1>
    <p class="muted">Відео, девлоґи й огляди проєктів. Нові відео приносить <code>npm run sync:videos</code>, девлоґи ігор — <code>npm run sync:kkhui</code>; вибране тут вони не змінюють.
      Нерозібране видно лише на сторінці проєкту. У кутку матеріал зʼявляється за темою, а «Відео» бере всі відео з місцем «Кутки».</p>
    ${noticeBlock(notice)}
    ${errorBlock(error)}
    <details class="box"${adding ? ' open' : ''}><summary><h2>Додати за адресою</h2><span class="muted" data-state>допис Telegram, відео чи стаття</span></summary>
      <form method="post" action="/materials/add">${hidden('token', token)}
        <label class="field"><span>Адреса</span><input type="url" name="url" value="${add('url')}" required placeholder="https://t.me/назва/123"></label>
        <p class="muted">Для YouTube й відкритих каналів Telegram проєкт, назва й дата визначаються самі. Не додавайте дописів, що ведуть на файлообмінники.</p>
        <div class="grid">
          <label class="field"><span>Проєкт (для інших сайтів)</span><select name="project"><option value="">Визначити за адресою</option>${channels.toSorted((a, b) => a.name.localeCompare(b.name, 'uk')).map(channel =>
            `<option value="${channel.id}"${channel.id === adding?.get('project') ? ' selected' : ''}>${escapeHtml(channel.name)}</option>`).join('')}</select></label>
          <label class="field"><span>Назва</span><input type="text" name="title" value="${add('title')}" maxlength="200"></label>
          <label class="field"><span>Дата</span><input type="date" name="date" value="${add('date')}"></label>
        </div>
        <p><button type="submit">Додати</button></p>
      </form>
    </details>
    <form method="get" action="/materials" class="filters">
      <label class="field"><span>Проєкт</span><select name="project"><option value="">Усі</option>${owners.map(channel =>
        `<option value="${channel.id}"${channel === project ? ' selected' : ''}>${escapeHtml(channel.name)}</option>`).join('')}</select></label>
      <label class="field"><span>Добірка</span><select name="view">${Object.entries(materialViews).map(([id, { label, test }]) =>
        `<option value="${id}"${id === view ? ' selected' : ''}>${label} (${own.filter(test).length})</option>`).join('')}</select></label>
      <label class="field"><span>Вид</span><select name="sort">${Object.entries(sorts).map(([id, { label }]) => `<option value="${id}"${id === sort ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
      <label class="field"><span>Назва чи гра</span><input type="search" name="q" value="${attr(query.get('q') ?? '')}"></label>
      <button type="submit" class="secondary">Показати</button>
    </form>
    <p class="muted">Знайдено: ${found.length}${pages > 1 ? ` · сторінка ${page} з ${pages}` : ''}</p>
    ${shown.length ? `<form method="post" action="/materials" data-editor>${hidden('token', token)}${hidden('back', entered?.get('back') ?? address({ page: page > 1 ? String(page) : '' }))}
      <datalist id="material-games">${games.map(game => `<option value="${attr(game)}">`).join('')}</datalist>
      <ul class="materials">${shown.map((item, index) => row(item, index, { projects, tagGroups, near, entered })).join('')}</ul>
      <div class="actions"><button type="submit">Зберегти</button>
        ${shown.some(item => !item.show) ? '<button type="submit" name="rest" value="project" class="secondary" title="Рядкам без вибору «Де показувати» ставить «Лише сторінка проєкту»">Зберегти, решту — лише на сторінку проєкту</button>' : ''}</div>
    </form>` : '<p>Тут порожньо.</p>'}
    ${!sent && pages > 1 ? `<p>${Array.from({ length: pages }, (_, i) => i + 1).map(number => (number === page ? `<strong>${number}</strong>` : `<a href="${attr(address({ page: String(number) }))}">${number}</a>`)).join(' · ')}</p>` : ''}`);
}
