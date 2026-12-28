// The pages of the local editing panel (scripts/editor-panel.mjs): plain HTML forms; /panel.js adds rows of links and
// descriptions, offers new links as the source of a description, remembers folded blocks, fills in the platform and caption of a pasted address and keeps drafts (/drafts.js).
import { coverKey } from './cover-storage.mjs';
import {
  depictedLabels, explicitnessDescriptions, explicitnessLabels, formatDate, interactionLabels, levelDescriptions, levelLabels,
  isPublished, levelNote, maxLevelNote, maxLevelOf, depictedDescriptions, interactionDescriptions, linkRoleDescriptions, linkRoles, paywallDescriptions, paywallLabels, privateLinkNote, skipVideosNote, levelOrder, maxLevelOrder,
} from '../../src/lib/channels.ts';
import { activityStateLabels, inactiveMonths, needsActivityCheck, projectActivity, quietMonths } from '../../src/lib/activity.ts';
import { platformList, platformName } from '../../src/lib/platforms.ts';
import { telegramTarget } from './telegram.mjs';
import { depictedValues, explicitnessValues, interactionValues, levels, paywallValues, recordVersion } from './channel-editor.mjs';
import { descriptionLanguages, descriptionLimit } from '../../src/lib/descriptions.ts';
import { categoryOrder } from '../../src/lib/categories.ts';
import { corners, fitsCorner } from '../../src/lib/corners.ts';
import {
  activities, activityDescriptions, activityLabels, categoryDescriptions, categoryMeanings, classification, implied, kindDescriptions, kindLabels, kinds, originDescriptions, originLabels, origins,
  sourcesDescriptions, sourcesLabels, sourcesValues, styleDescriptions, styleLabels, styles as styleValues, traitDescriptions, traitLabels,
} from '../../src/lib/classification.ts';
import { authorProjects, authorTypes } from '../../src/lib/authors.ts';
import { emptyAuthor, sharedLinks } from './author-editor.mjs';

/** The Astro dev server (npm run dev): the panel links each channel to its page there. */
export const siteBase = 'http://127.0.0.1:4321';

export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);
export const attr = escapeHtml;
const checked = on => (on ? ' checked' : '');

const silentBadge = channel => {
  const { state } = projectActivity(channel);
  return state === 'quiet' || state === 'inactive' ? ` <span class="badge">${activityStateLabels[state].toLocaleLowerCase('uk')}</span>` : '';
};

/** What the site makes of the last posts and the mark, for the section «Активність». */
function activityHint(record) {
  const { state, since, checkedAt, outdatedMark } = projectActivity(record);
  const facts = [since && `остання активність ${formatDate(since)}`, checkedAt && `перевірено ${formatDate(checkedAt)}`].filter(Boolean).join(', ');
  return `Зараз: <b>${activityStateLabels[state]}</b>${facts ? ` (${facts})` : ''}.${outdatedMark ? ' Позначка нижче застаріла: є новіші дописи, її можна зняти.' : ''}
    Стан рахується з останніх дописів у посиланнях: ${quietMonths} місяці без дописів — «Затишшя», ${inactiveMonths} — «Неактивний». Дату ставить sync:telegram; де Telegram дописів не показує, впишіть її самі.
    Позначка нижче — для решти випадків.`;
}

/** The project's own texts or links speak of commissions, and the record does not: for the moderator to look at. */
const commissionWords = /(?<!\p{L})(замовл|коміш|комиш|прайс|commission)/iu;
export const mentionsCommissions = channel => !channel.activities.includes('commissions')
  && (channel.links.some(link => link.platform === 'vgen' && !link.inactive) || [channel.comment, channel.description, ...channel.links.map(link => link.label),
    ...channel.sourceDescriptions.map(item => item.text)].some(text => commissionWords.test(text ?? '')));

/** Views of the list: what a moderator is looking for. */
export const listViews = {
  all: { label: 'Усі', test: () => true },
  untagged: { label: 'Без тегів', test: channel => channel.tags.length === 0 },
  nolevel: { label: 'Без рівня відвертості', test: channel => channel.level === null },
  nomaxlevel: { label: 'Без «Найвідвертіше»', test: channel => channel.level !== 'none' && maxLevelOf(channel) === null },
  // Nothing erotic is shown: the field stays empty on purpose (docs/classification.md).
  nodepicted: { label: 'Без «У центрі уваги»', test: channel => channel.level !== 'none' && channel.depicted.length === 0 },
  oldsolo: { label: 'Соло не уточнено', test: channel => channel.interactions.includes('solo') },
  nokind: { label: 'Без виду вмісту', test: channel => classification(channel).kinds.length === 0 },
  transnokind: { label: 'Перекладачі без виду вмісту', test: channel => {
    const full = classification(channel);
    return full.activities.includes('translations') && full.kinds.length === 0 && !full.tags.includes('Ігри');
  } },
  commissions: { label: 'Згадано замовлення, не позначено', test: channel => mentionsCommissions(channel) },
  noorigin: { label: 'Без походження', test: channel => classification(channel).origins.length === 0 },
  deadlinks: { label: 'З неробочими посиланнями', test: channel => channel.links.some(link => link.inactive) },
  unverified: { label: 'Неперевірені', test: channel => !channel.verified },
  notincorners: { label: 'Прибрані з кутків', test: channel => Boolean(channel.notInCorners) },
  russian: { label: 'Ведуться російською', test: channel => Boolean(channel.inRussian) },
  nocover: { label: 'Без обкладинки', test: channel => !channel.cover },
  nsfwcover: { label: 'З позначкою NSFW на обкладинці', test: channel => channel.coverNsfw },
  inactive: { label: 'Неактивні', test: channel => projectActivity(channel).state === 'inactive' },
  quiet: { label: 'Затишшя', test: channel => projectActivity(channel).state === 'quiet' },
  paywall: { label: 'З платним доступом', test: channel => Boolean(channel.paywall) },
  foreign: { label: 'З неофіційними ресурсами', test: channel => channel.links.some(link => link.role === 'foreign') },
  private: { label: 'З приватними ресурсами', test: channel => channel.links.some(link => link.private) },
  invites: { label: 'Telegram за запрошенням, не позначені приватними', test: channel => channel.links.some(link =>
    !link.private && !link.inactive && telegramTarget(link.url)?.kind === 'invite') },
  noactivity: { label: 'Активність не перевірено', test: channel => needsActivityCheck(channel) },
};

