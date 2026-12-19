// One-time: the approved tags of data/review/tags-draft.json go into the data (docs/tags-proposal.md).
// - src/data/tags.json: the dictionary of tags in groups;
// - src/data/channels.json: `tags` for every channel (in the dictionary's order), formats told by the comments added to
//   `format`, and `comment` cut down to what did not become a tag or a format (empty → null).
// Like the model migration, it does not change `updatedAt`: the records' content is the same, only structured.
// Run: node scripts/migrations/2026-12-17-tags.mjs. It refuses to run twice.
import { readFile, writeFile } from 'node:fs/promises';

const root = new URL('../../', import.meta.url);
const draftFile = new URL('data/review/tags-draft.json', root);
const channelsFile = new URL('src/data/channels.json', root);
const draft = JSON.parse(await readFile(draftFile, 'utf8'));
const channels = JSON.parse(await readFile(channelsFile, 'utf8'));
if (draft.appliedAt || channels.some(channel => 'tags' in channel)) throw new Error('Теги вже занесено.');

const order = draft.groups.flatMap(group => group.tags);
const migrated = channels.map(channel => {
  const entry = draft.channels[channel.slug];
  const tags = order.filter(tag => entry?.tags?.includes(tag));
  const format = [...new Set([...channel.format, ...(entry?.format ?? [])])];
  // A comment the draft took apart keeps only its remainder; a comment the draft did not touch stays as it was.
  const comment = entry ? (entry.remainder ?? null) : channel.comment;
  // The field order of the model: … interactions, tags, format, comment, cover …
  const result = {};
  for (const [key, value] of Object.entries(channel)) {
    if (key === 'format' || key === 'comment') continue;
    result[key] = value;
    if (key === 'interactions') Object.assign(result, { tags, format, comment });
  }
  return result;
});

const dictionary = draft.groups.map(group => ({ id: group.id, label: group.label, tags: group.tags }));
await writeFile(new URL('src/data/tags.json', root), `${JSON.stringify(dictionary, null, 2)}\n`);
await writeFile(channelsFile, `${JSON.stringify(migrated, null, 2)}\n`);
await writeFile(draftFile, `${JSON.stringify({ ...draft, appliedAt: '2026-12-17' }, null, 2)}\n`);
const count = pred => migrated.filter(pred).length;
console.log(`Тегів: ${order.length} у ${dictionary.length} групах; каналів з тегами: ${count(c => c.tags.length)}, з коментарем: ${count(c => c.comment)}.`);
