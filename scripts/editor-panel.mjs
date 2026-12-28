// The local editing panel: npm run admin:local → http://127.0.0.1:4311. Edits src/data/channels.json (projects) and
// src/data/authors.json in place with the same checks as the build, sets updatedAt by itself and adds every edit to
// src/data/edit-history.jsonl. Listens only on this computer; every form carries a token made at start, and requests
// from other sites are refused.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createChannel, deleteChannel, EditProblem, emptyChannel, kyivNow, readChannels, recordVersion, replaceChannel, splitChannel, updateChannel, writeChannels, channelFromForm,
  linksFromForm,
} from './lib/channel-editor.mjs';
import { applyAvatars, archiveChoices, archiveDir as defaultArchiveDir, archiveFilePattern, avatarReview, readArchive, readKept, useArchiveAvatar, writeKept } from './lib/avatar-archive.mjs';
import { avatarsPage } from './lib/avatar-pages.mjs';
import { appendHistory, historyEntries, readHistory } from './lib/edit-history.mjs';
import { readStoredCovers, storedCoversFile } from './lib/cover-storage.mjs';
import { coversDir as defaultCoversDir, imageTypeOf, keepImage, maxCoverBytes } from './lib/covers.mjs';
import { lookupChannel } from './lib/project-lookup.mjs';
import { readLinks, withReadings } from './lib/channel-readers.mjs';
import { fetchTelegramPage } from './sync-telegram.mjs';
import { fetchYoutube } from './sync-youtube.mjs';
import { authorFromForm, createAuthor, deleteAuthor, emptyAuthor, readAuthors, updateAuthor } from './lib/author-editor.mjs';
import { authorListPage, authorPage, deletePage, editorPage, knownValues, listPage, splitPage } from './lib/editor-pages.mjs';
import { candidateListPage, candidatePage } from './lib/candidate-pages.mjs';
import {
  candidatesFile as defaultCandidatesFile, createCandidate, deleteCandidate, readCandidates, reviewCandidate, updateCandidate, warnOfCandidate,
  withCandidateLinks, withoutPromoted, writeCandidates,
} from './lib/candidates.mjs';
import { isVideo } from '../src/lib/materials.ts';
import { materialsPage } from './lib/material-pages.mjs';
import {
  addMaterial, materialFromForm, outWithoutProject, readMaterials, readRemoved, restoreMaterial, saveChoices, takeShorts, withOwners, withoutProject, withoutUrl,
} from './lib/materials.mjs';
import { maintenancePage } from './lib/maintenance-page.mjs';
import { addPlanned, readMaintenance, removePlanned } from './lib/maintenance.mjs';
import { suggestionRef } from '../src/lib/community.ts';
import { suggestionListPage, suggestionWords } from './lib/suggestion-pages.mjs';
import {
  decided, projectFromSuggestion, pullSuggestions, readSuggestions, suggestionsFile as defaultSuggestionsFile, suggestionsSource, tellDecisions, withSuggestion, writeSuggestions,
} from './lib/suggestions.mjs';
import { linkReportFile as defaultLinkReportFile, readLinkReport, suspectLinks } from './lib/link-check.mjs';
import { isMain } from './lib/is-main.mjs';

const root = new URL('../', import.meta.url);
const defaults = {
  dataFile: fileURLToPath(new URL('src/data/channels.json', root)),
  tagsFile: fileURLToPath(new URL('src/data/tags.json', root)),
  host: '127.0.0.1',
  port: 4311,
};
const uiScripts = { '/panel.js': new URL('editor-panel-ui.js', import.meta.url), '/drafts.js': new URL('editor-drafts.js', import.meta.url) };
const flagsFont = new URL('../public/fonts/TwemojiCountryFlags.woff2', import.meta.url);
const imageTypes = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
const maxBody = 256 * 1024;

const securityHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  // Covers are previewed from their own hosts (postimg.cc and the like) or from public/covers/ (/covers/…); nothing
  // else leaves the panel.
  'Content-Security-Policy': "default-src 'none'; img-src 'self' https:; style-src 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
};

function send(res, status, body, type = 'text/html; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, ...securityHeaders });
  res.end(body);
}
function redirect(res, location) {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

async function bodyBytes(req, limit, tooLarge) {
  const parts = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > limit) throw new EditProblem(tooLarge, { status: 413 });
    parts.push(chunk);
  }
  return Buffer.concat(parts);
}
const bodyText = async req => (await bodyBytes(req, maxBody, 'Завелика форма.')).toString('utf8');

/** The browser's draft of a form (scripts/editor-drafts.js): its id goes back when the form is saved, or stays in it. */
const draftOf = form => (/^[\w-]{1,64}$/.test(form.get('draft') ?? '') ? form.get('draft') : '');
const savedDraft = form => (draftOf(form) ? { saved: draftOf(form) } : {});

/** One write at a time: two quick saves must not read the same file and overwrite each other. */
function queue() {
  let chain = Promise.resolve();
  return task => {
    const result = chain.then(task);
    chain = result.catch(() => {});
    return result;
  };
}

/** The forms of the candidates: what each does and what it says afterwards. */
const candidateActions = {
  '/candidates': [createCandidate, 'додано до кандидатів.'],
  '/candidates/keep': [createCandidate, 'відкладено в кандидати.'],
  '/candidate': [updateCandidate, 'збережено.'],
  '/candidate/reviewed': [reviewCandidate, 'переглянуто сьогодні.'],
  '/candidate/delete': [deleteCandidate, 'прибрано з кандидатів.'],
};