const styles = `
  @font-face { font-family:'Country Flags'; src:url('/fonts/flags.woff2') format('woff2'); unicode-range:U+1F1E6-1F1FF; font-weight:1 1000; }
  :root { color-scheme: dark; --bg:#121015; --panel:#1b1820; --panel-2:#231f2a; --line:#3a3342; --text:#f3eff6; --muted:#a99fb3;
    --accent:#e0567a; --accent-soft:#ff9db5; --ok:#5ed69a; --bad:#ff7b7b;
    /* What the categories mean: chosen by them and locked. */
    --auto-bg:#173a36; --auto-line:#2f8f82; --auto-text:#c4f1ea; --auto-from:#8be3d6; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--bg); color: var(--text); font: 15px/1.45 'Country Flags', system-ui, sans-serif; }
  a { color: var(--accent-soft); }
  header.top { display:flex; flex-wrap:wrap; gap:16px; align-items:center; padding:12px 24px; border-bottom:1px solid var(--line); background:var(--panel); }
  header.top strong { margin-right:auto; }
  main { max-width: 1420px; margin: 0 auto; padding: 20px 24px 60px; }
  h1 { font-size: 1.5rem; margin: 0 0 6px; }
  h2 { font-size: 1.05rem; margin: 0 0 10px; }
  .muted, .hint { color: var(--muted); font-size: .85rem; }
  .notice { padding:10px 14px; border-radius:8px; border:1px solid var(--ok); background:#173323; margin:12px 0; }
  .error { padding:10px 14px; border-radius:8px; border:1px solid var(--bad); background:#3a1a1f; margin:12px 0; }
  .error ul { margin:6px 0 0; padding-left:20px; }
  section.box, form.box { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:14px 16px; margin:14px 0; }
  label { display:block; }
  .grid { display:grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap:12px; }
  .field > span { display:block; font-size:.8rem; color:var(--muted); margin-bottom:3px; }
  input[type=text], input[type=url], input[type=search], input[type=date], input[type=datetime-local], input:not([type]), select, textarea {
    width:100%; padding:7px 9px; border-radius:7px; border:1px solid var(--line); background:var(--panel-2); color:var(--text); font:inherit; }
  textarea { min-height: 90px; resize: vertical; }
  .choices { display:flex; flex-wrap:wrap; gap:4px 6px; }
  .choices label { display:inline-flex; gap:6px; align-items:center; padding:2px 9px 2px 6px; border:1px solid transparent; border-radius:999px; }
  .choices label:has(input:disabled) { cursor: default; }
  /* Chosen by a category and locked: a tinted pill with the category's name, so it is not taken for the editor's own choice. */
  .choices label[data-from] { background: var(--auto-bg); border-color: var(--auto-line); color: var(--auto-text); }
  .choices label[data-from]::after { content: '🔒 ' attr(data-from); color: var(--auto-from); font-size: 12px; }
  /* Locked out without being chosen (the other values of an axis a category fixes, sources of one's own work): dimmed. */
  .choices label:has(input:disabled):not([data-from]) { opacity: .4; }
  fieldset { border:1px solid var(--line); border-radius:8px; margin:0 0 10px; padding:8px 12px 10px; }
  legend { color: var(--muted); font-size:.8rem; padding:0 4px; }
  table { width:100%; border-collapse: collapse; }
  th, td { text-align:left; padding:6px 8px; border-bottom:1px solid var(--line); vertical-align: middle; }
  th { font-size:.78rem; color:var(--muted); font-weight:600; }
  .links { table-layout: fixed; }
  .links td { padding:4px; }
  .links input, .links select { min-width: 0; }
  .links .mark { display:inline-flex; margin-right:10px; align-items:center; gap:5px; margin-top:4px; font-size:.78rem; color:var(--muted); }
  .links .mark input { width:auto; }
  .links tr:not(:has(option[value="youtube"]:checked)) .youtube-only { display:none; }
  .commissions { display:none; margin-top:10px; max-width:640px; }
  fieldset:has(input[value=commissions]:checked) .commissions { display:block; }
  .links .dead-fields { display:none; gap:4px; margin-top:4px; }
  .links td:has(.dead input:checked) .dead-fields { display:flex; }
  .suspects { color: var(--bad); }
  button, .button { display:inline-block; padding:8px 14px; border-radius:8px; border:1px solid var(--accent); background:var(--accent);
    color:#fff; font:inherit; font-weight:600; cursor:pointer; text-decoration:none; }
  button.secondary { background: transparent; color: var(--accent-soft); }
  .draft { display:flex; flex-wrap:wrap; align-items:center; gap:8px; }
  .draft-status { margin-left:auto; }
  .draft-text { white-space: pre-wrap; overflow-wrap: anywhere; }
  .actions { position: sticky; bottom: 0; display:flex; gap:10px; align-items:center; padding:12px 0; background: var(--bg); }
  .subhead { font-size: .95rem; margin: 16px 0 4px; }
  .source { border:1px solid var(--line); border-radius:8px; padding:10px 12px; margin:8px 0; display:grid; gap:8px; }
  .cover { display:flex; gap:14px; align-items:flex-start; }
  .picture-tools { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:8px 0; }
  .picture-tools[hidden], .cover img[hidden] { display:none; }
  [data-picture].drop { outline:2px dashed var(--accent-soft); outline-offset:6px; border-radius:8px; }
  [data-picture].flash { animation: flash 1.8s ease-out; border-radius:8px; }
  @keyframes flash { from { outline:3px solid var(--accent-soft); outline-offset:8px; } to { outline:3px solid transparent; outline-offset:8px; } }
  /* Above the bar with the save button. */
  .toasts { position:fixed; right:20px; bottom:84px; z-index:20; width:min(380px, calc(100vw - 40px)); }
  .toast { display:flex; align-items:flex-start; border:1px solid var(--accent-soft); border-radius:10px; background:var(--panel-2); box-shadow:0 8px 26px rgb(0 0 0 / .5); }
  .toast.bad { border-color:var(--bad); }
  .toast button { border:0; background:none; color:inherit; font-weight:400; }
  .toast > :first-child { flex:1; min-width:0; padding:12px 4px 12px 14px; text-align:left; overflow-wrap:anywhere; }
  .toast button:first-child:hover { text-decoration:underline; }
  .toast strong { display:block; margin-top:4px; color:var(--accent-soft); }
  .toast .close { padding:10px 14px; color:var(--muted); font-size:1.1rem; line-height:1.2; }
  .cover img { width:120px; height:120px; object-fit:cover; border-radius:8px; border:1px solid var(--line); }
  .archive h3 { font-size:1rem; margin:16px 0 4px; }
  .archive-grid { display:flex; flex-wrap:wrap; gap:12px; margin-top:8px; }
  .archive-grid figure { margin:0; width:120px; display:flex; flex-direction:column; gap:6px; }
  .avatar-cards { display:flex; flex-wrap:wrap; gap:12px; }
  .avatar-card { margin:0; padding:8px 12px 10px; border:1px solid var(--line); border-radius:8px; min-width:0; }
  .avatar-card .options { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:8px; }
  .avatar-card .option { position:relative; display:flex; flex-direction:column; width:148px; padding:4px; border:2px solid transparent; border-radius:8px; font-size:.82rem; cursor:pointer; }
  .avatar-card .option:hover { border-color:var(--line); }
  .avatar-card .option:has(:checked) { border-color:var(--accent); }
  .avatar-card .option:focus-within { outline:2px solid var(--accent); }
  .avatar-card .option input { position:absolute; opacity:0; width:auto; }
  .avatar-card img, .avatar-card .none, [data-rest] img { width:140px; height:140px; object-fit:cover; border-radius:6px; }
  .avatar-card .none { display:grid; place-items:center; border:1px dashed var(--line); box-sizing:border-box; }
  [data-rest] { width:140px; margin:0; font-size:.82rem; }
  .apply { position:sticky; bottom:0; margin:16px 0 0; padding:10px 0; background:var(--bg); }
  .archive-grid img { width:120px; height:120px; object-fit:cover; border-radius:8px; border:1px solid var(--line); }
  .archive-grid figure.taken img { border-color: var(--ok); }
  .archive-grid figcaption { font-size:.8rem; color:var(--muted); overflow-wrap:anywhere; }
  .filters { display:flex; gap:10px; flex-wrap:wrap; align-items:end; margin:14px 0; }
  .filters .field { min-width: 220px; }
  details.box { background:var(--panel); border:1px solid var(--line); border-radius:10px; padding:0 16px; margin:14px 0; }
  details.box[open] { padding-bottom:14px; }
  details.box > summary { display:flex; align-items:baseline; gap:10px; padding:12px 0; cursor:pointer; list-style:none; }
  details.box > summary::-webkit-details-marker { display:none; }
  details.box > summary::before { content:'▸'; color:var(--muted); }
  details.box[open] > summary::before { content:'▾'; }
  details.box > summary h2 { margin:0; }
  details.box > summary [data-state] { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  details.box[open] > summary [data-state] { visibility:hidden; }
  .badge { display:inline-block; font-size:.75rem; padding:1px 7px; border-radius:999px; border:1px solid var(--line); color:var(--muted); }
  .badge.bad { border-color: var(--bad); color: var(--bad); }
  .suggestion h2 .muted { margin-left:8px; font-weight:400; }
  .words { white-space:pre-line; overflow-wrap:anywhere; padding:8px 12px; border-left:3px solid var(--accent); background:var(--panel-2); }
  .values { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .values div { min-width:0; padding:6px 10px; border-radius:8px; background:#2c2025; }
  .values .after { background:#1a2c23; }
  .values span { font-size:.72rem; color:var(--muted); }
  .values p { margin:0; white-space:pre-line; overflow-wrap:anywhere; }
  .suggested-links { margin:10px 0; padding-left:20px; overflow-wrap:anywhere; }
  .suggested { display:grid; grid-template-columns:max-content 1fr; gap:4px 14px; margin:10px 0 0; }
  .suggested dt { color:var(--muted); }
  .suggested dd { min-width:0; margin:0; white-space:pre-line; overflow-wrap:anywhere; }
  .decisions { display:flex; flex-wrap:wrap; gap:10px; margin-top:14px; }
  .materials { list-style:none; margin:0; padding:0; }
  .material { display:grid; grid-template-columns:180px minmax(0,1fr); gap:14px; padding:14px 0; border-top:1px solid var(--line); }
  .material p { margin:2px 0 8px; }
  .thumb { display:grid; place-items:center; align-self:start; aspect-ratio:16/9; overflow:hidden; border:1px solid var(--line); border-radius:8px; background:var(--panel-2); }
  .thumb img { width:100%; height:100%; object-fit:cover; }
  .material-fields { display:grid; grid-template-columns:repeat(auto-fit, minmax(170px, 1fr)); gap:10px; align-items:end; margin-bottom:8px; }
  .pin { padding:7px 0; }
  .button.secondary { background:transparent; color:var(--accent-soft); }
`;

