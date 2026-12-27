// The tag «Аніме» is called «Аніме й манґа» (docs/decisions.md): in the projects, the materials and the deleted materials.
// Only the name changes, so neither `updatedAt` nor the history. Safe to run again, e.g. after a merge of older data.
// Run: node scripts/migrations/2026-12-28-anime-manga.mjs
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { renamedTags } from '../../src/lib/classification.ts';
import { writeChannels } from '../lib/channel-editor.mjs';

let renamed = 0;
/** Every `tags` list of the data, however deep. */
const walk = value => {
  if (Array.isArray(value)) return value.map(walk);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => {
    if (key !== 'tags' || !Array.isArray(item) || !item.some(tag => renamedTags[tag])) return [key, walk(item)];
    renamed += 1;
    return [key, [...new Set(item.map(tag => renamedTags[tag] ?? tag))]];
  }));
};
for (const name of ['channels', 'materials', 'materials-removed']) {
  const file = fileURLToPath(new URL(`../../src/data/${name}.json`, import.meta.url));
  const before = renamed;
  const next = walk(JSON.parse(await readFile(file, 'utf8')));
  if (renamed > before) await writeChannels(file, next);
  console.log(`${name}: ${renamed - before}.`);
}
