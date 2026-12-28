// Candidates: channels looked at and not (yet) worth a place in the catalog — too little of its content, too rarely.
// They are kept so nobody checks them from the start again: the panel warns when one is being added. A candidate is
// not a hidden project (`verified: false`): it has only links, a note and the day it was last looked at.
// The file is local (data/candidates.json, not in git): the repository is public, and these people are not in the
// catalog (docs/decisions.md). No HTTP or HTML here.
import { randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addressKey, telegramPost } from '../../src/lib/addresses.ts';
import { isPublished } from '../../src/lib/channels.ts';
import { linkDefaults, platformFromUrl, sortLinks } from '../../src/lib/platforms.ts';
import { EditProblem, kyivNow, linksFromForm, recordVersion, text, writeChannels } from './channel-editor.mjs';
import { urlHandle } from './sheet-import.mjs';
import { parseTelegramPage, telegramTarget } from './telegram.mjs';

export { addressKey };

export const candidatesFile = fileURLToPath(new URL('../../data/candidates.json', import.meta.url));

export async function readCandidates(file = candidatesFile) {
  let content;
  try {
    content = await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  try {
    return JSON.parse(content);
  } catch {
    throw new EditProblem(`Файл кандидатів ${file} не читається (не JSON). Виправте його, перш ніж продовжити.`);
  }
}

export async function writeCandidates(file, list) {
  await mkdir(dirname(file), { recursive: true });
  await writeChannels(file, list);
}

/** The first record of the list that has one of the addresses. */
export function ownerOf(links, records) {
  const keys = new Set(links.map(link => addressKey(link.url)));
  return records.find(record => record.links.some(link => keys.has(addressKey(link.url)))) ?? null;
}

/** The first record whose channel has one of the posts among the links: the post itself is not taken. */
export const postOwner = (links, records) =>
  ownerOf(links.filter(link => telegramPost(link.url)).map(link => ({ url: telegramTarget(link.url).page })), records);

/**
 * Stops the first attempt to add a candidate to the catalog. `confirmed` are the candidates the form already warned
 * about or was opened from.
 */
export function warnOfCandidate(links, candidates, confirmed, button) {
  const others = candidates.filter(item => !confirmed.includes(item.id));
  const candidate = ownerOf(links, others) ?? postOwner(links, others);
  if (candidate) throw new EditProblem(`Це кандидат «${candidate.name}», його вже переглядали. Якщо все ж додаєте, натисніть «${button}» ще раз.`, { status: 409, candidate });
}

/** Addresses typed one per line; Telegram ones in their plain form. */
function linksFromText(value) {
  const seen = new Set();
  const links = [];
  for (const word of String(value ?? '').split(/\s+/).filter(Boolean)) {
    const url = /^[a-z][a-z0-9+.-]*:/i.test(word) ? word : `https://${word}`;
    if (!/^https?:$/.test(URL.parse(url)?.protocol ?? '') || !URL.parse(url).hostname.includes('.')) throw new EditProblem(`«${word}» не є адресою.`);
    // A candidate is a channel: a post of it leads there too.
    const plain = telegramTarget(url)?.page ?? url;
    if (seen.has(addressKey(plain))) continue;
    seen.add(addressKey(plain));
    links.push({ platform: platformFromUrl(plain), url: plain });
  }
  return sortLinks(links);
}

function checkFree(links, { channels, authors, candidates }) {
  if (!links.length) throw new EditProblem('Додайте хоча б одну адресу.');
  const project = ownerOf(links, channels);
  if (project) throw new EditProblem(`Таке посилання вже є в проєкті «${project.name}»${isPublished(project) ? '' : ' (не опубліковано)'}.`, { status: 409, twin: project });
  const author = ownerOf(links, authors);
  if (author) throw new EditProblem(`Таке посилання вже є в автора «${author.name}».`, { status: 409 });
  const candidate = ownerOf(links, candidates);
  if (candidate) throw new EditProblem(`Такий кандидат уже є: «${candidate.name}».`, { status: 409, candidate });
}

/** The name when none is given: the title on t.me, else the name in the address. */
async function nameOf(links, fetchPage) {
  const target = links.map(link => telegramTarget(link.url)).find(Boolean);
  if (target) {
    const html = await fetchPage(target.page).catch(() => null);
    const title = html && parseTelegramPage(html).title;
    if (title) return title;
    if (html) throw new EditProblem(`На ${target.page} немає каналу чи групи. Перевірте адресу або впишіть назву самі.`, { status: 404 });
  }
  return urlHandle(links[0].url) || URL.parse(links[0].url).hostname;
}

/**
 * Adds a candidate: from the short form (`urls`, `name`, `note`) or, with `project: true`, from the form of a new
 * project — its name and links, with the comment as the note.
 */
export async function createCandidate(candidates, form, { channels, authors = [], fetchPage, project = false, now = kyivNow() }) {
  const links = project ? linksFromText(linksFromForm(form).map(link => link.url).join('\n')) : linksFromText(form.get('urls'));
  checkFree(links, { channels, authors, candidates });
  const candidate = {
    id: `ca-${randomBytes(4).toString('hex')}`,
    name: text(form.get('name')) ?? await nameOf(links, fetchPage),
    links, note: text(form.get(project ? 'comment' : 'note')), addedAt: now, reviewedAt: now.slice(0, 10),
  };
  return { candidates: [...candidates, candidate], candidate };
}

function find(candidates, form, { version = true } = {}) {
  const candidate = candidates.find(item => item.id === form.get('id'));
  if (!candidate) throw new EditProblem('Кандидата не знайдено: можливо, його вже прибрали.', { status: 404 });
  if (version && form.get('version') !== recordVersion(candidate))
    throw new EditProblem('Запис змінився після того, як ви відкрили форму. Відкрийте його знову.', { status: 409 });
  return candidate;
}

export function updateCandidate(candidates, form, { channels, authors = [] }) {
  const original = find(candidates, form);
  const links = linksFromText(form.get('urls'));
  checkFree(links, { channels, authors, candidates: candidates.filter(item => item !== original) });
  const name = text(form.get('name'));
  if (!name) throw new EditProblem('Вкажіть назву.');
  const day = text(form.get('reviewedAt')) ?? original.reviewedAt;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new EditProblem('Дата перегляду: YYYY-MM-DD.');
  const candidate = { ...original, name, links, note: text(form.get('note')), reviewedAt: day };
  return { candidates: candidates.with(candidates.indexOf(original), candidate), candidate };
}

/** «Переглянуто сьогодні»: looked at again, still not for the catalog. */
export function reviewCandidate(candidates, form, { now = kyivNow() } = {}) {
  const original = find(candidates, form, { version: false });
  const candidate = { ...original, reviewedAt: now.slice(0, 10) };
  return { candidates: candidates.with(candidates.indexOf(original), candidate), candidate };
}

export function deleteCandidate(candidates, form) {
  const candidate = find(candidates, form);
  if (form.get('confirm') !== '1') throw new EditProblem('Підтвердьте: позначте «Так, прибрати».');
  return { candidates: candidates.filter(item => item !== candidate), candidate };
}

/** What stays after a project was added: the candidates it was made from are in the catalog now. */
export function withoutPromoted(candidates, channel, confirmed) {
  const keys = new Set(channel.links.map(link => addressKey(link.url)));
  return candidates.filter(item => !confirmed.includes(item.id) && !item.links.some(link => keys.has(addressKey(link.url))));
}

/** A new project's form filled in with what the candidate has; the note stays private and is not copied. */
export function withCandidateLinks(draft, candidate) {
  const has = new Set(draft.links.map(link => addressKey(link.url)));
  return { ...draft, name: draft.name || candidate.name, links: sortLinks([...draft.links, ...candidate.links.filter(link => !has.has(addressKey(link.url))).map(link => ({ ...link, ...linkDefaults(link.platform) }))]) };
}