export function layout(title, body) {
  return `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · Панель Хтивого каталогу</title>
<style>${styles}</style>
<script type="module" src="/panel.js"></script>
</head>
<body>
<header class="top"><strong>Панель Хтивого каталогу</strong><a href="/">Проєкти</a><a href="/new">Додати проєкт</a><a href="/authors">Автори</a><a href="/authors/new">Додати автора</a><a href="/materials">Матеріали</a><a href="/avatars">Аватари</a><a href="/candidates">Кандидати</a><a href="/suggestions">Пропозиції</a><a href="/maintenance">Обслуговування</a><a href="${siteBase}/" target="_blank" rel="noopener">Сайт (npm run dev)</a>${process.env.KHUK_CONTROL ? `<a href="${attr(process.env.KHUK_CONTROL)}">Керування</a>` : ''}</header>
<main>${body}</main>
</body>
</html>`;
}

export const noticeBlock = notice => (notice ? `<p class="notice" role="status">${escapeHtml(notice)}</p>` : '');
export const errorBlock = error => (error ? `<div class="error" role="alert"><strong>${escapeHtml(error.message)}</strong>${
  // «#18 liiol: links[3]: …» → «links[3]: …»: the form is already about this record.
  error.problems?.length ? `<ul>${error.problems.map(line => `<li>${escapeHtml(line.replace(/^#\d+ [^:\s]*: /, ''))}</li>`).join('')}</ul>` : ''}${
  error.twin ? ` <a href="/channel?id=${encodeURIComponent(error.twin.id)}">Відкрити «${escapeHtml(error.twin.name)}»</a>` : ''}${
  error.candidate ? `<p>Переглянуто ${escapeHtml(formatDate(error.candidate.reviewedAt))}${error.candidate.note ? `. ${escapeHtml(error.candidate.note)}` : ''} <a href="/candidate?id=${
    encodeURIComponent(error.candidate.id)}">Відкрити кандидата</a></p>` : ''}</div>` : '');

/**
 * What makes the browser keep a draft of a form (scripts/editor-drafts.js): whose it is and where it is opened again.
 * `autocomplete=off`: after a reload the browser must not put typed values back by itself, the draft does it.
 */
const draftForm = (key, url, title) => ` data-draft="${attr(key)}" data-draft-url="${attr(url)}" data-draft-title="${attr(title)}" autocomplete="off"`;
/** Empty when the form is opened; the draft's id when the form comes back with a mistake. */
const draftInput = draft => `<input type="hidden" name="draft" value="${attr(draft)}">`;

/** A picture from a file, the clipboard or dropped on the block: /panel.js sends it to the panel and fills in its address. */
const pictureTools = `<p class="picture-tools" data-picture-tools hidden>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
              <button type="button" class="secondary" data-pick>Вибрати файл…</button>
              <button type="button" class="secondary" data-paste>Вставити з буфера</button>
              <span class="muted" role="status">або Ctrl+V чи перетягніть зображення сюди</span></p>`;

/**
 * A block of a form, folded or open; `state` says in a word what a folded one holds. The rarely filled ones start
 * folded, and all open when the form comes back with a mistake. /panel.js remembers what the person folds by hand.
 */
const block = (id, title, body, { open = true, state = '' } = {}) => `<details class="box" data-block="${id}"${open ? ' open' : ''}>
        <summary><h2>${title}</h2><span class="muted" data-state>${escapeHtml(state)}</span></summary>
        ${body}
      </details>`;

/** The list of channels with a search and the moderator's views. */
export function listPage(channels, { query = '', view = 'all', notice = '', suspects = new Map(), stored = null } = {}) {
  // Known only after the first npm run covers:upload on this computer.
  const unstored = channel => Boolean(stored && coverKey(channel) && !stored.has(coverKey(channel)));
  const views = { ...listViews, ...(stored ? { unstored: { label: 'Обкладинку ще не викладено', test: unstored } } : {}), suspects: { label: 'Перевірити посилання', test: channel => channel.links.some(link => !link.inactive && suspects.has(link.url)) || suspects.has(channel.commissionsUrl) } };
  const words = query.toLocaleLowerCase('uk').split(/\s+/).filter(Boolean);
  const current = Object.hasOwn(views, view) ? view : 'all';
  const haystack = channel => [channel.name, ...(channel.aliases ?? []), channel.slug, ...channel.categories, channel.comment,
    ...channel.tags, ...channel.links.map(link => link.url)].join(' ').toLocaleLowerCase('uk');
  const shown = channels
    .filter(views[current].test)
    .filter(channel => words.every(word => haystack(channel).includes(word)))
    .toSorted((a, b) => a.name.localeCompare(b.name, 'uk'));
  const options = Object.entries(views).map(([key, { label, test }]) =>
    `<option value="${key}"${key === current ? ' selected' : ''}>${escapeHtml(label)} (${channels.filter(test).length})</option>`).join('');
  const rows = shown.map(channel => `<tr>
      <td><a href="/channel?id=${encodeURIComponent(channel.id)}">${escapeHtml(channel.name)}</a>${
        channel.verified ? '' : ' <span class="badge bad">не перевірено</span>'}${channel.inRussian ? ' <span class="badge bad">російською</span>' : ''}${silentBadge(channel)}</td>
      <td>${escapeHtml(channel.categories.join(', ') || '—')}</td>
      <td>${escapeHtml(channel.level ? levelLabels[channel.level] : '—')}</td>
      <td>${channel.tags.length ? escapeHtml(channel.tags.join(', ')) : '<span class="muted">—</span>'}</td>
      <td class="muted">${escapeHtml(formatDate(channel.updatedAt) ?? '—')}</td>
    </tr>`).join('');
  return layout('Проєкти', `
    <h1>Проєкти</h1>
    <p class="muted">Зміни одразу записуються в <code>src/data/channels.json</code> і проходять ту саму перевірку, що й збірка. Комітьте їх, як звичайно.</p>
    ${noticeBlock(notice)}
    ${channels.some(unstored) ? `<p class="muted"><a href="/?show=unstored">Обкладинок, яких ще немає в сховищі: ${channels.filter(unstored).length}</a>. До злиття в main виконайте <code>npm run covers:upload</code>, інакше на сайті буде літера.</p>` : ''}
    <div data-drafts="channel"></div>
    <form class="filters" method="get" action="/">
      <label class="field"><span>Пошук</span><input type="search" name="q" value="${attr(query)}" placeholder="Назва, адреса, тег…"></label>
      <label class="field"><span>Показати</span><select name="show">${options}</select></label>
      <button type="submit" class="secondary">Знайти</button>
    </form>
    <p class="muted">Знайдено: ${shown.length} із ${channels.length}</p>
    <table>
      <thead><tr><th>Назва</th><th>Категорії</th><th>Рівень</th><th>Теги</th><th>Оновлено</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="5" class="muted">Нічого не знайдено.</td></tr>'}</tbody>
    </table>`);
}

export const field = (label, name, value, { hint = '', type = 'text', list = '', extra = '' } = {}) => `
  <label class="field"><span>${escapeHtml(label)}</span><input type="${type}" name="${name}" value="${attr(value)}"${
    list ? ` list="${list}"` : ''}${extra}>${hint ? `<span class="hint">${escapeHtml(hint)}</span>` : ''}</label>`;