export function createPanelServer(options = {}) {
  const { dataFile, tagsFile, host } = { ...defaults, ...options };
  // The authors live beside the projects (src/data/authors.json); a test's own data folder has its own.
  const authorsFile = options.authorsFile ?? join(dirname(dataFile), 'authors.json');
  const historyFile = options.historyFile ?? join(dirname(dataFile), 'edit-history.jsonl');
  // Candidates are outside the repository's data: data/candidates.json, not in git.
  const candidatesFile = options.candidatesFile ?? (options.dataFile ? join(dirname(dataFile), 'candidates.json') : defaultCandidatesFile);
  // Visitors' suggestions: data/suggestions.json, not in git either.
  const suggestionsFile = options.suggestionsFile ?? (options.dataFile ? join(dirname(dataFile), 'suggestions.json') : defaultSuggestionsFile);
  const maintenanceFile = options.maintenanceFile ?? join(dirname(dataFile), 'maintenance.json');
  const materialsFile = options.materialsFile ?? join(dirname(dataFile), 'materials.json');
  const removedFile = options.removedFile ?? join(dirname(dataFile), 'materials-removed.json');
  // What npm run check:links found: links to look at.
  const linkReportFile = options.linkReportFile ?? (options.dataFile ? join(dirname(dataFile), 'link-check.json') : defaultLinkReportFile);
  // What npm run covers:upload left in the bucket: covers still to be put there.
  const storedFile = options.storedCoversFile ?? (options.dataFile ? join(dirname(dataFile), 'r2-covers.json') : storedCoversFile);
  const suspects = async () => suspectLinks(await readLinkReport(linkReportFile));
  const token = randomBytes(32).toString('hex');
  const serial = queue();
  const tagGroups = async () => JSON.parse(await readFile(tagsFile, 'utf8'));
  // Where downloaded covers go and how pages, the YouTube API and images are fetched: the tests replace all of them.
  const coversDir = options.coversDir ?? defaultCoversDir;
  const archiveDir = options.archiveDir ?? defaultArchiveDir;
  /** The project's avatars in the archive of Telegram, for its «Обкладинка» section. */
  const archiveOf = async channel => (channel?.id ? archiveChoices(channel, await readArchive(archiveDir)) : []);
  const fetchPage = options.fetchPage ?? (page => fetchTelegramPage(page, { retries: 1 }));
  const fetchJson = options.fetchJson ?? (async url => {
    if (!process.env.YOUTUBE_API_KEY) throw new EditProblem('Для YouTube потрібен ключ — впишіть YOUTUBE_API_KEY у .env і перезапустіть панель (README, «Підписники й описи з YouTube»).');
    return fetchYoutube(url);
  });
  const fetcher = options.fetcher ?? fetch;

  /**
   * Writes what an edit changed, then its history. The history is read first: a file broken by a merge stops the
   * edit before anything is written, so no edit is saved without its entry. `edited`: the records without what was
   * read from the links meanwhile (counts and texts are not edits, as with the sync scripts).
   */
  async function commit(before, after, { now, related, suggestion, edited = after } = {}) {
    await readHistory(historyFile).catch(error => { throw error.broken ? new EditProblem(error.message) : error; });
    const entries = historyEntries(before, edited, {
      ...(suggestion ? { origin: 'community', author: suggestion.author, ref: suggestionRef(suggestion.id) } : { origin: 'editor' }), appliedAt: now, related,
    });
    const materials = await readMaterials(materialsFile);
    if (after.authors && after.authors !== before.authors) await writeChannels(authorsFile, after.authors);
    if (after.channels && after.channels !== before.channels) {
      await writeChannels(dataFile, after.channels);
      const owned = withOwners(materials, after.channels);
      if (owned !== materials) await writeChannels(materialsFile, owned);
    }
    await appendHistory(entries, historyFile);
  }

  /** The suggestion waiting in the queue; decided in another tab, it must not be applied twice. */
  async function waitingSuggestion(id) {
    const suggestions = await readSuggestions(suggestionsFile);
    const suggestion = suggestions.find(item => item.id === id && item.status === 'new');
    if (!suggestion) throw new EditProblem('Цієї пропозиції вже немає в черзі: її опрацьовано.', { status: 409 });
    return { suggestions, suggestion };
  }

  /** A visitor's words beside the form of the project they are about. */
  const besideForm = suggestion => (suggestion ? { id: suggestion.id, words: suggestionWords(suggestion) } : null);

  /** The suggestion of a form that came back with a mistake. */
  const enteredSuggestion = async form => (form.get('suggestion') ? (await readSuggestions(suggestionsFile)).find(item => item.id === form.get('suggestion')) ?? null : null);

  /** The one named by `id` when it is of a new project (`isNew`) or of an edit, as the form asks. */
  async function suggestionFor(id, isNew) {
    if (!id) return {};
    const found = await waitingSuggestion(id);
    if (Boolean(found.suggestion.isNew) !== isNew) throw new EditProblem(isNew ? 'Ця пропозиція — правка наявного проєкту.' : 'Ця пропозиція — про новий проєкт.');
    return found;
  }

  const suggestionsView = async view => suggestionListPage(await readSuggestions(suggestionsFile), await readChannels(dataFile), {
    token, tagGroups: await tagGroups(), authors: await readAuthors(authorsFile), candidates: await readCandidates(candidatesFile), ...view,
  });

  /** New suggestions from the site; what went wrong is said on the page, the queue works without them. */
  async function takeSuggestions() {
    try {
      const source = options.suggestionsSource ?? suggestionsSource();
      const from = source.local ? 'Джерело — локальний сайт (npm run dev).' : `Джерело — ${source.url}.`;
      try {
        const { unclear } = await serial(() => pullSuggestions(suggestionsFile, source, { fetcher }));
        const notices = unclear ? [`Незрозумілих цій панелі пропозицій: ${unclear}. Вони лишилися на сайті: оновіть код і перезапустіть панель.`] : [];
        await serial(() => tellDecisions(suggestionsFile, source, { fetcher })).catch(error => notices.push(`Сайт ще не знає останніх рішень: ${error.message}.`));
        return { source: from, notice: notices.join(' ') };
      } catch (error) {
        if (error instanceof EditProblem) throw error;
        return { source: from, notice: source.local ? 'Локальний сайт не запущено, тож нових пропозицій не забрано.' : `Не вдалося забрати нові пропозиції: ${error.message}.` };
      }
    } catch (error) {
      if (!(error instanceof EditProblem)) throw error;
      return { error };
    }
  }

  /** What the links an edit adds say of themselves; read before the queue of writes, not to hold it. */
  async function suggestedReadings(id) {
    const suggestion = (await readSuggestions(suggestionsFile)).find(item => item.id === id && item.status === 'new');
    const channel = suggestion && (await readChannels(dataFile)).find(item => item.id === suggestion.projectId);
    return channel ? readLinks(suggestion.changes.links?.added ?? [], { except: channel.links, fetchPage, fetchJson }) : [];
  }

  /** «Прийняти», «Опрацьовано», «Відхилити», «Повернути в чергу»; returns what to say. */
  async function decideSuggestion(form, readings = []) {
    const [id, decision, now] = [form.get('id'), form.get('decision'), kyivNow()];
    if (decision === 'restore') {
      await writeSuggestions(suggestionsFile, decided(await readSuggestions(suggestionsFile), id, 'new'));
      return 'Пропозицію повернуто в чергу.';
    }
    const { suggestions, suggestion } = await waitingSuggestion(id);
    const said = [];
    if (decision === 'accept') {
      if (suggestion.isNew) throw new EditProblem('Новий проєкт додається з форми: натисніть «Заповнити…».');
      const channels = await readChannels(dataFile);
      const index = channels.findIndex(channel => channel.id === suggestion.projectId);
      if (index < 0) throw new EditProblem('Цього проєкту в каталозі вже немає.', { status: 404 });
      if (form.get('version') !== recordVersion(channels[index])) throw new EditProblem('Проєкт тим часом змінився. Перегляньте пропозицію ще раз: нижче — уже з новими даними.', { status: 409 });
      const rules = { tagGroups: await tagGroups(), authors: await readAuthors(authorsFile), now };
      const result = replaceChannel(channels, index, withSuggestion(channels[index], suggestion, rules), rules);
      if (result.changed) {
        const { channel, read, notes } = withReadings(result.channel, readings, { today: now.slice(0, 10) });
        const { list } = replaceChannel(result.list, index, channel, rules);
        await commit({ channels }, { channels: list }, { now, suggestion, edited: { channels: result.list } });
        if (read.length) said.push(`Дані нових посилань підтягнуто: ${read.join(', ')}.`);
        said.push(...notes.map(note => `${note.replace(/\.$/, '')}.`));
      }
    } else if (!['reject', 'done'].includes(decision)) throw new EditProblem('Невідома дія.');
    await writeSuggestions(suggestionsFile, decided(suggestions, id, decision === 'reject' ? 'rejected' : 'accepted', now));
    return [{ accept: 'Пропозицію прийнято, проєкт змінено.', done: 'Позначено опрацьованою.', reject: 'Пропозицію відхилено.' }[decision], ...said].join(' ');
  }

  /** Both files of materials, each written only when it changed; what is taken out is written down first. */
  const writeMaterials = async (before, after) => {
    if (JSON.stringify(before.out) !== JSON.stringify(after.out)) await writeChannels(removedFile, after.out);
    if (after.materials !== before.materials) await writeChannels(materialsFile, after.materials);
  };
  const readAllMaterials = async () => ({ materials: await readMaterials(materialsFile), out: await readRemoved(removedFile) });
  const materialsView = async options => materialsPage(await readMaterials(materialsFile), await readChannels(dataFile), { token, out: await readRemoved(removedFile), tagGroups: await tagGroups(), ...options });

  const candidatesView = async options => candidateListPage(await readCandidates(candidatesFile), {
    token, channels: await readChannels(dataFile), authors: await readAuthors(authorsFile), ...options,
  });

  const contentType = req => String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  function ownPage(req, origin) {
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin') return false;
    // With «Referrer-Policy: no-referrer» the browser sends «Origin: null» for the panel's own forms.
    const from = req.headers.origin;
    return !from || from === origin || (from === 'null' && site === 'same-origin');
  }
  /** Only the panel's own forms: same origin, the form's content type and the token of this run. */
  function formAllowed(req, form, origin) {
    if (contentType(req) !== 'application/x-www-form-urlencoded' || !ownPage(req, origin)) return false;
    return form.getAll('token').length === 1 && form.get('token') === token;
  }

  const server = createServer(async (req, res) => {
    // The address the panel listens on; another Host is someone else's page reaching it by DNS rebinding.
    const origin = `http://${host}:${server.address().port}`;
    if (req.headers.host !== `${host}:${server.address().port}`) return send(res, 403, 'Доступ заборонено.', 'text/plain; charset=utf-8');
    const url = new URL(req.url ?? '/', origin);
    let form = null;
    try {
      if (req.method === 'GET' && Object.hasOwn(uiScripts, url.pathname)) {
        return send(res, 200, await readFile(uiScripts[url.pathname], 'utf8'), 'text/javascript; charset=utf-8');
      }
      if (req.method === 'GET' && url.pathname.startsWith('/covers/')) {
        // Only the panel's own downloaded covers, by their plain file names: no other path of the disk.
        const name = /^\/covers\/([a-z0-9][a-z0-9_-]*\.(jpg|png|webp|gif))$/.exec(url.pathname);
        if (!name) return send(res, 404, 'Зображення немає.', 'text/plain; charset=utf-8');
        const bytes = await readFile(join(coversDir, name[1])).catch(() => null);
        if (!bytes) return send(res, 404, 'Зображення немає.', 'text/plain; charset=utf-8');
        return send(res, 200, bytes, imageTypes[name[2]]);
      }
      if (req.method === 'GET' && url.pathname === '/fonts/flags.woff2') return send(res, 200, await readFile(flagsFont), 'font/woff2');
      if (req.method === 'GET' && url.pathname.startsWith('/archive/')) {
        // Only pictures of the archive, by their plain file names.
        const name = url.pathname.slice('/archive/'.length);
        const match = archiveFilePattern.exec(name);
        const bytes = match ? await readFile(join(archiveDir, name)).catch(() => null) : null;
        if (!bytes) return send(res, 404, 'Зображення немає.', 'text/plain; charset=utf-8');
        return send(res, 200, bytes, imageTypes[match[1]]);
      }
      if (req.method === 'POST' && url.pathname === '/covers') {
        // A picture given in the form: the bytes themselves, the token in a header. Only the file is kept; the record
        // gets its address when the form is saved.
        const answer = (status, body) => send(res, status, JSON.stringify(body), 'application/json; charset=utf-8');
        if (!contentType(req).startsWith('image/') || !ownPage(req, origin) || req.headers['x-panel-token'] !== token)
          return answer(403, { error: 'Запит відхилено: відкрийте форму в панелі ще раз.' });
        try {
          const bytes = await bodyBytes(req, maxCoverBytes, 'Зображення завелике (понад 5 МБ).');
          if (!imageTypeOf(bytes)) throw new EditProblem('Це не зображення JPEG, PNG, WebP чи GIF.');
          return answer(200, { cover: `/covers/${await keepImage(bytes, { name: url.searchParams.get('name'), dir: coversDir })}` });
        } catch (error) {
          if (!(error instanceof EditProblem)) throw error;
          return answer(error.status, { error: error.message });
        }
      }
      if (req.method === 'POST' && url.pathname === '/archive/use') {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const outcome = await serial(async () => {
          const channels = await readChannels(dataFile);
          const original = channels.find(item => item.id === form.get('id'));
          if (!original) throw new EditProblem('Проєкт не знайдено: можливо, його вже видалили з файла.', { status: 404 });
          const used = await useArchiveAvatar(form, original, { archive: await readArchive(archiveDir), dir: archiveDir, coversDir });
          const now = kyivNow();
          const result = updateChannel(channels, used.form, { tagGroups: await tagGroups(), authors: await readAuthors(authorsFile), now });
          if (result.changed) await commit({ channels }, { channels: result.list }, { now });
          return { ...result, nsfw: used.nsfw };
        });
        const notice = `Обкладинку взято з архіву Telegram${outcome.nsfw ? ' з позначкою NSFW' : ''}. Збережено.`;
        return redirect(res, `/channel?${new URLSearchParams({ id: outcome.channel.id, notice, ...savedDraft(form) })}`);
      }
      if (req.method === 'POST' && url.pathname === '/lookup') {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const [channels, authors, candidates] = [await readChannels(dataFile), await readAuthors(authorsFile), await readCandidates(candidatesFile)];
        const confirmed = form.getAll('candidate');
        const { suggestion } = await suggestionFor(form.get('suggestion'), true);
        const today = kyivNow().slice(0, 10);
        const { draft, notes, noPicture, source } = await lookupChannel(form.get('url') ?? '', {
          channels, authors, candidates, confirmed, fetchPage, fetchJson, fetcher, coversDir, today,
        });
        const read = candidates.filter(item => confirmed.includes(item.id)).reduce(withCandidateLinks, draft);
        const filled = suggestion ? projectFromSuggestion(suggestion, { tagGroups: await tagGroups(), base: read, channels }) : read;
        // The other links of a candidate or a suggestion say their own numbers and descriptions.
        const others = withReadings(filled, await readLinks(filled.links, { except: draft.links, fetchPage, fetchJson }), { today });
        return send(res, 200, editorPage(others.channel, {
          token, tagGroups: await tagGroups(), known: knownValues(channels), authors,
          notice: `${source ? `Заповнено з ${source}. ` : ''}Перевірте назву, вкажіть категорії, рівень і теги — і додайте проєкт.`,
          lookup: { url: form.get('url'), notes: [...notes, ...others.notes], noPicture }, candidates: confirmed, suggestion: besideForm(suggestion),
        }));
      }
      if (req.method === 'GET' && url.pathname === '/') {
        const channels = await readChannels(dataFile);
        return send(res, 200, listPage(channels, {
          query: url.searchParams.get('q') ?? '', view: url.searchParams.get('show') ?? 'all', notice: url.searchParams.get('notice') ?? '', suspects: await suspects(), stored: await readStoredCovers(storedFile),
        }));
      }
      if (req.method === 'GET' && (url.pathname === '/channel' || url.pathname === '/new')) {
        const channels = await readChannels(dataFile);
        const channel = url.pathname === '/new' ? null : channels.find(item => item.id === url.searchParams.get('id'));
        if (url.pathname === '/channel' && !channel) return send(res, 404, listPage(channels, { notice: 'Такого проєкту немає.' }));
        // A new project from a candidate without Telegram: its name and links in the form.
        const candidate = url.searchParams.get('candidate') && !channel
          ? (await readCandidates(candidatesFile)).find(item => item.id === url.searchParams.get('candidate')) : null;
        // A visitor's suggestion put into the form of its project, to correct before saving.
        const { suggestion } = await suggestionFor(url.searchParams.get('suggestion'), !channel);
        const suggested = !channel || suggestion?.projectId === channel.id ? suggestion : null;
        const rules = { tagGroups: await tagGroups() };
        const started = channel ?? (suggested ? projectFromSuggestion(suggested, { ...rules, channels }) : candidate ? emptyChannel() : null);
        const draft = channel && suggested ? withSuggestion(channel, suggested, rules) : candidate ? withCandidateLinks(started, candidate) : started;
        const readings = channel && suggested ? await readLinks(suggested.changes.links?.added ?? [], { except: channel.links, fetchPage, fetchJson }) : [];
        const filled = readings.length ? withReadings(draft, readings, { today: kyivNow().slice(0, 10) }) : { channel: draft, notes: [] };
        return send(res, 200, editorPage(filled.channel, {
          candidates: candidate ? [candidate.id] : [], token, tagGroups: await tagGroups(), known: knownValues(channels), authors: await readAuthors(authorsFile),
          notice: [url.searchParams.get('notice'), ...filled.notes].filter(Boolean).join(' · '), archive: await archiveOf(channel), suspects: await suspects(),
          version: channel ? recordVersion(channel) : '', suggestion: besideForm(suggested),
        }));
      }
      if (req.method === 'GET' && url.pathname === '/authors') {
        return send(res, 200, authorListPage(await readAuthors(authorsFile), await readChannels(dataFile), { notice: url.searchParams.get('notice') ?? '' }));
      }
      if (req.method === 'GET' && (url.pathname === '/author' || url.pathname === '/authors/new')) {
        const [authors, channels] = [await readAuthors(authorsFile), await readChannels(dataFile)];
        const author = url.pathname === '/authors/new' ? null : authors.find(item => item.id === url.searchParams.get('id'));
        if (url.pathname === '/author' && !author) return send(res, 404, authorListPage(authors, channels, { notice: 'Такого автора немає.' }));
        const from = url.searchParams.get('from') ? channels.find(item => item.id === url.searchParams.get('from')) ?? null : null;
        return send(res, 200, authorPage(author, { token, channels, from, notice: url.searchParams.get('notice') ?? '', suspects: await suspects() }));
      }
      if (req.method === 'GET' && url.pathname === '/candidates') {
        return send(res, 200, await candidatesView({ query: url.searchParams.get('q') ?? '', notice: url.searchParams.get('notice') ?? '' }));
      }
      if (req.method === 'GET' && url.pathname === '/candidate') {
        const candidate = (await readCandidates(candidatesFile)).find(item => item.id === url.searchParams.get('id'));
        if (!candidate) return send(res, 404, await candidatesView({ notice: 'Такого кандидата немає.' }));
        return send(res, 200, candidatePage(candidate, { token, notice: url.searchParams.get('notice') ?? '' }));
      }
      if (req.method === 'POST' && Object.hasOwn(candidateActions, url.pathname)) {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const [save, notice] = candidateActions[url.pathname];
        const { candidate } = await serial(async () => {
          const result = await save(await readCandidates(candidatesFile), form, {
            channels: await readChannels(dataFile), authors: await readAuthors(authorsFile), fetchPage, project: url.pathname === '/candidates/keep',
          });
          const { suggestions, suggestion } = await suggestionFor(url.pathname === '/candidates/keep' ? form.get('suggestion') : null, true);
          await writeCandidates(candidatesFile, result.candidates);
          // Put aside: the queue has nothing more to ask about it.
          if (suggestion) await writeSuggestions(suggestionsFile, decided(suggestions, suggestion.id, 'rejected'));
          return result;
        });
        if (url.pathname === '/candidate') return redirect(res, `/candidate?${new URLSearchParams({ id: candidate.id, notice: 'Збережено.' })}`);
        return redirect(res, `/candidates?${new URLSearchParams({ notice: `«${candidate.name}»: ${notice}`, ...savedDraft(form) })}`);
      }
      if (req.method === 'GET' && url.pathname === '/suggestions') {
        const taken = await takeSuggestions();
        return send(res, 200, await suggestionsView({ ...taken, notice: [url.searchParams.get('notice'), taken.notice].filter(Boolean).join(' ') }));
      }
      if (req.method === 'POST' && url.pathname === '/suggestions') {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const readings = form.get('decision') === 'accept' ? await suggestedReadings(form.get('id')) : [];
        const notice = await serial(() => decideSuggestion(form, readings));
        return redirect(res, `/suggestions?${new URLSearchParams({ notice })}`);
      }
      if (req.method === 'GET' && url.pathname === '/materials') {
        return send(res, 200, await materialsView({ query: url.searchParams, notice: url.searchParams.get('notice') ?? '' }));
      }
      if (req.method === 'POST' && ['/materials', '/materials/add', '/materials/restore', '/materials/shorts'].includes(url.pathname)) {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        if (url.pathname === '/materials/add') {
          const channels = await readChannels(dataFile);
          const material = await materialFromForm(form, { channels, candidates: await readCandidates(candidatesFile), fetchPage, fetchJson });
          await serial(async () => {
            const before = await readAllMaterials();
            await writeMaterials(before, { materials: addMaterial(before.materials, material), out: withoutUrl(before.out, material.url) });
          });
          if (material.author) return redirect(res, `/materials?${new URLSearchParams({ view: 'guests', q: material.title,
            notice: `Додано: «${material.title}», автор — ${material.author.name}. Виберіть теми, за якими його показувати${isVideo(material) ? '; у кутку «Відео» воно вже є' : ''}.` })}`);
          return redirect(res, `/materials?${new URLSearchParams({ project: material.project, view: 'new', notice: `Додано: «${material.title}». Виберіть, що це й де показувати.` })}`);
        }
        if (url.pathname === '/materials/restore') {
          const { material } = await serial(async () => {
            const before = await readAllMaterials();
            const after = restoreMaterial(before.materials, before.out, form.get('url'));
            await writeMaterials(before, after);
            return after;
          });
          return redirect(res, `/materials?${new URLSearchParams({ project: form.get('project') ?? '', view: 'removed', notice: `Повернуто: «${material.title}».` })}`);
        }
        if (url.pathname === '/materials/shorts') {
          const project = (await readChannels(dataFile)).find(channel => channel.id === form.get('project'));
          if (!project) throw new EditProblem('Такого проєкту немає.', { status: 404 });
          const take = form.get('take') === '1';
          const { removed } = await serial(async () => {
            const before = await readAllMaterials();
            const after = takeShorts(before.materials, before.out, project.id, take);
            await writeMaterials(before, after);
            return after;
          });
          return redirect(res, `/materials?${new URLSearchParams({ project: project.id, notice: take
            ? `Короткі відео «${project.name}» знову братиме npm run sync:videos.` : `Видалено коротких відео: ${removed}. Нових для «${project.name}» скрипт не братиме.` })}`);
        }
        const tagOrder = (await tagGroups()).flatMap(group => group.tags);
        const { changed, removed } = await serial(async () => {
          const before = await readAllMaterials();
          const result = saveChoices(before.materials, form, { tagOrder, out: before.out });
          await writeMaterials(before, result);
          return result;
        });
        // Back to the same list, only within this page of the panel.
        const back = URL.parse(form.get('back') ?? '', origin);
        const query = new URLSearchParams(back?.origin === origin && back.pathname === '/materials' ? back.search : '');
        query.set('notice', [changed && `Збережено матеріалів: ${changed}.`, removed && `Видалено: ${removed} (добірка «Видалені»).`].filter(Boolean).join(' ') || 'Змін немає — нічого не записано.');
        return redirect(res, `/materials?${query}`);
      }
      if (req.method === 'GET' && url.pathname === '/avatars') {
        const review = avatarReview(await readChannels(dataFile), await readArchive(archiveDir), await readKept(archiveDir));
        return send(res, 200, avatarsPage(review, { token, notice: url.searchParams.get('notice') ?? '' }));
      }
      if (req.method === 'POST' && url.pathname === '/avatars') {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const { taken, left } = await serial(async () => {
          const [channels, now] = [await readChannels(dataFile), kyivNow()];
          const result = await applyAvatars(channels, form, {
            archive: await readArchive(archiveDir), kept: await readKept(archiveDir), dir: archiveDir, coversDir, tagGroups: await tagGroups(), authors: await readAuthors(authorsFile), now,
          });
          if (result.taken) await commit({ channels }, { channels: result.list }, { now, edited: { channels: result.edited } });
          if (result.taken || result.left) await writeKept(result.kept, archiveDir);
          return result;
        });
        return redirect(res, `/avatars?${new URLSearchParams({ notice: taken || left ? `Нових обкладинок: ${taken}, лишено як є: ${left}.` : 'Нічого не вибрано.' })}`);
      }
      if (req.method === 'GET' && url.pathname === '/maintenance') {
        return send(res, 200, maintenancePage(await readMaintenance(maintenanceFile), { token, notice: url.searchParams.get('notice') ?? '' }));
      }
      if (req.method === 'POST' && url.pathname === '/maintenance') {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const adding = form.get('action') === 'add';
        await serial(async () => {
          const data = await readMaintenance(maintenanceFile);
          await writeChannels(maintenanceFile, adding ? addPlanned(data, form) : removePlanned(data, form.get('id')));
        });
        return redirect(res, `/maintenance?${new URLSearchParams({ notice: adding ? 'Заплановано.' : 'Прибрано.' })}`);
      }
      if (req.method === 'GET' && url.pathname === '/split') {
        const channels = await readChannels(dataFile);
        const channel = channels.find(item => item.id === url.searchParams.get('id'));
        if (!channel) return send(res, 404, listPage(channels, { notice: 'Такого проєкту немає.' }));
        return send(res, 200, splitPage(channel, { token }));
      }
      if (req.method === 'GET' && url.pathname === '/delete') {
        const channels = await readChannels(dataFile);
        const channel = channels.find(item => item.id === url.searchParams.get('id'));
        if (!channel) return send(res, 404, listPage(channels, { notice: 'Такого проєкту немає.' }));
        return send(res, 200, deletePage(channel, channels, { token }));
      }
      if (req.method === 'POST' && url.pathname === '/delete') {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const outcome = await serial(async () => {
          const [channels, now] = [await readChannels(dataFile), kyivNow()];
          const before = await readAllMaterials();
          const result = deleteChannel(channels, form, { tagGroups: await tagGroups(), authors: await readAuthors(authorsFile), now });
          await commit({ channels }, { channels: result.list }, {
            now, related: result.target ? { [result.channel.id]: { movedTo: result.target.id } } : {},
          });
          const { materials, out } = before;
          const [id, target] = [result.channel.id, result.target?.id];
          await writeMaterials(before, { materials: materials.some(item => item.project === id) ? withoutProject(materials, id, target) : materials, out: outWithoutProject(out, id, target) });
          return result;
        });
        if (outcome.target)
          return redirect(res, `/channel?${new URLSearchParams({ id: outcome.target.id, notice: `Проєкт «${outcome.channel.name}» видалено, його посилання перенесено сюди.` })}`);
        return redirect(res, `/?${new URLSearchParams({ notice: `Проєкт «${outcome.channel.name}» видалено.` })}`);
      }
      if (req.method === 'POST' && (url.pathname === '/channel' || url.pathname === '/new')) {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const outcome = await serial(async () => {
          const [channels, now] = [await readChannels(dataFile), kyivNow()];
          const isNew = url.pathname === '/new';
          const candidates = isNew ? await readCandidates(candidatesFile) : [];
          const confirmed = form.getAll('candidate');
          const { suggestions, suggestion } = await suggestionFor(form.get('suggestion'), isNew);
          if (suggestion && !isNew && suggestion.projectId !== form.get('id')) throw new EditProblem('Ця пропозиція стосується іншого проєкту.');
          if (isNew) warnOfCandidate(linksFromForm(form), candidates, confirmed, 'Додати проєкт');
          const save = isNew ? createChannel : updateChannel;
          const result = save(channels, form, { tagGroups: await tagGroups(), authors: await readAuthors(authorsFile), now });
          if (result.changed) await commit({ channels }, { channels: result.list }, { now, suggestion });
          if (result.changed && suggestion) await writeSuggestions(suggestionsFile, decided(suggestions, suggestion.id, 'accepted', now));
          const left = isNew ? withoutPromoted(candidates, result.channel, confirmed) : candidates;
          if (left.length !== candidates.length) await writeCandidates(candidatesFile, left);
          return result;
        });
        const notice = url.pathname === '/new' ? 'Проєкт додано.' : outcome.changed ? 'Збережено.' : 'Змін немає — нічого не записано.';
        return redirect(res, `/channel?${new URLSearchParams({ id: outcome.channel.id, notice, ...savedDraft(form) })}`);
      }
      if (req.method === 'POST' && url.pathname === '/split') {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const outcome = await serial(async () => {
          const [channels, now] = [await readChannels(dataFile), kyivNow()];
          const result = splitChannel(channels, form, { tagGroups: await tagGroups(), authors: await readAuthors(authorsFile), now });
          await commit({ channels }, { channels: result.list }, { now, related: { [result.channel.id]: { splitFrom: result.original.id } } });
          return result;
        });
        return redirect(res, `/channel?${new URLSearchParams({ id: outcome.channel.id, notice: `Новий проєкт винесено з «${outcome.original.name}». Перевірте його категорії, рівень і теги.` })}`);
      }
      if (req.method === 'POST' && ['/author', '/authors/new', '/author/delete'].includes(url.pathname)) {
        form = new URLSearchParams(await bodyText(req));
        if (!formAllowed(req, form, origin)) return send(res, 403, 'Запит відхилено: відкрийте форму в панелі ще раз.', 'text/plain; charset=utf-8');
        const outcome = await serial(async () => {
          const [authors, channels, now] = [await readAuthors(authorsFile), await readChannels(dataFile), kyivNow()];
          if (url.pathname === '/author/delete') {
            const result = deleteAuthor(authors, channels, form);
            await commit({ authors }, { authors: result.authors }, { now });
            return result;
          }
          const save = url.pathname === '/authors/new' ? createAuthor : updateAuthor;
          const result = save(authors, channels, form, { tagGroups: await tagGroups(), now });
          if (result.changed) await commit({ authors, channels }, { authors: result.authors, channels: result.channelsChanged ? result.channels : channels }, { now });
          return result;
        });
        if (url.pathname === '/author/delete') return redirect(res, `/authors?${new URLSearchParams({ notice: `Автора «${outcome.author.name}» видалено.` })}`);
        const notice = url.pathname === '/authors/new' ? 'Автора додано.' : outcome.changed ? 'Збережено.' : 'Змін немає — нічого не записано.';
        return redirect(res, `/author?${new URLSearchParams({ id: outcome.author.id, notice: outcome.channelsChanged ? `${notice} Спільні посилання перенесено з проєктів до автора.` : notice, ...savedDraft(form) })}`);
      }
      return send(res, 404, 'Сторінки немає.', 'text/plain; charset=utf-8');
    } catch (error) {
      if (!(error instanceof EditProblem)) {
        console.error(error);
        return send(res, 500, `Помилка панелі: ${error.message}`, 'text/plain; charset=utf-8');
      }
      if (!form || error.status === 413) return send(res, error.status, error.message, 'text/plain; charset=utf-8');
      // The same form again, with what was entered and what is wrong.
      if (url.pathname === '/suggestions') return send(res, error.status, await suggestionsView({ error, failed: form.get('id') ?? '' }));
      if (url.pathname.startsWith('/materials')) {
        const choosing = url.pathname === '/materials';
        const page = await materialsView({ error, entered: choosing ? form : null, adding: url.pathname === '/materials/add' ? form : null,
          warned: [...new Set([...form.getAll('candidate'), ...(error.candidate ? [error.candidate.id] : [])])] }).catch(() => null);
        return page ? send(res, error.status, page) : send(res, error.status, error.message, 'text/plain; charset=utf-8');
      }
      if (url.pathname === '/maintenance') {
        const data = await readMaintenance(maintenanceFile).catch(() => null);
        return data ? send(res, error.status, maintenancePage(data, { token, error, entered: form })) : send(res, error.status, error.message, 'text/plain; charset=utf-8');
      }
      const channels = await readChannels(dataFile);
      const authors = await readAuthors(authorsFile);
      if (url.pathname.startsWith('/candidate') && url.pathname !== '/candidates/keep') {
        const list = await readCandidates(candidatesFile).catch(() => null);
        if (!list) return send(res, error.status, error.message, 'text/plain; charset=utf-8');
        const candidate = list.find(item => item.id === form.get('id'));
        if (candidate) return send(res, error.status, candidatePage(candidate, { token, error, entered: url.pathname === '/candidate' ? form : null }));
        return send(res, error.status, await candidatesView({ error, entered: form }));
      }
      if (url.pathname === '/delete') {
        const channel = channels.find(item => item.id === form.get('id'));
        if (!channel) return send(res, error.status, listPage(channels, { notice: error.message }));
        return send(res, error.status, deletePage(channel, channels, { token, error, entered: form }));
      }
      if (url.pathname === '/split') {
        const channel = channels.find(item => item.id === form.get('id'));
        if (!channel) return send(res, error.status, listPage(channels, { notice: error.message }));
        return send(res, error.status, splitPage(channel, { token, error, entered: form }));
      }
      if (url.pathname.startsWith('/author')) {
        const isNewAuthor = url.pathname === '/authors/new';
        const original = isNewAuthor ? emptyAuthor() : authors.find(item => item.id === form.get('id'));
        if (!original) return send(res, error.status, authorListPage(authors, channels, { notice: error.message }));
        const from = form.get('from') ? channels.find(item => item.id === form.get('from')) ?? null : null;
        const entered = url.pathname === '/author/delete' ? original : authorFromForm(form, original);
        return send(res, error.status, authorPage(isNewAuthor ? { ...entered, id: '' } : entered, {
          token, version: form.get('version') ?? '', channels, from, error, suspects: await suspects(), draft: draftOf(form),
        }));
      }
      const groups = await tagGroups();
      // Warned once: the same form sent again goes on.
      const warned = [...new Set([...form.getAll('candidate'), ...(error.candidate ? [error.candidate.id] : [])])];
      if (url.pathname === '/lookup') {
        // A channel that did not open leaves what the visitor wrote.
        const suggestion = await enteredSuggestion(form);
        return send(res, error.status, editorPage(suggestion?.isNew ? projectFromSuggestion(suggestion, { tagGroups: groups, channels }) : null, {
          suggestion: besideForm(suggestion), token, tagGroups: groups, known: knownValues(channels), authors, error, lookup: { url: form.get('url') }, candidates: warned,
        }));
      }
      const isNew = ['/new', '/candidates/keep'].includes(url.pathname);
      const original = isNew ? { id: '', submittedAt: null, updatedAt: null } : channels.find(item => item.id === form.get('id'));
      if (!original) return send(res, error.status, listPage(channels, { notice: error.message }));
      const entered = channelFromForm(form, original, { tagGroups: groups });
      return send(res, error.status, editorPage(entered, {
        token, version: form.get('version') ?? '', tagGroups: groups, known: knownValues(channels), authors, error, candidates: isNew ? warned : [],
        archive: await archiveOf(original), suspects: await suspects(), draft: draftOf(form),
        suggestion: besideForm(await enteredSuggestion(form)),
      }));
    }
  });
  return server;
}

if (isMain(import.meta.url)) {
  // Where the visitors' suggestions are (SUGGESTIONS_URL, SUGGESTIONS_TOKEN); without the file they come from the local site.
  try { process.loadEnvFile(fileURLToPath(new URL('.env', root))); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const server = createPanelServer();
  server.on('error', error => {
    console.error(`Панель не запустилася: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(defaults.port, defaults.host, () => {
    console.log(`Панель: http://${defaults.host}:${defaults.port}`);
    console.log('Лише на цьому комп’ютері. Зупинити: Ctrl+C.');
  });
}
