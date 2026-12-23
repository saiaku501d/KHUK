// The history of edits: what changed in a project or an author, when and by whom. Kept in src/data/edit-history.jsonl,
// one entry per line: new ones go to the end, and git joins the lines two people added (merge=union in
// .gitattributes) where a JSON array would give a conflict. The order of lines is therefore not certain — readHistory
// sorts by time. The side panel of a project's page shows it (src/lib/edit-history.ts).
//
// An entry: `subject` (project or author, its id), `name` at that time, `appliedAt`, `origin`, `action` and
// - updated: `changes`, each field with `before` and `after` (absent when there was or is no value);
// - created: only the fact, the time the page appeared (earlier values follow from the record and later changes);
// - deleted: `record`, the whole record, so it can be brought back;
// `relation` names the other project of a split or of a deletion that moved the links. `commit` marks an entry restored
// from git (scripts/migrations/2026-12-22-restore-history.mjs): it may hold several saves made before that commit.
import { randomUUID } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isRef } from '../../src/lib/community.ts';

export const historyFile = fileURLToPath(new URL('../../src/data/edit-history.jsonl', import.meta.url));

/**
 * Who made the edit: the panel, a script that changes what an editor would (counts and texts of sync:telegram are not
 * edits), the first import of the sheet, or a visitor whose suggestion the moderator accepted (`author` — their signature,
 * `ref` — the number they follow it by on /edits/).
 */
export const historyOrigins = ['editor', 'kkhui', 'import', 'community'];
const actions = ['created', 'updated', 'deleted'];
const relations = ['splitFrom', 'movedTo'];
const kinds = { project: /^ch-[0-9a-f]{8}$/, author: /^au-[0-9a-f]{8}$/ };
/** The stamps change with every edit and are not edits themselves. */
const stamps = new Set(['id', 'submittedAt', 'createdAt', 'updatedAt']);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function changesOf(before, after) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter(field => !stamps.has(field) && !same(before[field], after[field]))
    .map(field => ({
      field,
      ...(before[field] === undefined ? {} : { before: before[field] }),
      ...(after[field] === undefined ? {} : { after: after[field] }),
    }));
}

/**
 * The entries for one edit: the difference between the records before and after it, by id. `related` gives the
 * relation of an entry by its record's id: `{ splitFrom: id }` or `{ movedTo: id }`.
 */
export function historyEntries(before, after, { origin, author, ref, appliedAt, related = {} }) {
  const entries = [];
  for (const [kind, list] of [['project', 'channels'], ['author', 'authors']]) {
    const [old, next] = [before[list] ?? [], after[list] ?? []];
    if (old === next) continue;
    const was = new Map(old.map(record => [record.id, record]));
    const is = new Map(next.map(record => [record.id, record]));
    const add = (record, action, rest = {}) => entries.push({
      id: `history-${randomUUID()}`, subject: { kind, id: record.id }, name: record.name, appliedAt, origin, ...(author ? { author } : {}), ...(ref ? { ref } : {}), action,
      ...(related[record.id] ? { relation: related[record.id] } : {}), ...rest,
    });
    for (const record of next) {
      const original = was.get(record.id);
      if (!original) { add(record, 'created'); continue; }
      const changes = original === record ? [] : changesOf(original, record);
      if (changes.length) add(record, 'updated', { changes });
    }
    for (const record of old) if (!is.has(record.id)) add(record, 'deleted', { record });
  }
  return entries;
}

function parse(text) {
  const [entries, problems] = [[], []];
  text.split('\n').forEach((line, index) => {
    if (!line.trim()) return;
    try {
      entries.push({ entry: JSON.parse(line), where: `edit-history.jsonl, рядок ${index + 1}` });
    } catch {
      problems.push(`edit-history.jsonl, рядок ${index + 1}: не JSON (можливо, слід конфлікту злиття)`);
    }
  });
  return { entries, problems };
}

const readText = async file => {
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
};

/** Every entry, the oldest first; no file yet is no history. */
export async function readHistory(file = historyFile) {
  const { entries, problems } = parse(await readText(file));
  if (problems.length) throw Object.assign(new Error(`Історія правок не читається, тому нічого не збережено. ${problems.join('; ')}`), { broken: true });
  return entries.map(({ entry }) => entry).sort((a, b) => Date.parse(a.appliedAt) - Date.parse(b.appliedAt));
}

export async function appendHistory(entries, file = historyFile) {
  if (!entries.length) return;
  const text = await readText(file);
  const gap = text && !text.endsWith('\n') ? '\n' : '';
  await appendFile(file, gap + entries.map(entry => `${JSON.stringify(entry)}\n`).join(''));
}

/** Problems of the history file, for validate:data. */
export async function historyProblems(file = historyFile) {
  const { entries, problems } = parse(await readText(file));
  const ids = new Set();
  for (const { entry, where } of entries) {
    const problem = text => problems.push(`${where}: ${text}`);
    if (typeof entry !== 'object' || entry === null) { problem('запис має бути об’єктом'); continue; }
    if (!/^history-[0-9a-f-]{36}$/.test(entry.id ?? '')) problem(`id «${entry.id}»`);
    if (ids.has(entry.id)) problem(`id «${entry.id}» двічі`);
    ids.add(entry.id);
    if (!Object.hasOwn(kinds, entry.subject?.kind ?? '') || !kinds[entry.subject.kind].test(entry.subject.id ?? '')) problem('subject: проєкт (ch-…) чи автор (au-…)');
    if (typeof entry.name !== 'string') problem('name: рядок');
    if (Number.isNaN(Date.parse(entry.appliedAt))) problem('appliedAt: дата ISO');
    if (!historyOrigins.includes(entry.origin)) problem(`origin: ${historyOrigins.join(', ')}`);
    if (entry.author !== undefined && (typeof entry.author !== 'string' || !entry.author.trim() || entry.author.length > 60)) problem('author: підпис до 60 символів');
    if (entry.ref !== undefined && !isRef(entry.ref)) problem('ref: номер пропозиції');
    if (!actions.includes(entry.action)) problem(`action: ${actions.join(', ')}`);
    if (entry.action === 'updated' && !(Array.isArray(entry.changes) && entry.changes.length && entry.changes.every(change => typeof change?.field === 'string')))
      problem('changes: хоча б одне поле');
    if (entry.action === 'deleted' && entry.record?.id !== entry.subject?.id) problem('record: видалений запис цілком');
    if (entry.commit !== undefined && !/^[0-9a-f]{40}$/.test(entry.commit)) problem('commit: повний SHA');
    if (entry.relation !== undefined && !Object.entries(entry.relation ?? {}).every(([key, id]) => relations.includes(key) && kinds.project.test(id)))
      problem(`relation: ${relations.join(' чи ')} з id проєкту`);
  }
  return problems;
}