function linkRow(link, index, { withLevel = true } = {}) {
  // The platform and the caption as the site shows them; the panel script fills both in from a pasted address.
  const platforms = ['<option value="">За адресою</option>',
    ...platformList().map(({ key, name }) => `<option value="${key}"${key === link?.platform ? ' selected' : ''}>${escapeHtml(name)}</option>`)].join('');
  const roles = ['<option value="">Вміст</option>', ...Object.entries(linkRoles).map(([key, name]) =>
    `<option value="${key}" title="${attr(linkRoleDescriptions[key])}"${key === link?.role ? ' selected' : ''}>${escapeHtml(name)}</option>`)].join('');
  const resourceLevels = ['<option value="">Як у проєкту</option>', ...levelOrder.map(key =>
    `<option value="${key}" title="${attr(levelDescriptions[key])}"${key === link?.level ? ' selected' : ''}>${escapeHtml(levelLabels[key])}</option>`)].join('');
  const at = name => `link.${index}.${name}`;
  return `<tr data-link>
    <td><select name="${at('platform')}" aria-label="Платформа">${platforms}</select></td>
    <td><input type="url" name="${at('url')}" value="${attr(link?.url)}" placeholder="https://…" aria-label="Адреса">
      <label class="mark" title="${attr(privateLinkNote)}"><input type="checkbox" name="${at('private')}" value="1"${checked(link?.private)}> приватний</label>
      ${withLevel ? `<label class="mark youtube-only" title="${attr(skipVideosNote)}"><input type="checkbox" name="${at('skipVideos')}" value="1"${checked(link?.skipVideos)}> не збирати відео</label>` : ''}
      <label class="mark dead"><input type="checkbox" name="${at('inactive')}" value="1"${checked(link?.inactive)}> не працює</label>
      <span class="dead-fields"><input type="date" name="${at('inactiveSince')}" value="${attr(link?.inactive?.since)}" aria-label="Не працює з" title="Відколи; порожньо — від сьогодні">
      <input name="${at('inactiveNote')}" value="${attr(link?.inactive?.note)}" placeholder="Причина" aria-label="Чому не працює"></span></td>
    <td><input name="${at('label')}" value="${attr(link ? link.label ?? platformName(link.platform) : '')}" aria-label="Підпис"></td>
    <td><select name="${at('role')}" aria-label="Роль">${roles}</select></td>
    ${withLevel ? `<td><select name="${at('level')}" aria-label="Рівень ресурсу">${resourceLevels}</select></td>` : ''}
    <td><input name="${at('below')}" value="${attr(link?.subscribers?.below)}" inputmode="numeric" aria-label="Підписників до"></td>
    <td><input name="${at('count')}" value="${attr(link?.subscribers?.count)}" inputmode="numeric" aria-label="Підписників точно"></td>
    <td><input type="date" name="${at('checkedAt')}" value="${attr(link?.subscribers?.checkedAt?.slice(0, 10))}" aria-label="Коли перевірено"></td>
    ${withLevel ? `<td><input type="date" name="${at('lastPost')}" value="${attr(link?.lastPost?.date)}" aria-label="Останній допис" title="Останній допис">
      <input type="date" name="${at('lastPostChecked')}" value="${attr(link?.lastPost?.checkedAt)}" aria-label="Коли перевірено останній допис" title="Коли перевірено; порожньо — сьогодні"></td>` : ''}
  </tr>`;
}

/** One description from a resource: which link, language, when the text was taken, the text. */
function sourceRow(source, index, links) {
  const at = name => `source.${index}.${name}`;
  const known = links.some(link => link.url === source?.url);
  const linkOptions = [
    ...links.map(link => `<option value="${attr(link.url)}"${link.url === source?.url ? ' selected' : ''}>${escapeHtml(`${link.label || platformName(link.platform)} · ${link.url}`)}</option>`),
    // A description of a link that is gone stays visible, so the check can name it.
    ...(source && !known ? [`<option value="${attr(source.url)}" selected>${escapeHtml(`немає серед посилань · ${source.url}`)}</option>`] : []),
  ].join('');
  const languages = [`<option value="">Визначити автоматично</option>`, ...Object.entries(descriptionLanguages).map(([code, label]) =>
    `<option value="${code}"${code === source?.language ? ' selected' : ''}>${escapeHtml(label)}</option>`)].join('');
  return `<div class="source">
    <div class="grid">
      <label class="field"><span>Посилання-джерело</span><select name="${at('url')}">${linkOptions || '<option value="">Спершу збережіть посилання</option>'}</select></label>
      <label class="field"><span>Мова</span><select name="${at('language')}">${languages}</select></label>
      <label class="field"><span>Коли текст узято</span><input type="date" name="${at('observedOn')}" value="${attr(source?.observedOn)}"></label>
    </div>
    <label class="field"><span>Текст</span><textarea name="${at('text')}" rows="${Math.min(14, Math.max(3, String(source?.text ?? '').split('\n').length + 1))}" maxlength="${descriptionLimit}">${escapeHtml(source?.text)}</textarea></label>
  </div>`;
}


/** The links of a project or an author: a table the panel script fills in from pasted addresses. */
function linksSection(recordLinks, { withLevel, suspects = new Map() }) {
  const failing = recordLinks.filter(link => !link.inactive && suspects.has(link.url));
  // Rows are added by the button; only a record without links starts with one.
  const rows = recordLinks.length ? recordLinks : [null];
  const widths = withLevel ? [12, 21, 11, 10, 11, 6, 6, 11, 12] : [14, 30, 14, 13, 8, 8, 13];
  return block('links', 'Посилання', `<p class="hint">Порядок на сайті задає платформа (Telegram, збірки посилань, сайт, соцмережі…), тож рядки можна заповнювати як завгодно. Платформа й підпис заповнюються самі з адреси; підпис, що збігається з назвою платформи, не зберігається. Роль — лише коли посилання не сам вміст (анонси, спільнота, підтримка, продаж, резерв). «Неофіційний ресурс» — сторінка про проєкт, яку ведуть не його автори (профіль перекладача на читанці, вікі, інший каталог; Danbooru — завжди вона, і лише тег художника: …/posts?tags=імʼя): на сайті вона окремо, а підписників, активність і платформи з неї не беремо. «Приватний» — коли вміст видно лише після схвалення заявки; посилання-запрошення, за яким заходять одразу, приватним не є.${withLevel
          ? ' Рівень — лише коли ресурс мʼякший за проєкт (цензурований YouTube поруч із відвертим Telegram); рівень проєкту — найвідвертіший із його ресурсів.'
          : ' Тут — ресурси, спільні для всіх проєктів автора: особисті акаунти, збірки посилань, Patreon і подібні. Посилання, яке вже є в проєкті цього автора, переходить сюди з проєкту.'} Одна адреса — в одному місці. Щоб прибрати посилання, очистьте адресу. Без файлообмінників, злитого вмісту й російських ресурсів, зокрема серед неофіційних.</p>
        ${failing.length ? `<p class="suspects">Не відкриваються: ${failing.map(link => `${escapeHtml(link.url)} (${escapeHtml(suspects.get(link.url).note)}, з ${escapeHtml(formatDate(suspects.get(link.url).since))})`).join('; ')}. Знайдіть нову адресу або позначте «не працює».</p>` : ''}
        <table class="links" data-rows="link" data-platforms="${attr(JSON.stringify(platformList()))}">
          <colgroup>${widths.map(width => `<col style="width:${width}%">`).join('')}</colgroup>
          <thead><tr><th>Платформа</th><th>Адреса</th><th>Підпис</th><th title="Порожньо — сам вміст">Роль</th>${withLevel
            ? '<th title="Лише коли ресурс мʼякший за проєкт: цензурований YouTube, SFW-акаунт">Рівень</th>' : ''}<th>Підписників до</th><th>Точно</th><th>Перевірено</th>${withLevel
            ? '<th title="Згори — дата останнього допису, знизу — коли її перевірено">Останній допис</th>' : ''}</tr></thead>
          <tbody>${rows.map((link, index) => linkRow(link, index, { withLevel })).join('')}</tbody>
        </table>
        <template data-row="link">${linkRow(null, '__index__', { withLevel })}</template>
        <p><button type="button" class="secondary" data-add="link" hidden>Додати рядок</button></p>`, { state: `${recordLinks.length || 'немає'}` });
}

