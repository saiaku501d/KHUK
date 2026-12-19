// One-time: a channel may belong to several categories. `category` (a string or null) becomes `categories` (a list
// in the order of src/lib/categories.ts), in the same place of the record. Every channel keeps its one category:
// further ones are added in the panel. `updatedAt` stays, the content of the records is the same.
// Run: node scripts/migrations/2026-12-18-categories.mjs. It refuses to run twice.
import { readFile, writeFile } from 'node:fs/promises';

const file = new URL('../../src/data/channels.json', import.meta.url);
const channels = JSON.parse(await readFile(file, 'utf8'));
if (channels.some(channel => 'categories' in channel)) throw new Error('Поле categories уже є.');
const migrated = channels.map(channel => Object.fromEntries(Object.entries(channel).map(([key, value]) =>
  key === 'category' ? ['categories', value ? [value] : []] : [key, value])));
await writeFile(file, `${JSON.stringify(migrated, null, 2)}\n`);
console.log(`Категорії списком: ${migrated.length} каналів.`);
