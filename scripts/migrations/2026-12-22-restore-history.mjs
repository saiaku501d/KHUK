// One-time: the edits made before src/data/edit-history.jsonl existed, restored from git (docs/decisions.md). Git knows
// the data only at the commits, so several saves of one record between two commits are one entry; each restored entry
// names its `commit`. The time is the record's own stamp when the edit set it, otherwise the commit's.
// Values are given in today's model (`style` → `styles`, the renamed category). Safe to run again: a commit already in
// the history is skipped. Run in a full clone: node scripts/migrations/2026-12-22-restore-history.mjs [--dry-run]
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { kyivNow } from '../lib/channel-editor.mjs';
import { appendHistory, historyEntries, readHistory } from '../lib/edit-history.mjs';
import { renamedCategories } from '../lib/legacy-classification.mjs';
import { urlKey } from '../lib/sheet-import.mjs';

/**
 * The commits that hold edits. Every other commit that touches the data is not one: changes of the model for all
 * records (84c5d51, ee653f6, d2d236a, 876af14, 30617fe, 44ac01a, ebf09a9), counts and texts of the syncs (9a2b04a,
 * 7c4b662), covers moved from postimg (80843f6), the renamed category (0b55248, 221fb0e) and merges of these.
 */
const commits = [
  ['ad116d9', 'import'],
  ['aa00905', 'editor'],
  ['d8ef49a', 'editor'],
  ['f3af1f2', 'editor'],
  ['5f14f2b', 'kkhui'],
  ['bfa5700', 'kkhui'],
  ['b2956c7', 'editor'],
];

const root = fileURLToPath(new URL('../../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const styleLists = { real: ['real'], anime: ['anime'], mixed: ['real', 'anime'] };

/** A record of that time in today's model. */
function modern(record) {
  const entries = Object.entries(record).map(([key, value]) => {
    if (key === 'style') return ['styles', styleLists[value] ?? []];
    if (key === 'categories') return [key, value.map(category => renamedCategories[category] ?? category)];
    return [key, value];
  });
  return Object.fromEntries(entries);
}

function dataAt(commit) {
  const files = commit ? git('ls-tree', '--name-only', commit, 'src/data/').split('\n') : [];
  const read = name => files.includes(`src/data/${name}`) ? JSON.parse(git('show', `${commit}:src/data/${name}`)).map(modern) : [];
  return { channels: read('channels.json'), authors: read('authors.json') };
}

/** Splits and deletions that moved links: seen by the addresses that changed their project. */
function relationsOf(before, after) {
  const owners = list => new Map(list.flatMap(channel => channel.links.map(link => [urlKey(link.url), channel.id])));
  const [was, is] = [owners(before.channels), owners(after.channels)];
  const [old, now] = [new Set(before.channels.map(item => item.id)), new Set(after.channels.map(item => item.id))];
  const related = {};
  for (const [key, id] of is) if (!old.has(id) && was.has(key)) related[id] = { splitFrom: was.get(key) };
  for (const [key, id] of was) if (!now.has(id) && is.has(key)) related[id] = { movedTo: is.get(key) };
  return related;
}

const dryRun = process.argv.includes('--dry-run');
const done = new Set((await readHistory()).map(entry => entry.commit).filter(Boolean));
const restored = [];
for (const [short, origin] of commits) {
  const [commit, parent = null] = git('rev-list', '--parents', '-n', '1', short).split(' ');
  if (done.has(commit)) continue;
  const [before, after] = [dataAt(parent), dataAt(commit)];
  const committed = Date.parse(git('show', '-s', '--format=%cI', commit));
  const find = (data, { kind, id }) => data[kind === 'project' ? 'channels' : 'authors'].find(record => record.id === id);
  const time = entry => {
    // The import made every page at once, whenever the form was answered.
    if (origin === 'import' || entry.action === 'deleted') return null;
    const record = find(after, entry.subject);
    // A project split from another keeps the date that one was added; its page is as new as its first stamp.
    if (entry.action === 'created') return record.createdAt ?? (entry.relation?.splitFrom ? record.updatedAt : record.submittedAt);
    return record.updatedAt !== find(before, entry.subject).updatedAt ? record.updatedAt : null;
  };
  const entries = historyEntries(before, after, { origin, appliedAt: '', related: relationsOf(before, after) })
    .map(entry => ({ ...entry, appliedAt: time(entry) ?? kyivNow(new Date(committed)), commit }));
  restored.push(...entries);
  const count = Object.entries(Object.groupBy(entries, entry => entry.action)).map(([action, list]) => `${action} ${list.length}`).join(', ');
  console.log(`${short}: ${count || 'правок немає'}`);
}
restored.sort((a, b) => Date.parse(a.appliedAt) - Date.parse(b.appliedAt));
if (!dryRun) await appendHistory(restored);
console.log(dryRun ? `Пробний запуск: ${restored.length} правок, нічого не записано.` : `Відновлено правок: ${restored.length}.`);