/** The catalog's own description and those from the record's resources, as tabs on the site. */
function descriptionsSection(record, { whose, open }) {
  const sources = record.sourceDescriptions ?? [];
  const state = [record.description && 'власний', sources.length && `з ресурсів: ${sources.length}`].filter(Boolean).join(', ') || 'немає';
  return block('descriptions', 'Описи', `<p class="hint">На сторінці ${whose} описи стоять вкладками, як у KKHUI: спершу опис каталогу, далі тексти з ресурсів ${whose}. Абзаци — через порожній рядок; рядки з «-», «•» чи «1.» стають списком. До ${descriptionLimit} знаків кожен.</p>
        <label class="field"><span>Опис каталогу — власний текст про ${whose === 'проєкту' ? 'проєкт' : 'автора'}</span><textarea name="description" rows="6" maxlength="${descriptionLimit}">${escapeHtml(record.description)}</textarea></label>
        <h3 class="subhead">Описи з ресурсів ${whose}</h3>
        <p class="hint">Текст, узятий із власного ресурсу ${whose} (опис Telegram-каналу, «About» на Patreon тощо). Щоб прибрати опис, очистьте його текст. Мову без вибору визначить панель; російські тексти на сайті не показуються.</p>
        <div data-rows="source">${sources.map((source, index) => sourceRow(source, index, record.links)).join('')}</div>
        <template data-row="source">${sourceRow(null, '__index__', record.links)}</template>
        <p><button type="button" class="secondary" data-add="source" hidden>Додати опис з ресурсу</button></p>`, { open, state });
}

const choiceList = (name, values, labels, selected, titles = {}) => values.map(value =>
  `<label${titles[value] ? ` title="${attr(titles[value])}"` : ''}><input type="checkbox" name="${name}" value="${value}"${checked(selected.includes(value))}> ${escapeHtml(labels[value])}</label>`).join('');
const radioList = (name, entries, selected) => entries.map(([value, label, title]) =>
  `<label${title ? ` title="${attr(title)}"` : ''}><input type="radio" name="${name}" value="${value}"${checked(value === (selected ?? ''))}> ${escapeHtml(label)}</label>`).join('');

/**
 * A checkbox of the classification: as stored, or chosen and locked when a category means it (`from` names the
 * category). `data-explicit` keeps the stored choice for /panel.js to put back when the category is unticked.
 */
const axisBox = (name, value, label, { stored, from, title }) =>
  `<label${title ? ` title="${attr(title)}"` : ''}${from ? ` data-from="${attr(from)}"` : ''}><input type="checkbox" name="${name}" value="${attr(value)}"${
    checked(stored || Boolean(from))}${from ? ' disabled' : ''} data-explicit="${stored ? '1' : '0'}"> ${escapeHtml(label)}</label>`;

/** One value of an axis. `off`: the axis does not apply (sources of one's own work). */
function axisRadios(name, entries, { stored, off = false }) {
  return `<div class="choices" data-axis="${name}">${entries.map(([option, label, title]) =>
    `<label${title ? ` title="${attr(title)}"` : ''}><input type="radio" name="${name}" value="${attr(option)}"${
      checked(option === (stored ?? ''))}${off ? ' disabled' : ''}> ${escapeHtml(label)}</label>`).join('')}</div>`;
}

/**
 * The form of one project. `channel` is the record or, after a mistake, what was entered; `version` is the fingerprint
 * of the record as it was opened. For a new project `channel` is null. `authors` are all the authors, to choose from.
 * `suggestion` is a visitor's one already put into `channel`: `{ id, words }`.
 * `candidates` are the ids of the candidates a new project is made from, or that the moderator was warned about.
 */
