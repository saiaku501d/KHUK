// Puts together the two versions of the materials when git cannot: both sides add records at the same place of a list
// (src/data/materials.json and materials-removed.json), which git takes for a conflict, though they are different records.
// The page «Керування» does it by itself; by hand, in the middle of a merge:
//
//   node scripts/merge-materials.mjs
//   git commit --no-edit
//
// Only Node here, and no other files of the project but is-main.mjs: it is run by «Керування», and in the middle of a merge.
import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isMain } from './lib/is-main.mjs';

export const materialFiles = ['src/data/materials.json', 'src/data/materials-removed.json'];

/** The fields of a record in the order they are written; without a value they are left out. */
export const materialFields = ['url', 'project', 'author', 'title', 'publishedAt', 'seconds', 'gone', 'kkhui', 'show', 'type', 'tags', 'game', 'featured', 'unchecked'];
const ordered = material => Object.fromEntries(materialFields.filter(field => material[field] !== undefined).map(field => [field, material[field]]));
/** The newest materials first, as both files keep them. */
export const sortedMaterials = list => list.map(ordered).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || a.url.localeCompare(b.url));

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** The value one side changed; when both did, ours, and `clash` is told. */
function pick(base, ours, theirs, clash) {
  if (same(ours, theirs) || same(theirs, base)) return ours;
  if (!same(ours, base)) clash();
  return same(ours, base) ? theirs : ours;
}

/** Each address → its record, with `removed` for the ones that were taken out: a move between the files is a change like any other. */
const records = ({ materials, out }) => new Map([
  ...materials.map(material => [material.url, ordered(material)]), ...out.removed.map(material => [material.url, { ...ordered(material), removed: true }]),
]);

/**
 * Three versions `{ materials, out }` → one: what either side added, changed or took out. A field both sides changed
 * differently stays ours; `clashes` names such materials. A record one side dropped and the other changed is kept; one
 * that both sides brought, and only one of them took out, too: somebody has chosen it. The project goes before the author.
 */
export function mergeMaterials(base, ours, theirs) {
  const [old, mine, other] = [base, ours, theirs].map(records);
  const clashes = new Set();
  const merged = [...new Set([...mine.keys(), ...other.keys()])].flatMap(url => {
    const [was, a, b] = [old.get(url), mine.get(url), other.get(url)];
    if (!a || !b) return was && same(was, a ?? b) ? [] : [a ?? b];
    const record = Object.fromEntries([...materialFields, 'removed'].map(field => [field, pick(was?.[field], a[field], b[field], () => clashes.add(a.title))]));
    if (!was && !(a.removed && b.removed)) record.removed = undefined;
    if (record.project) record.author = undefined;
    return [record];
  });
  const [before, here, there] = [base, ours, theirs].map(({ out }) => new Set(out.withoutShorts));
  return {
    materials: sortedMaterials(merged.filter(material => !material.removed)),
    out: {
      withoutShorts: [...new Set([...here, ...there])].filter(id => (here.has(id) && there.has(id)) || !before.has(id)).sort(),
      removed: sortedMaterials(merged.filter(material => material.removed)),
    },
    clashes: [...clashes],
  };
}

/**
 * In the middle of a merge: writes both files put together and marks them as settled. `git(...args)` runs git and
 * returns `{ code, stdout }`. null — these files are not in conflict.
 */
export async function settleMaterials(git, root) {
  const text = async (...args) => { const { code, stdout } = await git(...args); return code ? null : stdout; };
  const conflicts = (await text('diff', '--name-only', '--diff-filter=U'))?.split('\n') ?? [];
  if (!materialFiles.some(file => conflicts.includes(file))) return null;
  // Both files are taken as they were in the commits: a record may have moved from one to the other.
  const version = async commit => {
    const [materials, out] = await Promise.all(materialFiles.map(async file => JSON.parse(await text('show', `${commit}:${file}`) ?? 'null')));
    return { materials: materials ?? [], out: out ?? { withoutShorts: [], removed: [] } };
  };
  const base = (await text('merge-base', 'HEAD', 'MERGE_HEAD'))?.trim();
  const result = mergeMaterials(await version(base), await version('HEAD'), await version('MERGE_HEAD'));
  for (const [i, value] of [result.materials, result.out].entries()) await writeFile(join(root, materialFiles[i]), `${JSON.stringify(value, null, 2)}\n`);
  if (await text('add', '--', ...materialFiles) === null) throw new Error('git add не спрацював');
  return { ...result, left: conflicts.filter(file => file && !materialFiles.includes(file)) };
}

async function main() {
  const git = async (...args) => {
    const { status, stdout, error } = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    if (error) throw error;
    return { code: status, stdout };
  };
  const root = (await git('rev-parse', '--show-toplevel')).stdout.trim();
  const result = await settleMaterials(git, root);
  if (!result) return console.log('Конфлікту в матеріалах немає: нічого не змінено.');
  console.log(`Обʼєднано: матеріалів ${result.materials.length}, видалених ${result.out.removed.length}, каналів без коротких відео ${result.out.withoutShorts.length}.`);
  if (result.clashes.length) console.log(`Змінено з обох боків, лишився ваш варіант: ${result.clashes.join('; ')}.`);
  console.log(result.left.length ? `Ще є конфлікти: ${result.left.join(', ')}.` : 'Завершіть злиття: git commit --no-edit');
}

if (isMain(import.meta.url)) await main();