export function editorPage(channel, { token, version = '', tagGroups, known, authors = [], notice = '', error = null, lookup = null, archive = [], candidates = [], suspects = new Map(), draft = '', suggestion = null }) {
  const isNew = !channel?.id;
  const record = channel ?? {
    id: '', slug: '', name: '', authorIds: [], links: [], categories: [], kinds: [], origin: null, sources: null, ai: false, styles: [],
    selfDepicted: false, activities: [], explicitness: null, level: null, depicted: [], interactions: [], tags: [], comment: null, cover: null,
    coverNsfw: false, verified: true, submittedAt: null, updatedAt: null,
  };
  // What the categories mean is shown chosen and locked, with the category beside it (docs/classification.md); locked
  // inputs are not sent, and /panel.js locks and unlocks them as categories are ticked.
  const meant = implied(record.categories);
  const title = isNew ? 'Новий проєкт' : record.name || 'Проєкт';
  // What is rarely filled in is folded, unless a mistake may be in it.
  const rare = Boolean(error);
  const body = `
    <h1>${escapeHtml(title)}</h1>
    <p class="muted">${isNew ? 'Новий запис отримає id з головного посилання, дату додавання й адресу сторінки з назви.'
      : `<a href="${siteBase}/projects/${encodeURIComponent(record.slug)}/" target="_blank" rel="noopener">Сторінка на сайті</a> · ${isPublished(record) ? 'опубліковано' : `не опубліковано${record.inRussian ? ': ведеться російською' : ''}`}`}</p>
    ${noticeBlock(notice)}
    ${errorBlock(error)}
    ${suggestion ? `<section class="box"><h2>Пропозиція відвідувача</h2><p class="hint">${isNew ? 'Те, що в ній є, вже у формі: перевірте, доповніть і додайте проєкт.' : 'Її зміни вже у формі: перевірте, підправте й збережіть.'} <a href="/suggestions">До пропозицій</a></p>${suggestion.words}</section>` : ''}
    ${isNew ? lookupBox({ ...lookup, token, candidates, suggestion }) : ''}
    <form method="post" action="${isNew ? '/new' : '/channel'}" data-editor${isNew
      ? suggestion ? draftForm(`channel:new-${suggestion.id}`, `/new?suggestion=${encodeURIComponent(suggestion.id)}`, record.name || 'Запропонований проєкт') : draftForm('channel:new', '/new', 'Новий проєкт') : draftForm(`channel:${record.id}`, `/channel?id=${encodeURIComponent(record.id)}`, record.name)}>${draftInput(draft)}${isNew ? candidateInputs(candidates) : ''}${suggestionInput(suggestion)}
      <input type="hidden" name="token" value="${attr(token)}">
      ${isNew ? '' : `<input type="hidden" name="id" value="${attr(record.id)}"><input type="hidden" name="version" value="${attr(version || recordVersion(record))}">`}

      ${block('main', 'Основне', `<div class="grid">
          ${field('Назва', 'name', record.name, { extra: ' required' })}
          ${field('Інші назви (через кому)', 'aliases', (record.aliases ?? []).join(', '), { hint: 'Синоніми для пошуку: стара назва, скорочення; транслітерація не потрібна, її знає пошук.' })}
          ${field('Адреса сторінки', 'slug', record.slug, { hint: isNew ? 'Порожньо — з назви.' : 'Зміна ламає старі посилання на сторінку.', extra: ' pattern="[a-z0-9]+(-[a-z0-9]+)*"' })}
        </div>
        <fieldset><legend>Категорії — проєкт показується в кожній; що кожна означає — у підказці</legend><div class="choices">${known.categories.map(category =>
          `<label title="${attr(meaningText(category))}"><input type="checkbox" name="categories" value="${attr(category)}"${checked(record.categories.includes(category))} data-means="${attr(JSON.stringify(categoryMeanings[category] ?? {}))}"> ${escapeHtml(category)}</label>`).join('')}</div></fieldset>
        <p><label><input type="checkbox" name="verified" value="1"${checked(record.verified)}> Перевірено — показувати на сайті</label></p>
        <p><label><input type="checkbox" name="inRussian" value="1"${checked(record.inRussian)}> Ведеться російською — лишити в даних, на сайті не показувати</label></p>
        <fieldset><legend>Не показувати в кутках — коли куток добирає проєкт, а тема не та (напр. YouTube лише про малювання)</legend><div class="choices">${corners.map(corner =>
          `<label><input type="checkbox" name="notInCorners" value="${corner.id}"${checked(record.notInCorners?.includes(corner.id))}> ${escapeHtml(corner.name)}${
            fitsCorner(corner, record, authors) ? ' <span class="muted">добирає</span>' : ''}</label>`).join('')}</div></fieldset>`)}

      ${linksSection(record.links, { withLevel: true, suspects })}

      ${block('content', 'Що публікує й чиє це', `<p class="hint">Те, що означають категорії, позначено й заблоковано: бірюзова плашка з 🔒 і назвою категорії (напр. «Арт» — мальоване, власне); інші значення такої осі притемнено. Окремо воно не зберігається й знімається разом із категорією. Нова категорія з’являється в <code>src/lib/classification.ts</code> разом із тим, що вона означає.</p>
        <fieldset><legend>Вид вмісту</legend><div class="choices">${kinds.map(kind => axisBox('kinds', kind, kindLabels[kind],
          { stored: record.kinds.includes(kind), from: meant.kinds.get(kind), title: kindDescriptions[kind] })).join('')}</div></fieldset>
        <fieldset><legend>Походження — обидва, якщо є і власне, і чуже</legend><div class="choices">${origins.map(origin => axisBox('origin', origin, originLabels[origin],
          { stored: [origin, 'both'].includes(record.origin), from: meant.origins.get(origin), title: originDescriptions[origin] })).join('')}</div></fieldset>
        <fieldset><legend>Джерела — лише для чужого</legend>${axisRadios('sources', [['', 'Не вказано'], ...sourcesValues.map(value => [value, sourcesLabels[value], sourcesDescriptions[value]])],
          { stored: record.sources, off: !classification(record).origins.includes('others') })}</fieldset>
        <fieldset><legend>Стиль — обидва, якщо є і реальне, і стилізоване</legend><div class="choices">${styleValues.map(style => axisBox('styles', style,
          styleLabels[style], { stored: record.styles.includes(style), from: meant.styles.get(style), title: styleDescriptions[style] })).join('')}</div></fieldset>
        <fieldset><legend>Особливості</legend><div class="choices">
          <label title="${attr(traitDescriptions.ai)}"><input type="checkbox" name="ai" value="1"${checked(record.ai)}> ${escapeHtml(traitLabels.ai)}</label>
          ${axisBox('selfDepicted', '1', traitLabels.self, { stored: record.selfDepicted, from: meant.selfDepicted, title: traitDescriptions.self })}
        </div></fieldset>
        <fieldset><legend>Діяльність — що ще робить проєкт</legend><div class="choices">${activities.map(activity => axisBox('activities', activity,
          activityLabels[activity], { stored: record.activities.includes(activity), from: meant.activities.get(activity), title: activityDescriptions[activity] })).join('')}</div>
          <div class="commissions">${field('Умови замовлення — необовʼязково', 'commissionsUrl', record.commissionsUrl, { extra: ' inputmode="url" placeholder="https://…"',
            hint: `Сторінка з умовами й цінами, допис або контакт автора. Чи відкриті замовлення зараз, не відстежуємо: сайт радить уточнити в автора.${suspects.has(record.commissionsUrl) ? ' Не відкривається: знайдіть нову адресу або приберіть.' : ''}` })}</div></fieldset>`)}

      ${block('level', 'Відвертість і хто в кадрі', `<fieldset><legend>Рівень відвертості — що переважає на найвідвертішому ресурсі проєкту</legend><div class="choices" title="${attr(levelNote)}">${radioList('level',
          [['', 'Не визначено'], ...levels.map(level => [level, levelLabels[level], levelDescriptions[level]])], record.level)}</div></fieldset>
        <fieldset><legend>Найвідвертіше — що взагалі трапляється, хай навіть зрідка. Не потрібне за рівнів «Без відвертого» й «Порно»</legend><div class="choices" title="${attr(maxLevelNote)}">${radioList('maxLevel',
          [['', 'Не визначено'], ...maxLevelOrder.map(level => [level, levelLabels[level], levelDescriptions[level]])], record.maxLevel)}</div></fieldset>
        <fieldset><legend>Частка відвертого</legend><div class="choices">${radioList('explicitness',
          [['', 'Не вказано'], ...explicitnessValues.map(value => [value, explicitnessLabels[value], explicitnessDescriptions[value]])], record.explicitness)}</div></fieldset>
        <fieldset><legend>Платний доступ — вміст закрито оплатою; донати, замовлення й мерч не рахуються</legend><div class="choices">${radioList('paywall',
          [['', 'Немає'], ...paywallValues.map(value => [value, paywallLabels[value], paywallDescriptions[value]])], record.paywall)}</div></fieldset>
        <fieldset><legend>У центрі уваги — на кому зосереджено кадр, на еротичному й відвертому; ведучий, який просто розповідає, — це «Автор у кадрі»</legend><p class="hint">Чоловіки поруч із жінками — лише коли сюди прийшов би й той, кому цікаві саме чоловіки. Партнера без обличчя, обрізаного чи такого, якого легко замінити будь-ким, позначає саме «Ч/Ж».</p><div class="choices">${choiceList('depicted', depictedValues, depictedLabels, record.depicted, depictedDescriptions)}</div></fieldset>
        <fieldset><legend>Взаємодії — що відбувається в кадрі</legend>${record.interactions.includes('solo') ? '<p class="hint">«Соло» не каже, чиє воно: виберіть «Жіноче соло», «Чоловіче соло» або обидва. Якщо в центрі уваги лише жінки або лише чоловіки, уточниться саме під час збереження.</p>' : ''}<div class="choices">${choiceList('interactions', interactionValues.filter(value => value !== 'solo' || record.interactions.includes(value)), interactionLabels, record.interactions, interactionDescriptions)}</div></fieldset>`)}

      ${block('tags', 'Теги', `<p class="hint">Що означає кожен тег — у підказці й у <a href="${siteBase}/guide/#tags" target="_blank" rel="noopener">довіднику</a>. Новий тег спершу додають із поясненням у групу в <code>src/data/tags.json</code>.</p>
        ${tagGroups.map(group => `<fieldset><legend>${escapeHtml(group.label)}</legend><div class="choices">${group.tags.map(tag =>
          axisBox('tags', tag, tag, { stored: record.tags.includes(tag), from: meant.tags.get(tag), title: group.descriptions?.[tag] })).join('')}</div></fieldset>`).join('')}`, { state: record.tags.join(', ') || 'немає' })}

      ${block('cover', 'Обкладинка', `<div class="cover" data-picture="cover"${lookup?.noPicture && !record.cover ? ` data-missing="${attr(lookup.noPicture)}"` : ''}>
          <img${record.cover ? ` src="${attr(record.cover)}"` : ' hidden'} alt="" referrerpolicy="no-referrer" data-preview>
          <div style="flex:1">
            ${field('Зображення — адреса https або /covers/… (збережене панеллю)', 'cover', record.cover, { extra: ' pattern="(https://.+|/covers/.+)"' })}
            ${pictureTools}
            <p><label><input type="checkbox" name="coverNsfw" value="1"${checked(record.coverNsfw)}> NSFW — саме це зображення відверте</label></p>
            <p class="hint">На сайті воно показується; позначка потрібна, щоб за потреби приховати всі такі разом. Нове зображення — нова позначка. Без зображення — аватар відвертий, але його ще не додано.</p>
          </div>
        </div>
        ${isNew ? '' : archiveBlock(record, archive)}`, { open: rare || !record.cover, state: record.cover ? record.coverNsfw ? 'є, NSFW' : 'є' : record.coverNsfw ? 'немає, аватар NSFW' : 'немає' })}

      ${descriptionsSection(record, { whose: 'проєкту', open: rare })}

      ${block('comment', 'Коментар', `<label class="field"><span>Коментар — те, що не лягло в теги й інші поля</span><textarea name="comment" rows="4">${escapeHtml(record.comment)}</textarea></label>`, { open: rare, state: record.comment ? 'є' : 'немає' })}

      ${block('authors', 'Автори', `${authorsFieldset(record, authors, isNew)}`, { open: rare, state: record.authorIds.map(id => authors.find(author => author.id === id)?.name ?? id).join(', ') || 'немає' })}

      ${block('activity', 'Активність', `<p class="hint">${activityHint(record)}</p>
        <p><label><input type="checkbox" name="inactive" value="1"${checked(record.inactive)}> Проєкт неактивний</label></p>
        <div class="grid">
          ${field('Неактивний з', 'inactiveSince', record.inactive?.since?.slice(0, 10), { type: 'date', hint: 'За останньою активністю; порожньо — сьогоднішня дата.' })}
          ${field('Опис', 'inactiveNote', record.inactive?.note)}
        </div>`, { open: rare, state: activityStateLabels[projectActivity(record).state] })}

      ${isNew ? '' : `<p class="muted">id ${escapeHtml(record.id)} · додано ${escapeHtml(formatDate(record.submittedAt) ?? '—')} · запис оновлено ${escapeHtml(formatDate(record.updatedAt) ?? '—')}. Дата оновлення ставиться сама, якщо щось змінилося.</p>`}
      <div class="actions"><button type="submit">${isNew ? 'Додати проєкт' : 'Зберегти'}</button>${isNew && !candidates.length
        ? '<button type="submit" class="secondary" formaction="/candidates/keep" title="Лише назва, посилання й коментар як нотатка: на сайті не показується">Відкласти в кандидати</button>' : ''}<a href="/">До списку</a></div>
    </form>
    ${isNew ? '' : `<p class="danger"><a href="/delete?id=${encodeURIComponent(record.id)}">Видалити проєкт…</a> <span class="muted">— з підтвердженням; посилання можна перенести в інший проєкт.</span></p>`}`;
  return layout(title, body);
}

/**
 * The project's avatars from the archive of Telegram (npm run avatars:telegram, scripts/lib/avatar-archive.mjs). Each
 * button submits the whole form to /archive/use: what was changed in it is saved too, with the picture as the cover.
 */
function archiveBlock(record, archive) {
  if (!archive.length) return '';
  const several = new Set(archive.map(choice => choice.page)).size > 1;
  return `<div class="archive">
          <h3>Аватари з архіву Telegram</h3>
          <p class="hint">Зібрані <code>npm run avatars:telegram</code>. «Взяти обкладинкою» копіює файл у <code>public/covers/</code> і зберігає форму разом з іншими змінами; «Взяти, NSFW» — те саме для відвертого зображення, з позначкою.</p>
          <div class="archive-grid">${archive.map(choice => {
    const taken = record.cover === `/covers/${choice.file}`;
    const when = choice.current ? 'поточний' : `був до ${choice.lastSeen}`;
    return `<figure${taken ? ' class="taken"' : ''}>
              <img src="/archive/${encodeURIComponent(choice.file)}" alt="" loading="lazy">
              <figcaption>${escapeHtml(several ? `${choice.page.replace('https://', '')} · ${when}` : when)}</figcaption>
              ${taken ? '<span class="muted">Це обкладинка</span>'
      : `<button type="submit" formaction="/archive/use" name="archiveFile" value="${attr(choice.file)}">Взяти обкладинкою</button>
              <button type="submit" class="secondary" formaction="/archive/use" name="archiveNsfwFile" value="${attr(choice.file)}">Взяти, NSFW</button>`}
            </figure>`;
  }).join('')}</div>
        </div>`;
}

const suggestionInput = suggestion => (suggestion ? `<input type="hidden" name="suggestion" value="${attr(suggestion.id)}">` : '');
const candidateInputs = ids => ids.map(id => `<input type="hidden" name="candidate" value="${attr(id)}">`).join('');

/**
 * Filling a new project in from one address (scripts/lib/project-lookup.mjs): `lookup` is what was entered and what
 * could not be filled in. A form of its own, beside the project's form, so the draft is only shown and not saved.
 */
function lookupBox(lookup) {
  return `<form method="post" action="/lookup" class="box">
      <input type="hidden" name="token" value="${attr(lookup?.token)}">${candidateInputs(lookup?.candidates ?? [])}${suggestionInput(lookup?.suggestion)}
      <h2>Заповнити з Telegram чи YouTube</h2>
      <p class="hint">Адреса каналу чи групи: назва, посилання з кількістю підписників, опис, дата останнього допису (Telegram) і аватар (зберігається в <code>public/covers/</code>). Решту — категорії, рівень, теги — вкажіть самі; нічого не записується, доки не натиснете «Додати проєкт».</p>
      <div style="display:flex; gap:10px; align-items:flex-end">
        <label class="field" style="flex:1"><span>Адреса каналу</span><input name="url" value="${attr(lookup?.url)}" placeholder="https://t.me/назва" required></label>
        <button type="submit">Заповнити</button>
      </div>
      ${lookup?.notes?.length ? `<ul class="hint">${lookup.notes.map(note => `<li>${escapeHtml(note)}</li>`).join('')}</ul>` : ''}
    </form>`;
}

/** The authors of a project: those attached (untick to detach), one more to add, and the ways to make an author. */
function authorsFieldset(record, authors, isNew) {
  const attached = (record.authorIds ?? []).map(id => authors.find(author => author.id === id) ?? { id, name: id });
  const others = authors.filter(author => !attached.some(item => item.id === author.id)).toSorted((a, b) => a.name.localeCompare(b.name, 'uk'));
  return `<fieldset><legend>Автори — коли в людини кілька проєктів або спільні ресурси (Patreon, збірка посилань)</legend>
          <div class="choices">${attached.map(author => `<label><input type="checkbox" name="authorIds" value="${attr(author.id)}" checked> <a href="/author?id=${encodeURIComponent(author.id)}">${escapeHtml(author.name)}</a></label>`).join('')
            || '<span class="muted">Без окремого автора.</span>'}</div>
          ${others.length ? `<label class="field" style="margin-top:8px"><span>Додати автора</span><select name="authorAdd"><option value="">—</option>${
            others.map(author => `<option value="${attr(author.id)}">${escapeHtml(author.name)}</option>`).join('')}</select></label>` : ''}
          ${isNew ? '' : `<p class="hint"><a href="/authors/new?from=${encodeURIComponent(record.id)}">Створити автора з цього проєкту</a> — спільні посилання перейдуть до автора · <a href="/split?id=${encodeURIComponent(record.id)}">Винести частину посилань в окремий проєкт</a> · <a href="/materials?project=${encodeURIComponent(record.id)}">Матеріали</a> (відео, девлоґи, огляди)</p>`}
        </fieldset>`;
}

/** The list of authors with their projects. */
export function authorListPage(authors, channels, { notice = '' } = {}) {
  const rows = authors.toSorted((a, b) => a.name.localeCompare(b.name, 'uk')).map(author => {
    const projects = authorProjects(author, channels);
    return `<tr>
      <td><a href="/author?id=${encodeURIComponent(author.id)}">${escapeHtml(author.name)}</a>${author.aliases.length ? ` <span class="muted">${escapeHtml(author.aliases.join(', '))}</span>` : ''}</td>
      <td>${escapeHtml(authorTypes[author.type] ?? author.type)}</td>
      <td>${projects.map(project => `<a href="/channel?id=${encodeURIComponent(project.id)}">${escapeHtml(project.name)}</a>`).join(', ') || '<span class="muted">—</span>'}</td>
      <td>${author.links.length}</td>
      <td class="muted">${escapeHtml(formatDate(author.updatedAt) ?? '—')}</td>
    </tr>`;
  }).join('');
  return layout('Автори', `
    <h1>Автори</h1>
    <p class="muted">Автор — людина, група чи студія з кількома проєктами або спільними ресурсами (<code>src/data/authors.json</code>). На сайті авторів поки не видно. Автора найзручніше створити з проєкту: «Створити автора з цього проєкту» у формі проєкту.</p>
    ${noticeBlock(notice)}
    <div data-drafts="author"></div>
    ${authors.length ? `<table><thead><tr><th>Імʼя</th><th>Тип</th><th>Проєкти</th><th>Посилань</th><th>Оновлено</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<p>Авторів ще немає.</p>'}
    <p><a class="button" href="/authors/new">Додати автора</a></p>`);
}

/**
 * The form of one author. `from` is the project an author is being made from: its name and shared links (hubs,
 * support, sales) are offered, and the links kept in the form move from the project to the author.
 */
export function authorPage(author, { token, version = '', channels, from = null, notice = '', error = null, suspects, draft = '' }) {
  const isNew = !author?.id;
  const record = author ?? {
    ...emptyAuthor(),
    name: from?.name ?? '',
    // The project's cover is usually the person's own picture (an NSFW project has a placeholder and no cover).
    avatar: from?.cover ?? null,
    links: from ? sharedLinks(from.links).map(({ level, ...link }) => link) : [],
  };
  const projects = isNew ? [] : authorProjects(record, channels);
  const title = isNew ? (from ? `Новий автор з проєкту «${from.name}»` : 'Новий автор') : record.name || 'Автор';
  const typeChoices = Object.entries(authorTypes).map(([value, label]) => [value, label]);
  const body = `
    <h1>${escapeHtml(title)}</h1>
    ${from ? `<p class="hint">Автора буде приєднано до проєкту «${escapeHtml(from.name)}». Посилання, які лишаться в таблиці нижче, перейдуть із проєкту до автора разом з їхніми описами; приберіть ті, що належать саме проєкту. Patreon і подібні за замовчуванням належать автору.</p>` : ''}
    ${noticeBlock(notice)}
    ${errorBlock(error)}
    <form method="post" action="${isNew ? '/authors/new' : '/author'}" data-editor${isNew
      ? draftForm(`author:new${from ? `:${from.id}` : ''}`, `/authors/new${from ? `?from=${encodeURIComponent(from.id)}` : ''}`, 'Новий автор')
      : draftForm(`author:${record.id}`, `/author?id=${encodeURIComponent(record.id)}`, record.name)}>${draftInput(draft)}
      <input type="hidden" name="token" value="${attr(token)}">
      ${from ? `<input type="hidden" name="from" value="${attr(from.id)}">` : ''}
      ${isNew ? '' : `<input type="hidden" name="id" value="${attr(record.id)}"><input type="hidden" name="version" value="${attr(version || recordVersion(record))}">`}

      ${block('main', 'Основне', `<div class="grid">
          ${field('Імʼя', 'name', record.name, { extra: ' required' })}
          ${field('Адреса сторінки', 'slug', record.slug, { hint: isNew ? 'Порожньо — з імені.' : 'Для майбутньої сторінки автора.', extra: ' pattern="[a-z0-9]+(-[a-z0-9]+)*"' })}
          ${field('Інші імена (через кому)', 'aliases', record.aliases.join(', '))}
          ${field('Сторінка розробника в KKHUI (slug)', 'kkhuiDeveloper', record.kkhuiDeveloper, { hint: 'Напр. sphenodaile: npm run sync:kkhui додасть авторові ресурси, імена й аватар розробника, яких у нас ще немає.' })}
          <div data-picture="avatar">${field('Аватар — адреса https або /covers/…', 'avatar', record.avatar, { extra: ' pattern="(https://.+|/covers/.+)"' })}
            ${pictureTools}</div>
        </div>
        <fieldset><legend>Хто це</legend><div class="choices">${radioList('type', typeChoices, record.type)}</div></fieldset>`)}

      ${linksSection(record.links, { withLevel: false, suspects })}

      ${descriptionsSection(record, { whose: 'автора', open: Boolean(error) })}

      ${isNew ? '' : `<section class="box">
        <h2>Проєкти автора</h2>
        ${projects.length ? `<ul>${projects.map(project => `<li><a href="/channel?id=${encodeURIComponent(project.id)}">${escapeHtml(project.name)}</a></li>`).join('')}</ul>` : '<p class="muted">Жодного проєкту.</p>'}
        <p class="hint">Проєкт додають до автора у формі проєкту («Додати автора»).</p>
      </section>
      <p class="muted">id ${escapeHtml(record.id)} · додано ${escapeHtml(formatDate(record.createdAt) ?? '—')} · запис оновлено ${escapeHtml(formatDate(record.updatedAt) ?? '—')}.</p>`}
      <div class="actions"><button type="submit">${isNew ? 'Додати автора' : 'Зберегти'}</button><a href="/authors">До списку</a></div>
    </form>
    ${isNew || projects.length ? '' : `<form method="post" action="/author/delete" class="danger">
      <input type="hidden" name="token" value="${attr(token)}"><input type="hidden" name="id" value="${attr(record.id)}"><input type="hidden" name="version" value="${attr(version || recordVersion(record))}">
      <button type="submit" class="secondary">Видалити автора</button> <span class="muted">Можна, лише коли автор не має проєктів.</span>
    </form>`}`;
  return layout(title, body);
}

/** «Винести в окремий проєкт»: which links leave the project for a new one, and its name. */
export function splitPage(channel, { token, version = '', error = null, entered = null }) {
  const moving = new Set(entered?.getAll('move') ?? []);
  const title = `Винести з «${channel.name}» в окремий проєкт`;
  const body = `
    <h1>${escapeHtml(title)}</h1>
    <p class="hint">Позначені посилання разом з їхніми описами стануть новим проєктом. Він отримає категорії, рівень, теги, авторів та інше від «${escapeHtml(channel.name)}» — виправте їх після розділення. Обкладинку теж буде скопійовано — замініть її, якщо в нового проєкту своя. Власний опис і коментар нового проєкту — порожні. Посилання автора (у формі автора) не змінюються.</p>
    ${errorBlock(error)}
    <form method="post" action="/split" data-editor>
      <input type="hidden" name="token" value="${attr(token)}">
      <input type="hidden" name="id" value="${attr(channel.id)}"><input type="hidden" name="version" value="${attr(version || recordVersion(channel))}">
      <section class="box">
        <h2>Посилання нового проєкту</h2>
        <div class="choices" style="flex-direction:column">${channel.links.map(link => `<label><input type="checkbox" name="move" value="${attr(link.url)}"${checked(moving.has(link.url))}> ${escapeHtml(link.label ?? platformName(link.platform))} · ${escapeHtml(link.url)}</label>`).join('')}</div>
      </section>
      <section class="box">
        <h2>Новий проєкт</h2>
        <div class="grid">
          ${field('Назва', 'name', entered?.get('name') ?? '', { extra: ' required' })}
          ${field('Адреса сторінки', 'slug', entered?.get('slug') ?? '', { hint: 'Порожньо — з назви.', extra: ' pattern="[a-z0-9]+(-[a-z0-9]+)*"' })}
        </div>
      </section>
      <div class="actions"><button type="submit">Винести</button><a href="/channel?id=${encodeURIComponent(channel.id)}">Скасувати</a></div>
    </form>`;
  return layout(title, body);
}

/** Deleting a project: what goes, where its links may go instead, and a confirmation. */
export function deletePage(channel, channels, { token, version = '', error = null, entered = null }) {
  const title = `Видалити «${channel.name}»`;
  const moveTo = entered?.get('moveTo') ?? '';
  // Projects of the same authors first: a project split off by mistake goes back to its own.
  const related = channel.authorIds.length ? channels.filter(item => item !== channel && item.authorIds.some(id => channel.authorIds.includes(id))) : [];
  const others = channels.filter(item => item !== channel && !related.includes(item)).toSorted((a, b) => a.name.localeCompare(b.name, 'uk'));
  const option = item => `<option value="${attr(item.id)}"${item.id === moveTo ? ' selected' : ''}>${escapeHtml(item.name)}</option>`;
  const body = `
    <h1>${escapeHtml(title)}</h1>
    <p class="hint">Запис зникне з <code>src/data/channels.json</code>, а з ним — опис, теги, обкладинка й інше. Відновити його можна лише з Git. Щоб тільки сховати проєкт із сайту, досить зняти «Перевірено» у формі.</p>
    ${errorBlock(error)}
    <form method="post" action="/delete">
      <input type="hidden" name="token" value="${attr(token)}">
      <input type="hidden" name="id" value="${attr(channel.id)}"><input type="hidden" name="version" value="${attr(version || recordVersion(channel))}">
      <section class="box">
        <h2>Посилання</h2>
        <ul>${channel.links.map(link => `<li>${escapeHtml(link.label ?? platformName(link.platform))} · ${escapeHtml(link.url)}</li>`).join('')}</ul>
        <label class="field"><span>Перенести посилання й їхні описи до проєкту</span><select name="moveTo">
          <option value="">— не переносити, видалити разом із проєктом</option>
          ${related.length ? `<optgroup label="Того самого автора">${related.map(option).join('')}</optgroup>` : ''}
          <optgroup label="Усі проєкти">${others.map(option).join('')}</optgroup>
        </select></label>
      </section>
      <p><label><input type="checkbox" name="confirm" value="1" required> Так, видалити «${escapeHtml(channel.name)}»</label></p>
      <div class="actions"><button type="submit">Видалити</button><a href="/channel?id=${encodeURIComponent(channel.id)}">Скасувати</a></div>
    </form>`;
  return layout(title, body);
}

/** The values the forms offer: the categories of src/lib/classification.ts, a closed list. */
export function knownValues() {
  return { categories: categoryOrder };
}

/** What a category means, in words: the hint beside it in the form. */
export function meaningText(category) {
  const meaning = categoryMeanings[category] ?? {};
  const parts = [
    ...(meaning.kinds ?? []).map(kind => kindLabels[kind].toLocaleLowerCase('uk')),
    meaning.origin && originLabels[meaning.origin].toLocaleLowerCase('uk'),
    ...(meaning.styles ?? []).map(style => styleLabels[style].toLocaleLowerCase('uk')),
    meaning.selfDepicted && traitLabels.self.toLocaleLowerCase('uk'),
    ...(meaning.activities ?? []).map(activity => activityLabels[activity].toLocaleLowerCase('uk')),
    ...(meaning.tags ?? []).map(tag => `тема «${tag}»`),
  ].filter(Boolean);
  return [categoryDescriptions[category], parts.length && `Означає: ${parts.join(', ')}`].filter(Boolean).join(' ');
}
